from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, Literal

PermissionDecision = Literal["none", "allow", "ask", "deny"]
_RANK: Mapping[str, int] = {"none": 0, "allow": 1, "ask": 2, "deny": 3}


@dataclass(frozen=True, slots=True)
class Outcome:
    hook_id: str
    exit_code: int | None
    stdout: str = ""
    stderr: str = ""
    timed_out: bool = False
    truncated: bool = False
    error: str = ""
    duration_s: float = 0.0


@dataclass(frozen=True, slots=True)
class Verdict:
    permission: PermissionDecision = "none"
    block: bool = False
    reason: str = ""
    context: str = ""
    updated_input: Mapping[str, Any] | None = None
    system_message: str = ""
    errors: tuple[str, ...] = ()
    hook_ids: tuple[str, ...] = ()

    @property
    def blocks(self) -> bool:
        return self.block or self.permission == "deny"


def combine(verdicts: list[Verdict]) -> Verdict:
    if not verdicts:
        return Verdict()
    permission: PermissionDecision = max((v.permission for v in verdicts), key=lambda p: _RANK[p])
    updated: Mapping[str, Any] | None = None
    for v in verdicts:
        if v.updated_input is not None:
            updated = v.updated_input
    blockers = [v for v in verdicts if v.blocks]
    reasons = [v.reason for v in (blockers or verdicts) if v.reason]
    return Verdict(
        permission=permission,
        block=any(v.block for v in verdicts),
        reason="\n".join(reasons),
        context="\n\n".join(v.context for v in verdicts if v.context),
        updated_input=updated,
        system_message="\n".join(v.system_message for v in verdicts if v.system_message),
        errors=tuple(e for v in verdicts for e in v.errors),
        hook_ids=tuple(i for v in verdicts for i in v.hook_ids),
    )


@dataclass(frozen=True, slots=True)
class Directive:
    action: Literal["none", "block", "approve", "modify"] = "none"
    message: str = ""
    rule_key: str = ""
    args: Mapping[str, Any] = field(default_factory=dict)
    allowed_by_hook: bool = False
