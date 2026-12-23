from __future__ import annotations

import threading
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Literal

APPROVING = frozenset({"once", "session", "always"})
RULE_PREFIX = "boopis:budget:"


def money(value: float) -> str:
    return f"${value:.2f}"


@dataclass(slots=True)
class RunBudget:
    turn_id: str = ""
    spent_usd: float = 0.0
    unpriced: set[str] = field(default_factory=set)
    raises: int = 0
    unpriced_ok: bool = False
    pending: str = ""
    stopped: str = ""
    pauses: int = 0
    stop_recorded: bool = False
    lock: threading.RLock = field(default_factory=threading.RLock)


@dataclass(frozen=True, slots=True)
class Verdict:
    kind: Literal["pause", "stop"]
    message: str
    reason: str
    rule_key: str = ""


def begin(run: RunBudget, turn_id: str) -> None:
    with run.lock:
        run.turn_id = turn_id
        run.spent_usd = 0.0
        run.unpriced.clear()
        run.raises = 0
        run.unpriced_ok = False
        run.pending = ""
        run.stopped = ""
        run.stop_recorded = False


def stop(run: RunBudget, why: str) -> bool:
    with run.lock:
        run.stopped = run.stopped or why
        first = not run.stop_recorded
        run.stop_recorded = True
        return first


def first_stop(run: RunBudget) -> bool:
    with run.lock:
        first = not run.stop_recorded
        run.stop_recorded = True
        return first


def add(run: RunBudget, api_usd: float | None, unpriced: Iterable[str]) -> None:
    with run.lock:
        if api_usd is not None:
            run.spent_usd += api_usd
        run.unpriced.update(unpriced)


def limit(run: RunBudget, cap: float) -> float:
    return cap * (1 + run.raises)


def check(run: RunBudget, *, cap: float, spend_tier: str, bot: str, asked_by: str, session_id: str) -> Verdict | None:
    with run.lock:
        if run.pending:
            run.pending = ""
            run.stopped = "no_answer"
        if run.stopped:
            return Verdict("stop", stopped_message(bot, run.stopped, cap), "run_cap_stopped")
        unmeasured = bool(run.unpriced) and not run.unpriced_ok
        if not unmeasured and run.spent_usd < limit(run, cap):
            return None
        if spend_tier == "block":
            run.stopped = "rule"
            return Verdict("stop", stopped_message(bot, "rule", cap, run.spent_usd), "run_cap_stopped")
        run.pauses += 1
        run.pending = f"{RULE_PREFIX}{session_id}:{run.turn_id}:{run.pauses}"
        message = (
            _unmeasured_message(bot, cap, sorted(run.unpriced))
            if unmeasured
            else _pause_message(bot, cap, run.spent_usd, limit(run, cap) + cap, run.raises)
        )
        return Verdict("pause", f"{message} {asked_by}".strip(), "run_cap_paused", run.pending)


def answered(run: RunBudget, rule_key: str, choice: str) -> bool:
    with run.lock:
        if not run.pending or rule_key != run.pending:
            return False
        run.pending = ""
        if choice in APPROVING:
            if run.unpriced and not run.unpriced_ok:
                run.unpriced_ok = True
            else:
                run.raises += 1
        else:
            run.stopped = "denied" if choice == "deny" else "no_answer"
        return True


def _pause_message(bot: str, cap: float, spent: float, next_limit: float, raises: int) -> str:
    raised = f" (raised {raises} {'time' if raises == 1 else 'times'} for this run)" if raises else ""
    return (
        f"{bot} has spent {money(spent)} of its {money(cap)} cap for this run{raised}. "
        f"Allow: this run may spend up to {money(next_limit)}. Deny, or no answer: the run stops here. "
        "The dollars are what these tokens cost on the API, also on a subscription, so the cap works as a token budget."
    )


def _unmeasured_message(bot: str, cap: float, models: list[str]) -> str:
    return (
        f"{bot} has a {money(cap)} cap for this run, but no price is known for {', '.join(models)}, "
        "so its spend cannot be measured. Allow: this run goes on without a measured cap. "
        "Deny, or no answer: the run stops here."
    )


def stopped_message(bot: str, why: str, cap: float, spent: float | None = None) -> str:
    cause = {
        "rule": f"it reached its {money(cap)} cap for this run"
        + (f" ({money(spent)} spent)" if spent is not None else "")
        + " and its rule for spending past the cap is Block",
        "denied": f"the owner did not raise its {money(cap)} cap for this run",
        "no_answer": f"nobody answered at its {money(cap)} cap for this run",
    }.get(why, f"it reached its {money(cap)} cap for this run")
    return (
        f"The run of {bot} has stopped: {cause}. Do not call more tools in this turn. "
        "Reply with what you did so far and what is left, then stop."
    )
