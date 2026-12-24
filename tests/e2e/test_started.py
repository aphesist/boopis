from __future__ import annotations

import os
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest
from started import Browser, Started, holder_of, refuse_if_held, running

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
