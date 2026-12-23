from __future__ import annotations

from dataclasses import dataclass, field

from .handover import Failure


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

    @property
    def actor(self) -> str:
        return f"worker:{self.provider}/{self.model}"

    def closed_reason(self) -> str:
        if self.verdict is None:
            return ""
        return (
            f"The gate has already decided this attempt ({self.verdict}), so it is over. Do not call ship again: "
            "stop and give your short report. The system decides what happens next."
        )
