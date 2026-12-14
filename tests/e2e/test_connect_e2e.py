"""One flow for every server and a bot moved to one (bots-computer, 14 December 2026), on an ``sshd`` started here, with the argv
the app builds (``fixtures/connect_argv.json``, written by the Rust test ``the_argv_the_e2e_runs_is_the_one_built_here``).
Nothing touches the real home: ``$HOME`` in each command is a folder of the test's own. Without ``sshd`` these skip."""

from __future__ import annotations

import base64
import getpass
import hashlib
import json
import shutil
import stat
import subprocess
from collections.abc import Iterator
from pathlib import Path

import pytest
from test_places_e2e import SSHD, Sshd

ARGV = json.loads((Path(__file__).parent / "fixtures" / "connect_argv.json").read_text())
KEY = ARGV["key"]
TAR = base64.b64decode(ARGV["tar_b64"])


@pytest.fixture(scope="module")
def sshd(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Sshd]:
    if SSHD is None or shutil.which("ssh") is None or shutil.which("ssh-keygen") is None:
        pytest.skip("no OpenSSH server on this machine: the first connection is tested only where the job installs it")
    server = Sshd(tmp_path_factory.mktemp("connect") / "sshd")
    try:
        yield server
    finally:
        server.stop()


@pytest.fixture
def home(tmp_path: Path) -> Path:
    path = tmp_path / "home"
    path.mkdir()
    return path


def known(server: Sshd, tmp_path: Path) -> Path:
    out = subprocess.run(
        ["ssh-keyscan", "-t", "ed25519", "-p", str(server.port), "127.0.0.1"], capture_output=True, text=True, check=True
    )
    path = tmp_path / "known_hosts"
    path.write_text(out.stdout)
    return path


def argv(name: str, server: Sshd, kh: Path, home: Path, *, with_key: bool = False) -> list[str]:
    swap = {
        "65535": str(server.port),
        "/keys/id": str(server.key),
        "UserKnownHostsFile=/kh/known_hosts": f"UserKnownHostsFile={kh}",
        "adminuser@bare.invalid": f"{getpass.getuser()}@127.0.0.1",
    }
    words = [swap.get(w, w) for w in ARGV[name]]
    words[-1] = words[-1].replace("$HOME", str(home))
    if with_key:  # the person's own key stands in for their agent: the only one this sshd accepts
        words[-2:-2] = ["-i", str(server.key), "-o", "IdentitiesOnly=yes"]
    return ["ssh", *words]


def run(cmd: list[str], data: bytes = b"") -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(cmd, input=data, capture_output=True, timeout=60, check=False)


def test_the_first_login_uses_the_person_s_keys_pins_the_host_key_and_authorizes_boopis_s_key_once(
    sshd: Sshd, home: Path, tmp_path: Path
) -> None:
    kh = known(sshd, tmp_path)
    words = ARGV["first_login"]
    for need in ("-a", "-x", "BatchMode=yes", "StrictHostKeyChecking=yes", "PasswordAuthentication=no"):
        assert need in words, need
    assert "IdentitiesOnly=yes" not in words, "the person's agent must be usable"
    assert words[words.index("-F") + 1] == "/dev/null"
    for _ in range(2):  # twice: the key is there once
        done = run(argv("first_login", sshd, kh, home, with_key=True))
        assert done.returncode == 0, done.stderr
    ssh_dir, keys = home / ".ssh", home / ".ssh" / "authorized_keys"
    assert keys.read_text().splitlines() == [KEY]
    assert stat.S_IMODE(keys.stat().st_mode) == 0o600 and stat.S_IMODE(ssh_dir.stat().st_mode) == 0o700
    # a changed host key is refused before anything runs
    bad = tmp_path / "other_known_hosts"
    other = subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(tmp_path / "x")], check=True)
    assert other.returncode == 0
    pub = (tmp_path / "x.pub").read_text().split()
    bad.write_text(f"[127.0.0.1]:{sshd.port} {pub[0]} {pub[1]}\n")
    refused = run(argv("first_login", sshd, bad, home / "nowhere", with_key=True))
    assert refused.returncode != 0 and b"Host key verification failed" in refused.stderr
    assert not (home / "nowhere").exists()


def test_a_gateway_boopis_cannot_serve_is_not_an_engine_and_the_key_comes_off_again(
    sshd: Sshd, home: Path, tmp_path: Path
) -> None:
    kh = known(sshd, tmp_path)
    fake = subprocess.Popen(["bash", "-c", 'exec -a "hermes gateway run" sleep 120'])
    try:
        done = run(argv("detect", sshd, kh, home))
        assert done.returncode == 0 and done.stdout.decode().strip() == "none", done.stdout
    finally:
        fake.terminate()
        fake.wait(timeout=10)
    run(argv("first_login", sshd, kh, home, with_key=True))
    (home / ".ssh" / "authorized_keys").write_text("ssh-ed25519 AAAAperson person@laptop\n" + KEY + "\n")
    done = run(argv("revoke", sshd, kh, home))
    assert done.returncode == 0
    assert (home / ".ssh" / "authorized_keys").read_text() == "ssh-ed25519 AAAAperson person@laptop\n"


def test_a_bot_arrives_whole_with_private_keys_or_not_at_all(sshd: Sshd, home: Path, tmp_path: Path) -> None:
    kh = known(sshd, tmp_path)
    profiles = home / ".hermes" / "profiles"
    done = run(argv("arrive", sshd, kh, home), TAR)
    assert done.returncode == 0, done.stderr
    bot = profiles / "kai"
    assert (bot / "memories" / "MEMORY.md").read_text() == "likes tea\n"
    assert (bot / "config.yaml").is_file() and (bot / "state.db").read_bytes() == bytes([0, 1, 2, 3])
    assert not (bot / ".boopis-manifest").exists() and not (bot / "gateway.pid").exists()
    assert (bot / ".env").read_text() == "OPENROUTER_API_KEY=sk-test\n"
    assert stat.S_IMODE((bot / ".env").stat().st_mode) == 0o600
    assert [p.name for p in profiles.iterdir()] == ["kai"], "no staging folder is left"
    # a name taken at the destination: refused, and what is there is not touched
    taken = run(argv("arrive", sshd, kh, home), TAR)
    assert taken.returncode == 73
    assert (bot / ".env").read_text() == "OPENROUTER_API_KEY=sk-test\n"
    # a tar that changed on the way, or a file that does not match the manifest: nothing arrives
    shutil.rmtree(bot)
    broken = bytearray(TAR)
    broken[600] ^= 0xFF
    bad = run(argv("arrive", sshd, kh, home), bytes(broken))
    assert bad.returncode != 0
    assert list(profiles.iterdir()) == [], "nothing half-there"


def test_a_bot_comes_back_whole_and_the_server_forgets_it(sshd: Sshd, home: Path, tmp_path: Path) -> None:
    kh = known(sshd, tmp_path)
    assert run(argv("arrive", sshd, kh, home), TAR).returncode == 0
    packed = run(argv("pack", sshd, kh, home))
    assert packed.returncode == 0, packed.stderr
    sha = packed.stdout.decode().strip()
    got = run(argv("cat", sshd, kh, home)).stdout
    assert hashlib.sha256(got).hexdigest() == sha
    names = subprocess.run(["tar", "-tf", "-"], input=got, capture_output=True, check=True).stdout.decode()
    assert "memories/MEMORY.md" in names and ".env" not in names.split(), "the server's keys do not come home"
    assert run(argv("drop", sshd, kh, home)).returncode == 0
    assert not (home / ".hermes" / "profiles" / "kai").exists()
    assert not list((home / ".hermes").glob(".boopis-carry.*"))
