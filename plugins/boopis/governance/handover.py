from __future__ import annotations

import difflib
from collections.abc import Mapping
from dataclasses import dataclass

from .brief import Brief


@dataclass(frozen=True, slots=True)
class Failure:
    tier: str
    attempt: int
    gate: str
    reason: str
    output: str = ""
    diff: str = ""
    paths: tuple[str, ...] = ()
    scope_only: bool = False


_CONTRACT = """\
You are one attempt of a governed cascade: tier {number} of {count} ({tier}), attempt {attempt}. You were chosen by the system, not by the orchestrator, and a gate outside this conversation decides whether your work stands.

Rules:
- Change only files that match the scope below. If the job cannot be done inside it, stop and say so.
- Never edit, delete, rename or skip tests, test fixtures or CI configuration, even if a test looks wrong. Say so in your report instead.
- Read with `pack`. Write only with `ship`: send every edit of your change in one call. `ship` applies the edits, runs the project's pinned gate (its tests) and decides.
- If the gate fails, every file is restored exactly, you see the failing output, and your attempt is over: do not call `ship` again. The system decides whether another attempt follows, and hands it the gate's findings.
- If the gate passes, the change stands and your attempt is over.
- Finish with a short report (what you changed and why, or why you could not). The gate's verdict, not your report, is what counts.

Scope (the only paths you may change): {scope}
"""


def tail(text: str, limit: int) -> str:
    return text if len(text) <= limit else "[...]\n" + text[-limit:]


def head(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit] + "\n[... diff truncated]"


def unified_diff(before: Mapping[str, str], after: Mapping[str, str]) -> str:
    parts: list[str] = []
    for path in sorted({*before, *after}):
        old, new = before.get(path, ""), after.get(path, "")
        if old == new:
            continue
        parts.extend(
            difflib.unified_diff(
                old.splitlines(keepends=True),
                new.splitlines(keepends=True),
                fromfile=f"a/{path}" if path in before else "/dev/null",
                tofile=f"b/{path}" if path in after else "/dev/null",
            )
        )
        if parts and not parts[-1].endswith("\n"):
            parts[-1] += "\n\\ No newline at end of file\n"
    return "".join(parts)


def failure_section(failure: Failure, output_chars: int, diff_chars: int) -> str:
    lines = [
        "## Previous attempt failed",
        f"Tier {failure.tier}, attempt {failure.attempt}, was blocked by the gate {failure.gate}: {failure.reason}",
    ]
    if failure.scope_only:
        lines.append(
            "Nothing else was checked: the change broke the scope or touched a protected file. "
            "The work itself may be fine. Do it again inside the scope"
            + (f" (the offending paths: {', '.join(failure.paths)})." if failure.paths else ".")
        )
    lines.append(
        "The workspace was restored to exactly what it was before that attempt, so nothing from it is applied."
    )
    if failure.output.strip():
        lines += ["", "### Gate output (tail)", tail(failure.output.strip(), output_chars)]
    if failure.diff.strip():
        lines += ["", "### The rejected change (not applied)", head(failure.diff.rstrip(), diff_chars)]
    return "\n".join(lines)


def worker_context(
    brief: Brief,
    *,
    tier: str,
    number: int,
    count: int,
    attempt: int,
    previous: Failure | None,
    output_chars: int,
    diff_chars: int,
) -> str:
    contract = _CONTRACT.format(
        number=number, count=count, tier=tier, attempt=attempt, scope=", ".join(brief.scope)
    ).rstrip()
    parts = [contract, "## Brief", brief.text]
    if previous is not None:
        parts.append(failure_section(previous, output_chars, diff_chars))
    return "\n\n".join(parts)


def worker_goal(brief: Brief) -> str:
    return brief.goal or "Carry out the brief below."
