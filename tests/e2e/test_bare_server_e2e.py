"""A bare server over SSH (bots-computer, phase 5), on an ``sshd`` started here: the pinned host key, the script.
Without ``sshd`` these skip; the tunnel to a real engine is the manual check in docs/RELEASING.md."""

from __future__ import annotations

import getpass
import hashlib
import json
import shlex
import shutil
import subprocess
from collections.abc import Iterator
from pathlib import Path

import pytest
from test_places_e2e import SSHD, Sshd

SCRIPT = Path(__file__).resolve().parents[2] / "packaging" / "server" / "setup.sh"


@pytest.fixture(scope="module")
def sshd(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Sshd]:
    if SSHD is None or shutil.which("ssh") is None or shutil.which("ssh-keygen") is None:
        pytest.skip("no OpenSSH server on this machine: the bare server is tested only where the job installs it")
    server = Sshd(tmp_path_factory.mktemp("bare") / "sshd")
    try:
        yield server
    finally:
        server.stop()


def ssh_args(server: Sshd, known_hosts: Path) -> list[str]:
    """The arguments boopis builds (places/ssh.rs ``base_args``): the key pinned, nothing forwarded, no prompt."""
    return [
        "ssh",
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "ClearAllForwardings=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        f"UserKnownHostsFile={known_hosts}",
        "-o",
        "GlobalKnownHostsFile=/dev/null",
        "-p",
        str(server.port),
        "-i",
        str(server.key),
        f"{getpass.getuser()}@127.0.0.1",
    ]


def scan(server: Sshd, known_hosts: Path) -> None:
    out = subprocess.run(
        ["ssh-keyscan", "-t", "ed25519", "-p", str(server.port), "127.0.0.1"],
        capture_output=True,
        text=True,
        check=True,
    )
    known_hosts.write_text(out.stdout)


def test_the_trusted_host_key_connects_and_another_one_is_refused(sshd: Sshd, tmp_path: Path) -> None:
    known = tmp_path / "known_hosts"
    scan(sshd, known)
    ok = subprocess.run(
        [*ssh_args(sshd, known), "echo", "there"], capture_output=True, text=True, timeout=30, check=False
    )
    assert ok.returncode == 0 and ok.stdout.strip() == "there", ok.stderr
    other = tmp_path / "other_key"
    subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(other)], check=True)
    known.write_text(f"[127.0.0.1]:{sshd.port} {Path(f'{other}.pub').read_text()}")
    bad = subprocess.run(
        [*ssh_args(sshd, known), "echo", "there"], capture_output=True, text=True, timeout=30, check=False
    )
    assert bad.returncode != 0 and "there" not in bad.stdout, "a changed key was accepted"
    assert "host key" in bad.stderr.lower()


def test_an_unknown_server_is_refused_until_its_key_is_trusted(sshd: Sshd, tmp_path: Path) -> None:
    known = tmp_path / "empty_known_hosts"
    known.write_text("")
    first = subprocess.run([*ssh_args(sshd, known), "true"], capture_output=True, text=True, timeout=30, check=False)
    assert first.returncode != 0
    assert known.read_text() == "", "a key was written without being confirmed"


def run_script(sshd: Sshd, known: Path, remote: str, *extra: str) -> subprocess.CompletedProcess[str]:
    """Send the script as the app does (stdin into a file, the checksum checked there), then run it with `extra`."""
    sha = hashlib.sha256(SCRIPT.read_bytes()).hexdigest()
    put = f"umask 077 && cat > {remote} && printf '%s  %s\\n' {sha} {remote} | sha256sum -c --status -"
    sent = subprocess.run(
        [*ssh_args(sshd, known), put], input=SCRIPT.read_bytes(), capture_output=True, timeout=60, check=False
    )
    assert sent.returncode == 0, sent.stderr.decode()
    return subprocess.run(
        [
            *ssh_args(sshd, known),
            f"bash {remote} --user deploy --tag v0.23.2 --image nousresearch/hermes-sandbox:desktop "
            f"--plugin-tar /tmp/plugin.tar --plugin-sha256 {'a' * 64} {' '.join(shlex.quote(x) for x in extra)}",
        ],
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


def test_the_script_dry_run_prints_the_stages_and_changes_nothing(sshd: Sshd, tmp_path: Path) -> None:
    known = tmp_path / "known_hosts"
    scan(sshd, known)
    remote = str(tmp_path / "setup.sh")
    done = run_script(sshd, known, remote, "--dry-run")
    assert done.returncode == 0, done.stderr
    lines = [json.loads(line) for line in done.stdout.splitlines()]
    assert [(line["stage"], line.get("done")) for line in lines] == [
        ("engine", 0),
        ("boopis", 1),
        ("docker", 2),
        ("done", 3),
    ]
    assert all(line.get("total") == 3 for line in lines)
    assert "would:" in done.stderr


def test_the_script_refuses_what_it_cannot_trust(sshd: Sshd, tmp_path: Path) -> None:
    known = tmp_path / "known_hosts"
    scan(sshd, known)
    remote = str(tmp_path / "setup.sh")
    bad = run_script(sshd, known, remote, "--dry-run", "--tag", "main;rm")
    assert bad.returncode != 0
    assert json.loads(bad.stdout.splitlines()[-1]) == {"stage": "failed", "failed": "engine", "reason": "usage"}


def test_the_script_is_shellchecked() -> None:
    if shutil.which("shellcheck") is None:
        pytest.skip("shellcheck is not installed")
    done = subprocess.run(["shellcheck", str(SCRIPT)], capture_output=True, text=True, check=False)
    assert done.returncode == 0, done.stdout
