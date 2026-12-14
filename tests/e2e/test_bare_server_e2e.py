"""A bare server over SSH (bots-computer, phase 5), on an ``sshd`` started here, with the app's own ``ssh`` arguments.
Without ``sshd`` these skip; the tunnel to a real engine is the manual check in docs/RELEASING.md."""

from __future__ import annotations

import getpass
import hashlib
import json
import os
import shlex
import shutil
import subprocess
from collections.abc import Iterator
from pathlib import Path

import pytest
from test_places_e2e import SSHD, Sshd

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "packaging" / "server" / "setup.sh"
# What the Rust test ``the_argv_the_e2e_runs_is_the_one_built_here`` writes (refresh: HX_UPDATE_FIXTURES=1 cargo test).
ARGV = json.loads((Path(__file__).parent / "fixtures" / "setup_argv.json").read_text())
SUDO = "sudo -S -p '' -k "
ZEROS = "0" * 64
DIR = "/home/adminuser/.boopis-setup.AbC123"  # the run's folder in the Rust test, replaced by the one made here


@pytest.fixture(scope="module")
def sshd(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Sshd]:
    if SSHD is None or shutil.which("ssh") is None or shutil.which("ssh-keygen") is None:
        pytest.skip("no OpenSSH server on this machine: the bare server is tested only where the job installs it")
    server = Sshd(tmp_path_factory.mktemp("bare") / "sshd")
    try:
        yield server
    finally:
        server.stop()


def argv(name: str, server: Sshd, known_hosts: Path) -> list[str]:
    """The app's arguments for ``name``, aimed at this sshd: only the sentinel port, key, file and address change."""
    swap = {
        "65535": str(server.port),
        "/keys/id": str(server.key),
        "UserKnownHostsFile=/kh/known_hosts": f"UserKnownHostsFile={known_hosts}",
        "adminuser@bare.invalid": f"{getpass.getuser()}@127.0.0.1",
    }
    return ["ssh", *[swap.get(word, word) for word in ARGV[name]]]


def scan(server: Sshd, known_hosts: Path) -> None:
    out = subprocess.run(
        ["ssh-keyscan", "-t", "ed25519", "-p", str(server.port), "127.0.0.1"],
        capture_output=True,
        text=True,
        check=True,
    )
    known_hosts.write_text(out.stdout)


def trusted(server: Sshd, tmp_path: Path) -> Path:
    known = tmp_path / "known_hosts"
    scan(server, known)
    return known


def make_dir(server: Sshd, known: Path) -> str:
    """The app's folder for a run: made new by the server, for its user alone, its path the one line printed."""
    done = subprocess.run(
        argv("mkdir", server, known),
        capture_output=True,
        text=True,
        timeout=30,
        check=True,
    )
    path = done.stdout.strip()
    assert "\n" not in path and Path(path).name.startswith(".boopis-setup.")
    assert Path(path).stat().st_mode & 0o077 == 0, "another user could read or write there"
    return path


def upload(server: Sshd, known: Path, dir_: str, name: str, data: bytes) -> subprocess.CompletedProcess[bytes]:
    """The app's upload: into the run's folder, the file, its checksum checked there."""
    cmd = argv("upload", server, known)
    cmd[-1] = cmd[-1].replace(DIR, dir_).replace("setup.sh", name).replace(ZEROS, hashlib.sha256(data).hexdigest())
    return subprocess.run(cmd, input=data, capture_output=True, timeout=60, check=False)


def wrapper(server: Sshd, known: Path, dir_: str, extra: str = "") -> list[str]:
    """The app's sudo command without ``sudo`` (no admin password here): the checksum check, then the script."""
    cmd = argv("sudo", server, known)
    assert cmd[-1].startswith(SUDO)
    cmd[-1] = cmd[-1][len(SUDO) :].replace(DIR, dir_) + extra
    return cmd


@pytest.fixture
def run_dir(sshd: Sshd, tmp_path: Path) -> Iterator[tuple[Path, str]]:
    """A trusted host key and a new folder for a run, taken away again after."""
    known = trusted(sshd, tmp_path)
    folder = make_dir(sshd, known)
    try:
        yield known, folder
    finally:
        subprocess.run(argv("cleanup", sshd, known), capture_output=True, timeout=30, check=False)


def test_the_app_s_arguments_pin_the_key_and_keep_the_person_s_config_out() -> None:
    for name in ("check", "upload", "sudo", "stopped", "cleanup", "mkdir"):
        words = ARGV[name]
        assert "StrictHostKeyChecking=yes" in words, name
        for need in (
            "-a",
            "-x",
            "IdentitiesOnly=yes",
            "BatchMode=yes",
            "ClearAllForwardings=yes",
            "GlobalKnownHostsFile=/dev/null",
        ):
            assert need in words, (name, need)
        assert words[words.index("-F") + 1] == "/dev/null", name
    assert not any("accept-new" in w or w == "StrictHostKeyChecking=no" for w in ARGV["check"])


def test_the_trusted_host_key_connects_and_another_one_is_refused(sshd: Sshd, tmp_path: Path) -> None:
    known = trusted(sshd, tmp_path)
    ok = subprocess.run(
        argv("check", sshd, known),
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert ok.returncode == 0, ok.stderr
    other = tmp_path / "other_key"
    subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(other)], check=True)
    known.write_text(f"[127.0.0.1]:{sshd.port} {Path(f'{other}.pub').read_text()}")
    bad = subprocess.run(
        argv("check", sshd, known),
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert bad.returncode != 0
    assert "host key" in bad.stderr.lower()


def test_a_key_nobody_confirmed_is_refused_and_not_written(sshd: Sshd, tmp_path: Path) -> None:
    known = tmp_path / "known_hosts"
    known.write_text("")
    refused = subprocess.run(
        argv("check", sshd, known),
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert refused.returncode != 0
    assert known.read_text() == "", "a key was written without being confirmed"
    # the same run with the option the app must never use does connect and write: so this test would notice it
    loose = argv("check", sshd, known)
    loose[loose.index("StrictHostKeyChecking=yes")] = "StrictHostKeyChecking=accept-new"
    done = subprocess.run(loose, capture_output=True, text=True, timeout=30, check=False)
    assert done.returncode == 0 and known.read_text() != "", done.stderr


def test_the_script_dry_run_prints_the_stages_and_changes_nothing(sshd: Sshd, run_dir: tuple[Path, str]) -> None:
    known, folder = run_dir
    assert upload(sshd, known, folder, "setup.sh", SCRIPT.read_bytes()).returncode == 0
    done = subprocess.run(
        wrapper(sshd, known, folder, " --dry-run"),
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    lines = [json.loads(line) for line in done.stdout.splitlines() if line.strip()]
    assert [(line["stage"], line.get("done")) for line in lines] == [
        ("engine", 0),
        ("boopis", 1),
        ("docker", 2),
        ("done", 3),
    ]
    assert all(line.get("total") == 3 for line in lines)
    assert "would:" in done.stderr
    assert not Path("/run/boopis-setup.pid").exists(), "a dry run wrote the run's pid file"


def test_the_sudo_wrapper_refuses_a_script_that_is_not_the_one_sent(sshd: Sshd, run_dir: tuple[Path, str]) -> None:
    known, folder = run_dir
    # a script of another content is on the server where the app's checksum says another one is
    assert upload(sshd, known, folder, "setup.sh", b"#!/bin/sh\necho got here >&2\n").returncode == 0
    done = subprocess.run(
        wrapper(sshd, known, folder),
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert done.returncode == 66, (done.returncode, done.stderr)
    assert "got here" not in done.stderr


def test_the_script_refuses_what_it_cannot_trust(sshd: Sshd, run_dir: tuple[Path, str]) -> None:
    known, folder = run_dir
    assert upload(sshd, known, folder, "setup.sh", SCRIPT.read_bytes()).returncode == 0
    bad = subprocess.run(
        wrapper(sshd, known, folder, " --dry-run --tag " + shlex.quote("main;rm")),
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert bad.returncode != 0
    assert json.loads(bad.stdout.splitlines()[-1]) == {
        "stage": "failed",
        "failed": "engine",
        "reason": "usage",
    }


@pytest.mark.skipif(
    os.geteuid() == 0 and Path("/run/systemd/system").is_dir(),
    reason="as root with systemd the script would really set this machine up",
)
def test_a_real_run_without_the_administrator_stops_at_the_first_check(sshd: Sshd, run_dir: tuple[Path, str]) -> None:
    known, folder = run_dir
    assert upload(sshd, known, folder, "setup.sh", SCRIPT.read_bytes()).returncode == 0
    done = subprocess.run(
        wrapper(sshd, known, folder),
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert done.returncode != 0
    last = json.loads(done.stdout.splitlines()[-1])
    assert last["stage"] == "failed" and last["reason"] in {"not_root", "no_systemd"}, last


def test_the_script_is_shellchecked() -> None:
    if shutil.which("shellcheck") is None:
        pytest.skip("shellcheck is not installed")
    done = subprocess.run(["shellcheck", str(SCRIPT)], capture_output=True, text=True, check=False)
    assert done.returncode == 0, done.stdout


def test_each_run_gets_a_new_private_folder_and_an_old_name_cannot_be_written_over(sshd: Sshd, tmp_path: Path) -> None:
    known = trusted(sshd, tmp_path)
    one, two = make_dir(sshd, known), make_dir(sshd, known)
    try:
        assert one != two
        assert upload(sshd, known, one, "setup.sh", b"first").returncode == 0
        # a file already there (a planted link, or an earlier run's) is never written through
        target = tmp_path / "elsewhere"
        target.write_text("kept")
        (Path(two) / "setup.sh").symlink_to(target)
        assert upload(sshd, known, two, "setup.sh", b"second").returncode != 0
        assert target.read_text() == "kept"
    finally:
        subprocess.run(argv("cleanup", sshd, known), capture_output=True, timeout=30, check=False)
    assert not Path(one).exists() and not Path(two).exists()
