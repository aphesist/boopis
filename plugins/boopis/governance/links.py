from __future__ import annotations

import threading
from dataclasses import dataclass, field

from .handover import Failure


@dataclass(frozen=True, slots=True)
class Refusal:
    code: str
    reason: str
    words: str = ""


@dataclass(slots=True)
class WorkerLink:
    session_id: str
    parent_session_id: str
    task_id: str
    tier_index: int
    tier: str
    attempt: int
    provider: str
    model: str
    scope: tuple[str, ...]
    verdict: str | None = None
    gate: str = ""
    failure: Failure | None = None
    calls: list[tuple[str, str]] = field(default_factory=list)
    lock: threading.Lock = field(default_factory=threading.Lock)
    shipping: threading.Lock = field(default_factory=threading.Lock)
    asking: threading.Lock = field(default_factory=threading.Lock)
    asked: int = 0
    ask: str = ""
    ended: bool = False
    stopped: bool = False
    kept: bool = False
    refusal: Refusal | None = None

    @property
    def actor(self) -> str:
        return f"worker:{self.provider}/{self.model}"

    def stop(self) -> bool:
        with self.lock:
            self.stopped = self.ended = True
            return not self.kept

    def keep(self) -> bool:
        with self.lock:
            self.kept = not self.stopped
            return self.kept

    def closed_reason(self) -> str:
        if self.stopped and not self.kept:
            return "This worker was stopped, so nothing more of it runs. Stop now."
        if self.refusal is not None:
            return (
                f"This attempt is over: {self.refusal.reason}. Nothing of it was done. Do not call ship or exec again: stop and "
                "say so in your short report."
            )
        if self.verdict is None:
            return ""
        return (
            f"The gate has already decided this attempt ({self.verdict}), so it is over. Do not call ship again: "
            "stop and give your short report. The system decides what happens next."
        )
