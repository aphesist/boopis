"""The tunnel to a set-up server (bots-computer, phase 5), over an ``sshd`` started here, with the app's own arguments.
The engine's launcher and its gateway are fakes made here; the real pair is the manual check in docs/RELEASING.md."""

from __future__ import annotations

import base64
import contextlib
import hashlib
import json
import os
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from hx_ws_client import _RawWS
from test_bare_server_e2e import ARGV, ROOT, argv, sshd, trusted
from test_places_e2e import Sshd

__all__ = ["sshd"]

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
FAKE_HERMES = """#!/bin/sh
HOME="${HERMES_HOME%/.hermes}"
echo "$*" >> "$HOME/calls.log"
case "$*" in
  "gateway tickets --serve --json")
    echo '{"type":"hello","protocol":1,"endpoint":{"api_origin":"http://127.0.0.1:'"$(cat "$HOME/gateway.port")"'"}}'
    n=0
    while read -r line; do
      n=$((n+1))
      echo '{"id":1,"ok":true,"ticket":"tkt-'"$n"'","expires_in":30}'
    done ;;
  "config get approvals.mode --json") echo '"manual"' ;;
  "config set approvals.timeout 31536000") ;;
  "plugins enable boopis") ;;
  *) exit 2 ;;
esac
"""


class Gateway:
    """A gateway that takes one WebSocket handshake at a time and records what it was shown."""

    def __init__(self) -> None:
        self.server = socket.socket()
        self.server.bind(("127.0.0.1", 0))
        self.server.listen(4)
        self.port: int = self.server.getsockname()[1]
        self.seen: list[dict[str, str]] = []
        threading.Thread(target=self._loop, daemon=True).start()

    def _loop(self) -> None:
        while True:
            try:
                conn, _ = self.server.accept()
            except OSError:
                return
            with contextlib.suppress(OSError):
                self._one(conn)

    def _one(self, conn: socket.socket) -> None:
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = conn.recv(4096)
            if not chunk:
                return
            buf += chunk
        lines = buf.decode("latin1").split("\r\n")
        head = {k.lower(): v for k, _, v in (ln.partition(": ") for ln in lines[1:] if ln)}
        head["path"] = lines[0].split(" ")[1]
        self.seen.append(head)
        accept = base64.b64encode(hashlib.sha1((head["sec-websocket-key"] + GUID).encode()).digest()).decode()
        conn.sendall(
            (
                "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                f"Sec-WebSocket-Accept: {accept}\r\nSec-WebSocket-Protocol: hermes-gateway-v1\r\n\r\n"
            ).encode()
        )
        body = b'{"hello":"gateway"}'
        conn.sendall(bytes([0x81, len(body)]) + body)
        time.sleep(0.3)
        conn.close()

    def stop(self) -> None:
        self.server.close()


@pytest.fixture
def gateway() -> Iterator[Gateway]:
    g = Gateway()
    yield g
    g.stop()


@pytest.fixture
def home(tmp_path: Path, gateway: Gateway) -> Path:
    h = tmp_path / "home"
    (h / ".local" / "bin").mkdir(parents=True)
    hermes = h / ".local" / "bin" / "hermes"
    hermes.write_text(FAKE_HERMES)
    hermes.chmod(0o755)
    (h / "gateway.port").write_text(str(gateway.port))
    return h


def remote(name: str, server: Sshd, known: Path, home: Path) -> list[str]:
    """The app's command, with the server's ``$HOME`` the fake one."""
    cmd = argv(name, server, known)
    cmd[-1] = cmd[-1].replace("$HOME", str(home))
    return cmd


def short_dir() -> Path:
    """A folder with a short path (a socket's path is limited), made for this user alone."""
    return Path(tempfile.mkdtemp(prefix="bh"))


def test_the_tunnel_arguments_forward_only_what_they_must() -> None:
    forward = ARGV["forward"]
    assert "ClearAllForwardings=yes" not in forward, "the forward would be cancelled"
    need_all = (
        "-N",
        "ExitOnForwardFailure=yes",
        "StrictHostKeyChecking=yes",
        "IdentitiesOnly=yes",
        "-a",
        "-x",
    )
    for need in (*need_all, "StreamLocalBindUnlink=yes", "StreamLocalBindMask=0177"):
        assert need in forward, need
    assert forward[forward.index("-F") + 1] == "/dev/null"
    assert forward[forward.index("-L") + 1].endswith(":127.0.0.1:65533"), "a socket to the gateway's loopback"
    assert forward.count("-L") == 1
    for name in ("tickets", "config", "put"):
        assert "ClearAllForwardings=yes" in ARGV[name], name


def test_a_ticket_is_minted_by_the_service_user_and_the_gateway_port_comes_with_it(
    sshd: Sshd, tmp_path: Path, home: Path, gateway: Gateway
) -> None:
    known = trusted(sshd, tmp_path)
    proc = subprocess.Popen(
        remote("tickets", sshd, known, home),
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    assert proc.stdin is not None and proc.stdout is not None
    hello = json.loads(proc.stdout.readline())
    assert hello["endpoint"]["api_origin"] == f"http://127.0.0.1:{gateway.port}"
    got: list[str] = []
    for _ in range(2):
        proc.stdin.write(json.dumps({"id": 1, "purpose": "interactive"}) + "\n")
        proc.stdin.flush()
        got.append(json.loads(proc.stdout.readline())["ticket"])
    proc.stdin.close()
    assert proc.wait(timeout=20) == 0
    assert len(set(got)) == 2


def forward_cmd(sshd: Sshd, known: Path, sock: Path, port: int) -> list[str]:
    cmd = argv("forward", sshd, known)
    cmd[cmd.index("-L") + 1] = f"{sock}:127.0.0.1:{port}"
    return cmd


def wait_socket(sock: Path) -> None:
    for _ in range(100):
        if sock.exists():
            with contextlib.suppress(OSError), socket.socket(socket.AF_UNIX) as probe:
                probe.connect(str(sock))
                return
        time.sleep(0.1)
    raise AssertionError("the forward's socket did not come up")


def test_the_forward_is_a_private_socket_that_carries_a_ticket_handshake_with_no_origin(
    sshd: Sshd, tmp_path: Path, gateway: Gateway
) -> None:
    known = trusted(sshd, tmp_path)
    folder = short_dir()
    sock = folder / "gw.sock"
    proc = subprocess.Popen(forward_cmd(sshd, known, sock, gateway.port), stderr=subprocess.PIPE, text=True)
    try:
        wait_socket(sock)
        assert sock.stat().st_mode & 0o077 == 0, "the socket is for this user alone (StreamLocalBindMask)"
        ws = _RawWS(f"unix://{sock}", ["hermes-gateway-v1", "hermes-gateway-ticket.tkt-1"])
        assert ws.recv_text() == '{"hello":"gateway"}'
        ws.close()
        seen = gateway.seen[-1]
        assert seen["path"] == "/api/ws" and "origin" not in seen
        assert "hermes-gateway-ticket.tkt-1" in seen["sec-websocket-protocol"]
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        shutil.rmtree(folder, ignore_errors=True)


def test_a_listener_planted_on_the_path_is_replaced_by_the_forward_and_never_reached(
    sshd: Sshd, tmp_path: Path, gateway: Gateway
) -> None:
    known = trusted(sshd, tmp_path)
    folder = short_dir()
    sock = folder / "gw.sock"
    planted = socket.socket(socket.AF_UNIX)
    planted.bind(str(sock))
    planted.listen(4)
    planted.setblocking(False)
    proc = subprocess.Popen(forward_cmd(sshd, known, sock, gateway.port), stderr=subprocess.PIPE, text=True)
    try:
        time.sleep(2)
        ws = _RawWS(f"unix://{sock}", ["hermes-gateway-v1", "hermes-gateway-ticket.tkt-2"])
        assert ws.recv_text() == '{"hello":"gateway"}', "the gateway answered, so the forward owns the path now"
        ws.close()
        with pytest.raises(BlockingIOError):
            planted.accept()
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        planted.close()
        shutil.rmtree(folder, ignore_errors=True)


def run_open_ssh_forward(spec: dict[str, object], tmp_path: Path) -> subprocess.CompletedProcess[str]:
    """The app's own `OpenSshForward`, from its Rust test, against this sshd."""
    path = tmp_path / "forward.json"
    path.write_text(json.dumps(spec))
    return subprocess.run(
        [
            "cargo",
            "test",
            "-p",
            "boopis-host",
            "--lib",
            "the_real_forward_comes_up",
            "--",
            "--ignored",
            "--exact",
            "places::tests::tunnel_guard::the_real_forward_comes_up_against_an_sshd_and_reaches_what_it_forwards_to",
        ],
        cwd=ROOT / "apps" / "desktop" / "src-tauri",
        env={**os.environ, "BOOPIS_E2E_FORWARD": str(path)},
        capture_output=True,
        text=True,
        timeout=1500,
        check=False,
    )


@pytest.mark.skipif(
    shutil.which("cargo") is None,
    reason="no cargo here: the host's own forward is not run",
)
def test_the_apps_own_forward_comes_up_reaches_the_gateway_and_refuses_a_socket_that_was_there(
    sshd: Sshd, tmp_path: Path
) -> None:
    known = trusted(sshd, tmp_path)
    echo = socket.socket()
    echo.bind(("127.0.0.1", 0))
    echo.listen(4)

    def serve() -> None:
        while True:
            try:
                conn, _ = echo.accept()
            except OSError:
                return
            conn.sendall(b"gateway-says-hello")
            conn.close()

    threading.Thread(target=serve, daemon=True).start()
    folder = short_dir()
    sock = folder / "gw.sock"
    try:
        cmd = forward_cmd(sshd, known, sock, echo.getsockname()[1])
        up = run_open_ssh_forward({"args": cmd[1:], "sock": str(sock), "says": "gateway-says-hello"}, tmp_path)
        assert up.returncode == 0, up.stdout + up.stderr
        assert "1 passed" in up.stdout, up.stdout
        # a socket that is there already is refused before anything is run or dialled
        sock.unlink(missing_ok=True)  # what the closed forward left
        planted = socket.socket(socket.AF_UNIX)
        planted.bind(str(sock))
        planted.listen(1)
        planted.setblocking(False)
        refused = run_open_ssh_forward({"args": cmd[1:], "sock": str(sock), "foreign": True}, tmp_path)
        assert refused.returncode == 0, refused.stdout + refused.stderr
        with pytest.raises(BlockingIOError):
            planted.accept()
        planted.close()
    finally:
        echo.close()
        shutil.rmtree(folder, ignore_errors=True)


def test_the_approval_setting_is_read_between_marks_as_the_service_user(sshd: Sshd, tmp_path: Path, home: Path) -> None:
    known = trusted(sshd, tmp_path)
    cmd = remote("config", sshd, known, home)
    cmd[-1] = cmd[-1].replace("MARK", "boopis-0123abcd")
    done = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    assert done.returncode == 0, done.stderr
    assert done.stdout.split() == ["boopis-0123abcd", '"manual"', "boopis-0123abcd"]


def tar_of(tmp_path: Path, marker: str) -> bytes:
    src = tmp_path / f"src-{marker}"
    src.mkdir()
    (src / "plugin.yaml").write_text("name: boopis\n")
    (src / "marker").write_text(marker)
    tar = tmp_path / f"{marker}.tar"
    subprocess.run(["tar", "-cf", str(tar), "-C", str(src), "plugin.yaml", "marker"], check=True)
    return tar.read_bytes()


def test_the_plugin_is_put_checked_swapped_in_enabled_and_the_old_one_survives_a_bad_checksum(
    sshd: Sshd, tmp_path: Path, home: Path
) -> None:
    known = trusted(sshd, tmp_path)
    plugins = home / ".hermes" / "plugins"
    (plugins / "boopis").mkdir(parents=True)
    (plugins / "boopis" / "plugin.yaml").write_text("name: boopis\n")
    (plugins / "boopis" / "marker").write_text("old")
    data = tar_of(tmp_path, "new")
    cmd = remote("put", sshd, known, home)
    bad = list(cmd)  # the fixture's checksum is zeros: it names no tar
    refused = subprocess.run(bad, input=data, capture_output=True, timeout=30, check=False)
    assert refused.returncode != 0
    assert (plugins / "boopis" / "marker").read_text() == "old", "by content"
    assert sorted(p.name for p in plugins.iterdir()) == ["boopis"]
    cmd[-1] = cmd[-1].replace("0" * 64, hashlib.sha256(data).hexdigest())
    done = subprocess.run(cmd, input=data, capture_output=True, timeout=30, check=False)
    assert done.returncode == 0, done.stderr
    assert (plugins / "boopis" / "marker").read_text() == "new"
    assert sorted(p.name for p in plugins.iterdir()) == ["boopis"]
    calls = (home / "calls.log").read_text()
    assert "plugins enable boopis" in calls and "config set approvals.timeout 31536000" in calls
