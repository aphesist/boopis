from __future__ import annotations

import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal

from .._vendor.contraprova.interfaces import TierLadder
from .brief import Brief


@dataclass(frozen=True, slots=True)
class Final:
    status: Literal["passed", "failed"]
    tier: str
    attempts: int
    message: str


@dataclass(slots=True)
class TaskRun:
    task_id: str
    session_id: str
    brief: Brief
    ladder: TierLadder
    start_index: int
    max_attempts: int
    parent: Callable[[], Any] | None = None
    gating: bool = False
    final: Final | None = None
    told: bool = False
    reason: str = ""
    turn_id: str = ""
    worker: str = ""
    stopped: bool = False
    lock: threading.RLock = field(default_factory=threading.RLock)


class Cascades:
    def __init__(self) -> None:
        self._runs: dict[str, list[TaskRun]] = {}
        self._lock = threading.Lock()

    def add(self, run: TaskRun) -> None:
        with self._lock:
            self._runs.setdefault(run.session_id, []).append(run)

    def latest(self, session_id: str) -> TaskRun | None:
        with self._lock:
            runs = self._runs.get(session_id)
            return runs[-1] if runs else None

    def active(self, session_id: str) -> TaskRun | None:
        run = self.latest(session_id)
        return run if run is not None and run.final is None else None

    def find(self, task_id: str) -> TaskRun | None:
        with self._lock:
            return next((r for runs in self._runs.values() for r in runs if r.task_id == task_id), None)

    def forget(self, session_id: str) -> None:
        with self._lock:
            self._runs.pop(session_id, None)
