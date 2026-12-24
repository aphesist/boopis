from __future__ import annotations

import contextlib
import os
import re
import signal
import socket
import subprocess
import tempfile
import time
import traceback
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

PROC = Path("/proc")
LISTENING = "0A"
PAGE = "WebKitWebProcess"
ENDING = ("SIGINT", "SIGTERM", "SIGHUP")
PANIC = re.compile(r"^\[(\d+)\] pas panic: .*$", re.MULTILINE)
FAILED: list[str] = []


class PagePanic(Exception):
    pass


class LostSession(SystemExit):
    pass


def tell(line: str) -> None:
    print(line, flush=True)
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(summary).open("a") as f:
            f.write(line + "\n\n")


def once_more_after_a_panic(name: str, check: Callable[[], int]) -> int:
    try:
        return check()
    except PagePanic as e:
        if FAILED:
            tell(f"NOT RUN AGAIN: {name}: WebKit crashed after a check had failed ({'; '.join(FAILED)}): {e}")
            raise
        traceback.print_exc()
        tell(f"RAN AGAIN: {name}: WebKit's page process crashed in its own allocator: {e}")
    try:
        return check()
    except PagePanic as e:
        tell(f"CRASHED TWICE: {name}: WebKit's page process crashed in the second run too: {e}")
        raise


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
            if (PROC / str(pid) / "cmdline").read_bytes().split(b"\0")[0].rpartition(b"/")[2] == program.encode():
                found.add(pid)
    return found


class Browser:
    def __init__(self, started: Started, command: Sequence[str], app: str, env: dict[str, str]) -> None:
        self.said = tempfile.TemporaryFile("a+b")  # noqa: SIM115
        self.proc = started.run(command, env=env, stdout=self.said, stderr=self.said)
        self.seen: dict[str, set[int]] = {p: set() for p in ("WebKitWebDriver", app, PAGE, "WebKitNetworkProcess")}

    def look(self) -> None:
        for program, pids in self.seen.items():
            pids.update(running(self.proc, program))

    def page_ended(self) -> bool:
        return bool(self.seen[PAGE] - running(self.proc, PAGE))

    def panic(self) -> str | None:
        ended = self.seen[PAGE] - running(self.proc, PAGE)
        self.said.seek(0)
        for line in PANIC.finditer(self.said.read().decode(errors="replace")):
            if int(line[1]) in ended:
                return line[0]
        return None

    def raise_panic(self, cause: BaseException) -> None:
        if isinstance(cause, (RuntimeError, LostSession)) and (line := self.panic()):
            raise PagePanic(line) from cause

    def state(self, keep: int = 8000) -> str:
        lines = []
        for program, pids in self.seen.items():
            alive = running(self.proc, program)
            ended = sorted(pids - alive)
            now = f"alive {sorted(alive)}" if alive else "not running"
            lines.append(f"{program}: {now}{f', ended {ended}' if ended else ''}")
        size = self.said.seek(0, os.SEEK_END)
        self.said.seek(max(0, size - keep))
        said = self.said.read().decode(errors="replace").strip() or "nothing"
        return "\n".join([*lines, f"--- what the driver, the app and WebKit wrote (last {keep} bytes)", said])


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
