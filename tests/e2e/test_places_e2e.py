"""Where a bot works (ADR-0067), against a real, unmodified engine: this computer, and a server over the engine's
own SSH backend, with boopis's gates still in front of every call.

The host writes a bot's place into the bot's own ``config.yaml`` through the engine's ``config set``
(``places::assign``): ``terminal.backend`` and, for a server, ``terminal.ssh_host``, ``ssh_user``, ``ssh_port``,
``ssh_key`` and ``terminal.cwd``.
These tests write the same keys the same way, then run a turn whose model calls ``terminal``:

- on this computer the command runs here, as before (no ``SSH_CONNECTION`` in its environment);
- on a server (an ``sshd`` this test starts on 127.0.0.1 with a key it makes, so the job needs ``openssh-server``) the
  command runs there (``SSH_CONNECTION`` names the loopback), and the bot's tier that asks for commands still makes the
  engine's approval card fire first: the plugin's ``pre_tool_call`` sees the remote call exactly like a local one;
- a denied card means the command runs nowhere.

Without ``sshd`` on the machine the server tests skip and say so; the local one still runs.
"""

from __future__ import annotations

import getpass
import json
import os
import shutil
import socket
import subprocess
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fake_model_server import FakeModelServer
from hx_ws_client import GatewayClient
from stack import HermesInstall, HermesStack, run_stack

JsonObject = dict[str, Any]
MODEL = "claude-opus-5-5"
SSHD = next((p for p in ("/usr/sbin/sshd", "/usr/bin/sshd", "/usr/local/sbin/sshd") if Path(p).is_file()), None)


@pytest.fixture(scope="module")
def stack(hermes_install: HermesInstall, stack_root: Path, fake_model: FakeModelServer) -> Iterator[HermesStack]:
    yield from run_stack(hermes_install, stack_root, fake_model.url, {})


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class Sshd:
    """An ``sshd`` of this user on the loopback: its own host key, one authorised key (made here), no password."""

    def __init__(self, root: Path) -> None:
        assert SSHD is not None
        root.mkdir(parents=True, exist_ok=True)
        self.root = root
        self.port = free_port()
        self.key = root / "client_key"
        host_key = root / "host_key"
        for path in (self.key, host_key):
            subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(path)], check=True)
        (root / "authorized_keys").write_text(Path(f"{self.key}.pub").read_text())
        os.chmod(root / "authorized_keys", 0o600)
        config = root / "sshd_config"
        config.write_text(
            "\n".join(
                [
                    f"Port {self.port}",
                    "ListenAddress 127.0.0.1",
                    f"HostKey {host_key}",
                    f"AuthorizedKeysFile {root / 'authorized_keys'}",
                    f"PidFile {root / 'sshd.pid'}",
                    "PasswordAuthentication no",
                    "KbdInteractiveAuthentication no",
                    "UsePAM no",
                    "StrictModes no",
                    "",
                ]
            )
        )
        self.proc = subprocess.Popen(
            [SSHD, "-D", "-e", "-f", str(config)], stdout=subprocess.DEVNULL, stderr=(root / "sshd.log").open("w")
        )
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            with socket.socket() as s:
                if s.connect_ex(("127.0.0.1", self.port)) == 0:
                    return
            time.sleep(0.2)
        raise RuntimeError(f"sshd did not listen: {(root / 'sshd.log').read_text()[:2000]}")

    def stop(self) -> None:
        self.proc.terminate()
        self.proc.wait(timeout=10)


@pytest.fixture(scope="module")
def sshd(stack_root: Path) -> Iterator[Sshd]:
    if SSHD is None or shutil.which("ssh") is None or shutil.which("ssh-keygen") is None:
        pytest.skip("no OpenSSH server on this machine: the server place is tested only where the job installs it")
    server = Sshd(stack_root / "sshd")
    try:
        yield server
    finally:
        server.stop()


def connect(stack: HermesStack, profile: str | None = None) -> GatewayClient:
    gw = GatewayClient(hermes_bin=str(stack.install.hermes), env=stack.env, profile=profile)
    gw.connect()
    gw.handshake()
    return gw


def make_bot(stack: HermesStack, name: str, commands: str = "ask") -> None:
    """``profiles.create``, then ``bots::prepare``'s steps (as ``test_onboarding_e2e`` runs them), then the tier for
    commands (asks by default), written through the plugin's own ``bots.write``."""
    root = connect(stack)
    try:
        made = root.result(
            "profiles.create",
            {"name": name, "description": "Runs things", "soul": "You run things.\n", "no_alias": True},
            timeout=90,
        )
        assert made["ok"], made
    finally:
        root.close()
    home = stack.home / "profiles" / name
    (home / "plugins").mkdir(exist_ok=True)
    os.symlink(os.path.relpath(stack.home / "plugins" / "boopis", home / "plugins"), home / "plugins" / "boopis")
    stack.hermes("-p", name, "config", "set", "providers.main", json.dumps(stack.config()["providers"]["main"]))
    stack.hermes("-p", name, "config", "set", "tools.tool_search.enabled", "off")
    stack.hermes("-p", name, "config", "set", "model.provider", "main")
    stack.hermes("-p", name, "config", "set", "model.default", MODEL)
    stack.hermes("-p", name, "config", "set", "plugins.entries.boopis.settings.mode", "ungoverned", timeout=120)
    stack.hermes("-p", name, "plugins", "enable", "boopis", timeout=120)
    root = connect(stack)
    try:
        root.result(
            "plugin.boopis.bots.write",
            {"name": name, "settings": {"gov": "ungoverned"}, "approvals": {"commands": commands}},
            timeout=60,
        )
    finally:
        root.close()


def place_on_server(stack: HermesStack, name: str, server: Sshd, folder: Path) -> None:
    """What ``places::assign`` writes for a server, key by key, through the engine's own CLI in the bot's home."""
    for key, value in (
        ("terminal.backend", "ssh"),
        ("terminal.ssh_host", "127.0.0.1"),
        ("terminal.ssh_user", getpass.getuser()),
        ("terminal.ssh_port", str(server.port)),
        ("terminal.ssh_key", str(server.key)),
        ("terminal.cwd", str(folder)),
    ):
        stack.hermes("-p", name, "config", "set", key, value, timeout=120)


def wait_for_plugin(stack: HermesStack, name: str) -> None:
    deadline = time.monotonic() + 90
    while True:
        gw = connect(stack, name)
        try:
            gw.result("plugin.boopis.describe", {}, timeout=60)
            return
        except Exception:
            if time.monotonic() > deadline:
                raise
        finally:
            gw.close()
        time.sleep(2)


def run_command(stack: HermesStack, name: str, command: str, choice: str) -> tuple[JsonObject, list[JsonObject]]:
    """One turn of the bot whose model calls ``terminal`` with ``command``; every approval card (the engine's
    ``approval.request`` event) is answered ``choice`` through ``approval.respond``, as the window does. Returns the
    turn's end and the cards that were asked."""
    gw = connect(stack, name)
    cards: list[JsonObject] = []
    try:
        created = gw.result(
            "session.create",
            {
                "source": "gui",
                "cwd": str(stack.workdir),
                "request_id": f"req-{time.time_ns()}",
                "model": MODEL,
                "provider": "main",
                "toolsets": ["terminal", "file"],
                "client": {"name": "boopis-e2e", "version": "0"},
            },
            timeout=120,
        )
        sid = created["session_id"]
        start = len(gw.events)
        script = f"@@call terminal {json.dumps({'command': command})}@@ @@reply done@@"
        gw.result("prompt.submit", {"session_id": sid, "text": script, "submission_id": f"sub-{time.time_ns()}"})
        deadline = time.monotonic() + 240
        while True:
            left = deadline - time.monotonic()
            assert left > 0, "the turn did not end"
            at, event = gw.wait_event(
                lambda e: e.get("session_id") == sid and e.get("type") in ("approval.request", "message.complete"),
                left,
                start,
            )
            start = at + 1
            if event.get("type") == "message.complete":
                return event, cards
            cards.append(event)
            payload = event.get("payload") or {}
            gw.result(
                "approval.respond",
                {
                    "session_id": sid,
                    "execution_generation": payload.get("execution_generation"),
                    "prompt_id": payload.get("prompt_id"),
                    "choice": choice,
                },
                timeout=60,
            )
    finally:
        gw.close()


def marker_command(marker: Path) -> str:
    return f"mkdir -p {marker.parent} && printf 'via=%s\\n' \"$SSH_CONNECTION\" > {marker}"


def test_a_bot_on_this_computer_runs_its_command_here_after_its_card(stack: HermesStack, stack_root: Path) -> None:
    make_bot(stack, "noor")
    wait_for_plugin(stack, "noor")
    marker = stack_root / "marks" / "noor-here.txt"
    done, cards = run_command(stack, "noor", marker_command(marker), "once")
    assert (done.get("payload") or {}).get("status") != "error", done
    assert cards, "the tier that asks for commands made the card fire"
    assert marker.read_text() == "via=\n", "the command ran on this computer, not over SSH"


def test_a_bot_on_a_server_runs_its_command_there_and_its_card_still_fires(
    stack: HermesStack, stack_root: Path, sshd: Sshd
) -> None:
    make_bot(stack, "remy")
    folder = stack_root / "remote-work"
    folder.mkdir(exist_ok=True)
    place_on_server(stack, "remy", sshd, folder)
    wait_for_plugin(stack, "remy")
    marker = stack_root / "marks" / "remy-server.txt"
    done, cards = run_command(stack, "remy", marker_command(marker), "once")
    assert (done.get("payload") or {}).get("status") != "error", done
    assert cards, "the plugin's gate saw the remote call and asked first"
    text = marker.read_text() if marker.exists() else ""
    assert text.startswith("via=127.0.0.1 "), f"the command ran over the engine's SSH backend: {text!r}"


def test_a_denied_card_keeps_a_server_command_from_running(stack: HermesStack, stack_root: Path, sshd: Sshd) -> None:
    marker = stack_root / "marks" / "remy-denied.txt"
    _, cards = run_command(stack, "remy", marker_command(marker), "deny")
    assert cards, "the card fired"
    assert not marker.exists(), "a denied call ran nowhere"
