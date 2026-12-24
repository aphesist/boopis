from __future__ import annotations

import os
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest
import started as helper
from started import (
    Browser,
    LostSession,
    PagePanic,
    Started,
    holder_of,
    once_more_after_a_panic,
    refuse_if_held,
    running,
)

HERE = Path(__file__).parent
WRAPPED = (
    "import subprocess, sys; subprocess.run([sys.executable, '-m', 'http.server', sys.argv[1], '--bind', '127.0.0.1'])"
)
RUN = f"""
import sys, time
sys.path.insert(0, {str(HERE)!r})
from started import Started
started = Started()
try:
    started.run([sys.executable, "-c", {WRAPPED!r}, sys.argv[1]])
    time.sleep(float(sys.argv[2]))
finally:
    started.stop()
"""

pytestmark = pytest.mark.skipif(not Path("/proc/net/tcp").exists(), reason="reads /proc")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def until_held(port: int) -> str:
    for _ in range(100):
        if holder := holder_of(port):
            return holder
        time.sleep(0.1)
    raise AssertionError("nothing listens")


@pytest.mark.parametrize("sent", [None, signal.SIGINT, signal.SIGTERM])
def test_what_a_wrapper_started_is_gone_however_the_run_ends(sent: signal.Signals | None) -> None:
    port = free_port()
    run = subprocess.Popen([sys.executable, "-c", RUN, str(port), "3" if sent is None else "60"])
    assert f"http.server {port}" in until_held(port)
    if sent is not None:
        os.kill(run.pid, sent)
    assert run.wait(30) == (0 if sent is None else 128 + sent)
    assert holder_of(port) is None


def test_a_held_port_is_refused_by_name() -> None:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        with pytest.raises(SystemExit, match=f"is held by pid {os.getpid()} "):
            refuse_if_held(s.getsockname()[1])


def test_a_program_that_ended_is_no_longer_running() -> None:
    started = Started()
    try:
        proc = started.run(["sleep", "60"])
        assert running(proc, "sleep") == {proc.pid}
        assert running(proc, "WebKitWebProcess") == set()
        os.kill(proc.pid, signal.SIGKILL)
        os.waitid(os.P_PID, proc.pid, os.WEXITED | os.WNOWAIT)
        assert running(proc, "sleep") == set()
    finally:
        started.stop()


def test_a_browser_says_what_lives_what_ended_and_what_was_written() -> None:
    started = Started()
    try:
        browser = Browser(started, ["sh", "-c", "echo a panic >&2; sleep 60 & sleep 61; wait"], "sleep", {**os.environ})
        while len(running(browser.proc, "sleep")) < 2:
            time.sleep(0.05)
        browser.look()
        first, second = sorted(running(browser.proc, "sleep"))
        os.kill(first, signal.SIGKILL)
        while first in running(browser.proc, "sleep"):
            time.sleep(0.05)
        said = browser.state()
        assert f"sleep: alive [{second}], ended [{first}]" in said
        assert "WebKitWebProcess: not running\n" in said
        assert said.endswith("a panic")
        assert not browser.page_ended()
    finally:
        started.stop()


CRASH = "deallocation did fail at 0x7f2357c384c0: Alloc bit not set in pas_segregated_page_deallocate_with_page"


@pytest.fixture
def summary(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "summary.md"))
    monkeypatch.setattr(helper, "FAILED", [])
    return tmp_path / "summary.md"


def page_that(does: str, tmp_path: Path, failure: BaseException) -> None:
    page = tmp_path / "WebKitWebProcess"
    page.unlink(missing_ok=True)
    page.symlink_to("/bin/bash")
    started = Started()
    try:
        script = f'"{page}" -c \'read -r go < "$0"; {does}\' "{tmp_path}/go" & wait'
        (tmp_path / "go").unlink(missing_ok=True)
        os.mkfifo(tmp_path / "go")
        browser = Browser(started, ["bash", "-c", script], "MiniBrowser", {**os.environ})
        while not running(browser.proc, "WebKitWebProcess"):
            time.sleep(0.05)
        browser.look()
        (tmp_path / "go").write_text("go\n")
        while not browser.page_ended():
            time.sleep(0.05)
        browser.raise_panic(failure)
        raise failure
    finally:
        started.stop()


def runs(tmp_path: Path, *each: tuple[str, BaseException] | None) -> tuple[list[int], object]:
    done: list[int] = []

    def check() -> int:
        done.append(1)
        if (now := each[len(done) - 1]) is not None:
            page_that(*now[:1], tmp_path, now[1])
        return 0

    try:
        return done, once_more_after_a_panic("a check", check)
    except BaseException as e:
        return done, e


PANICS = f'echo "[$$] pas panic: {CRASH}" >&2; exit 1'


def test_a_page_that_panicked_is_run_again_once_and_said(summary: Path, tmp_path: Path) -> None:
    for lost in (RuntimeError("HTTP 500"), LostSession("invalid session id")):
        summary.unlink(missing_ok=True)
        done, answer = runs(tmp_path, (PANICS, lost), None)
        assert (len(done), answer) == (2, 0)
        said = summary.read_text()
        assert said.startswith("RAN AGAIN: a check: ")
        assert CRASH in said


def test_a_second_panic_fails(summary: Path, tmp_path: Path) -> None:
    done, answer = runs(tmp_path, (PANICS, RuntimeError("HTTP 500")), (PANICS, RuntimeError("HTTP 500")), None)
    assert len(done) == 2
    assert isinstance(answer, PagePanic)
    assert "CRASHED TWICE: a check: " in summary.read_text()


def test_a_failed_assertion_is_not_run_again(summary: Path, tmp_path: Path) -> None:
    for failure in (AssertionError("not what it should be"), SystemExit("timed out waiting for the reply")):
        done, answer = runs(tmp_path, (PANICS, failure), None)
        assert (len(done), answer) == (1, failure)
    helper.FAILED.append("the row holds")
    done, answer = runs(tmp_path, (PANICS, RuntimeError("HTTP 500")), None)
    assert len(done) == 1
    assert isinstance(answer, PagePanic)
    assert "RAN AGAIN" not in summary.read_text()


def test_a_page_that_ended_without_the_panic_is_not_run_again(summary: Path, tmp_path: Path) -> None:
    for does in ("exit 1", f'echo "[1] pas panic: {CRASH}" >&2; exit 1', f'echo "{CRASH}" >&2; kill -SEGV $$'):
        lost = RuntimeError("HTTP 500")
        done, answer = runs(tmp_path, (does, lost), None)
        assert (len(done), answer) == (1, lost)
    assert not summary.exists()
