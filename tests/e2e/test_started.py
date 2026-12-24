from __future__ import annotations

import os
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest
from started import holder_of, refuse_if_held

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
