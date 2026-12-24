from __future__ import annotations

import hashlib
import json
import uuid
import weakref
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Any, cast

from .. import budget
from .._vendor.contraprova.events import canonical_json
from .._vendor.contraprova.interfaces import TierLadder
from ..session import Runtime, SessionState
from ..ship import gate as gate_mod
from ..util.log import get_logger
from . import handover
from .brief import Brief, parse_brief
from .host import BACKEND
from .ladder import ladder_problems, max_attempts, start_index, tier_views
from .runs import TaskRun
from .state import Step, current_tier, first_step, replay, status_of

_log = get_logger("governance.engine")


@dataclass(frozen=True, slots=True)
class Launch:
    session_id: str
    task_id: str
    tier_index: int
    attempt: int


CURRENT: ContextVar[Launch | None] = ContextVar("boopis_launch", default=None)


STOPPED = "it was stopped"


class Refused(Exception):
    def __init__(self, message: str, code: str | None = None) -> None:
        super().__init__(message)
        self.code = code


class LaunchError(Exception): ...


def _refuse(message: str, code: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"status": "refused", "launched": False, "reason": message}
    return out | {"code": code} if code else out


def dispatch(rt: Runtime, state: SessionState, args: dict[str, Any]) -> dict[str, Any]:
    try:
        brief, ladder = _checked(rt, state, args)
        return _start(rt, state, brief, ladder)
    except Refused as exc:
        return _refuse(str(exc), exc.code)
    except Exception as exc:  # noqa: BLE001 - a tool handler never raises into Hermes
        _log.error("dispatch failed", exc_info=True)
        return {"error": f"dispatch failed: {type(exc).__name__}: {exc}", "code": "hx.internal_error"}


def _checked(rt: Runtime, state: SessionState, args: dict[str, Any]) -> tuple[Brief, TierLadder]:
    if state.mode != "governed":
        raise Refused("dispatch runs the governed cascade and this session is not governed.")
    problems = list(state.config_errors)
    if problems:
        raise Refused("the plugin configuration is invalid: " + "; ".join(problems))
    if state.settings.forks:
        raise Refused(
            "forks (contraprova's control replicates) are not yet supported. Set `forks` to false in the plugin "
            "settings; the cascade runs without them."
        )
    try:
        ladder = rt.ladder_of(state)
    except (ValueError, KeyError) as exc:
        raise Refused(f"the tier ladder is invalid: {exc}") from exc
    problems = ladder_problems(ladder, rt.provider_known, rt.start_tier_of(state))
    if problems:
        raise Refused("the tier ladder cannot run: " + "; ".join(problems))
    backend = rt.delegation_backend()
    if backend != BACKEND:
        raise Refused(
            f"Delegated work is routed by delegation.backend, which is {backend!r}; tiers only follow the "
            f"ladder when it is {BACKEND!r} (the host or installer sets it, with your consent). Nothing was launched."
        )
    _check_gate(rt, state)
    brief_text = args.get("brief")
    if not isinstance(brief_text, str):
        raise Refused("dispatch needs `brief`, a text that starts with the lines `scope:` and `goal:`.")
    brief, issues = parse_brief(brief_text, state.settings.cascade.brief_max_chars)
    if brief is None:
        raise Refused("; ".join(issues))
    active = rt.cascades.active(state.session_id)
    if active is not None:
        raise Refused(
            f"task {active.task_id} is still running; its outcome arrives as a message. "
            "Do not dispatch again until then."
        )
    if rt.active_parent() is None:
        raise Refused("dispatch can only run inside a session's turn, and none is active.")
    return brief, ladder


def _check_gate(rt: Runtime, state: SessionState) -> None:
    if state.gate_enabled is False:
        return
    command = state.project.settings.gate_command if state.project else None
    if not command and state.cwd:
        rt.take_trusted_project(state)
        command = state.project.settings.gate_command if state.project else None
    if not command:
        raise Refused(
            "governed mode needs the project's gate command, and none is configured and trusted "
            "(gate.command in .hermes/boopis.yaml, approved by the user). Nothing was launched.",
            gate_mod.NO_GATE,
        )
    try:
        gate_mod.parse_command(command)
    except ValueError as exc:
        raise Refused(f"the gate command cannot be used: {exc}. Nothing was launched.") from exc


def _start(rt: Runtime, state: SessionState, brief: Brief, ladder: TierLadder) -> dict[str, Any]:
    first = start_index(ladder, rt.start_tier_of(state))
    run = TaskRun(
        task_id=f"task-{uuid.uuid4().hex[:12]}",
        session_id=state.session_id,
        brief=brief,
        ladder=ladder,
        start_index=first,
        max_attempts=max_attempts(ladder, first),
        turn_id=state.track.turn_id,
    )
    rt.ledger(state).append(
        "task.created",
        "plugin",
        {
            "task_id": run.task_id,
            "title": brief.title,
            "kind": "code",
            "scope": list(brief.scope),
            "max_attempts": run.max_attempts,
            "prompt_sha256": hashlib.sha256(brief.text.encode("utf-8")).hexdigest(),
        },
    )
    rt.cascades.add(run)
    with run.lock:
        try:
            launch(rt, state, run, first_step(first), None)
        except LaunchError as exc:
            from .lifecycle import fail

            fail(rt, state, run, str(exc))
            return {"status": "failed", "task_id": run.task_id, "launched": False, "reason": str(exc)}
    result: dict[str, Any] = {
        "status": "dispatched",
        "task_id": run.task_id,
        "tier": ladder.tiers[first].name,
        "tiers": list(ladder.names[first:]),
        "max_attempts": run.max_attempts,
        "scope": list(brief.scope),
        "note": (
            "A worker is running on the first tier. The plugin, not you, escalates on a gate block, and tells you "
            "the final outcome in a message. End your turn now with one short line; do not poll or dispatch again."
        ),
    }
    if brief.ignored_test:
        result["ignored_test_command"] = brief.ignored_test
        result["test_note"] = "The brief's test: line was ignored: the gate runs the project's own pinned command."
    if run.final is not None:
        result.update(status=run.final.status, note=run.final.message)
    return result


def _router_hash(ladder: TierLadder, first: int) -> str:
    return hashlib.sha256(canonical_json({"cascade": ladder.to_dict(), "start_index": first}).encode()).hexdigest()


def launch(rt: Runtime, state: SessionState, run: TaskRun, step: Step, previous: handover.Failure | None) -> None:
    from .lifecycle import announce

    if run.stopped:
        raise LaunchError(STOPPED)
    tier = run.ladder.tiers[step.tier_index]
    stop = budget.cap_block(state, tier.model.provider, tier.model.id)
    if stop is not None:
        budget.record_block(rt, state, stop[1])
        raise LaunchError(stop[0])
    agent = rt.active_parent() or (run.parent() if run.parent else None)
    if agent is None:
        raise LaunchError("the orchestrator's session is not available to launch the next tier from.")
    ledger = rt.ledger(state)
    number = len(replay(ledger.read(), run.task_id)) + 1
    ledger.append(
        "route.decided",
        "plugin",
        {
            "task_id": run.task_id,
            "decision": step.decision,
            "action": tier.model.id,
            "propensities": {tier.model.id: 1.0},
            "router_hash": _router_hash(run.ladder, run.start_index),
            "features": {"attempt": min(1.0, (number - 1) / 2)},
            "tier": tier.name,
            "tier_index": step.tier_index,
            "attempt": number,
            "provider": tier.model.provider,
        },
    )
    announce(rt, state, run, "working", step.tier_index, number)
    try:
        run.parent = weakref.ref(agent)
    except TypeError:
        run.parent = lambda: agent
    context = handover.worker_context(
        run.brief,
        tier=tier.name,
        number=step.tier_index + 1,
        count=len(run.ladder.tiers),
        attempt=number,
        previous=previous,
        output_chars=state.settings.cascade.output_tail_chars,
        diff_chars=state.settings.cascade.diff_chars,
    )
    token = CURRENT.set(Launch(state.session_id, run.task_id, step.tier_index, number))
    try:
        raw = rt.ctx.dispatch_tool(
            "delegate_task",
            {"tasks": [{"goal": handover.worker_goal(run.brief), "context": context}]},
            parent_agent=agent,
        )
    except Exception as exc:
        raise LaunchError(f"delegate_task failed: {type(exc).__name__}: {exc}") from exc
    finally:
        CURRENT.reset(token)
    _check_launched(raw)


def _check_launched(raw: str) -> None:
    try:
        reply = cast("dict[str, Any]", json.loads(raw))
    except (TypeError, ValueError) as exc:
        raise LaunchError(f"delegate_task answered something that is not JSON: {raw!r:.200}") from exc
    if reply.get("error"):
        raise LaunchError(f"the worker did not start: {reply['error']}")
    if reply.get("status") == "dispatched" or "results" in reply:
        return
    raise LaunchError(f"delegate_task did not start a worker: {raw!r:.300}")


def state_view(rt: Runtime, state: SessionState) -> dict[str, Any]:
    ladder = rt.ladder_of(state)
    view: dict[str, Any] = {"ladder": tier_views(ladder), "status": "idle"}
    run = rt.cascades.latest(state.session_id)
    task_id = run.task_id if run else _last_task(rt.ledger(state).read())
    if task_id is None:
        return view
    attempts = replay(rt.ledger(state).read(), task_id)
    status = status_of(ladder, attempts, gating=bool(run and run.gating))
    if run is not None and run.final is not None:
        status = run.final.status
    elif run is None and _closed(rt.ledger(state).read(), task_id):
        status = "failed"
    tier = current_tier(attempts)
    view.update(task_id=task_id, status=status or "working", attempt=len(attempts))
    if tier is not None:
        view.update(tier=ladder.tiers[tier].name, tier_index=tier)
    if run is not None:
        view.update(max_attempts=run.max_attempts)
        if run.reason:
            view["reason"] = run.reason
    return view


def _closed(events: list[dict[str, Any]], task_id: str) -> bool:
    return any(e["type"] == "task.closed" and e["payload"].get("task_id") == task_id for e in events)


def _last_task(events: list[dict[str, Any]]) -> str | None:
    created = [e["payload"]["task_id"] for e in events if e["type"] == "task.created"]
    cascades = [t for t in created if t.startswith("task-")]
    return cascades[-1] if cascades else None
