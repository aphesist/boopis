from __future__ import annotations

import contextlib
import os
import signal
import socket
import subprocess
import time
from collections.abc import Sequence
from pathlib import Path
from typing import Any

PROC = Path("/proc")
LISTENING = "0A"
ENDING = ("SIGINT", "SIGTERM", "SIGHUP")


class Started:
    def __init__(self) -> None:
        self.procs: list[subprocess.Popen[Any]] = []
        self.starting = False
        self.asked: int | None = None
        for name in ENDING:
            if hasattr(signal, name):
                signal.signal(getattr(signal, name), self._end)

    def _end(self, number: int, _frame: object) -> None:
        self.asked = number
        if not self.starting:
            self._leave()

    def _leave(self) -> None:
        for name in ENDING:
            if hasattr(signal, name):
                signal.signal(getattr(signal, name), signal.SIG_IGN)
        raise SystemExit(128 + (self.asked or 0))

    def run(self, command: Sequence[str], **options: Any) -> subprocess.Popen[Any]:
        self.starting = True
        try:
            proc = subprocess.Popen(command, start_new_session=True, **options)
            self.procs.append(proc)
        finally:
            self.starting = False
        if self.asked is not None:
            self._leave()
        return proc

    def stop(self) -> None:
        while self.procs:
            stop(self.procs.pop())


def session_of(pid: int) -> int | None:
    try:
        state, _, _, session = (PROC / str(pid) / "stat").read_text().rpartition(")")[2].split()[:4]
    except (OSError, ValueError):
        return None
    return None if state == "Z" else int(session)


def left_of(proc: subprocess.Popen[Any]) -> list[int]:
    ended = proc.poll() is not None
    if not PROC.is_dir():
        return [] if ended else [proc.pid]
    return [int(p.name) for p in PROC.iterdir() if p.name.isdigit() and session_of(int(p.name)) == proc.pid]


def running(proc: subprocess.Popen[Any], program: str) -> set[int]:
    found = set()
    for pid in left_of(proc):
        with contextlib.suppress(OSError):
            if program.encode() in (PROC / str(pid) / "cmdline").read_bytes().split(b"\0")[0]:
                found.add(pid)
    return found


def ended_within(proc: subprocess.Popen[Any], seconds: float) -> bool:
    end = time.monotonic() + seconds
    while left_of(proc):
        if time.monotonic() > end:
            return False
        time.sleep(0.1)
    return True


def stop(proc: subprocess.Popen[Any]) -> None:
    if proc.stdin:
        with contextlib.suppress(OSError):
            proc.stdin.close()
        if ended_within(proc, 60):
            return
    children = [pid for pid in left_of(proc) if pid != proc.pid]
    forced = getattr(signal, "SIGKILL", signal.SIGTERM)
    for number, pids in ((signal.SIGTERM, children), (signal.SIGTERM, None), (forced, None)):
        for pid in left_of(proc) if pids is None else pids:
            with contextlib.suppress(ProcessLookupError):
                os.kill(pid, number)
        if ended_within(proc, 5):
            return


def holder_of(port: int) -> str | None:
    if not (PROC / "net/tcp").exists():
        with socket.socket() as probe:
            probe.settimeout(1)
            return "another program" if probe.connect_ex(("127.0.0.1", port)) == 0 else None
    sockets = set()
    for table in ("net/tcp", "net/tcp6"):
        with contextlib.suppress(OSError):
            for row in (PROC / table).read_text().splitlines()[1:]:
                cells = row.split()
                if cells[3] == LISTENING and int(cells[1].rpartition(":")[2], 16) == port:
                    sockets.add(f"socket:[{cells[9]}]")
    if not sockets:
        return None
    for process in PROC.iterdir():
        if process.name.isdigit():
            with contextlib.suppress(OSError):
                if any(os.readlink(fd) in sockets for fd in (process / "fd").iterdir()):
                    command = (process / "cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace").strip()
                    return f"pid {process.name} ({command})"
    return "a process that could not be looked at"


def refuse_if_held(*ports: int) -> None:
    for port in ports:
        if holder := holder_of(port):
            raise SystemExit(
                f"port {port} is held by {holder}; nothing was started, as this run would talk to that one"
            )
