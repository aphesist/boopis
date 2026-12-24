from __future__ import annotations

import hashlib
from collections.abc import Mapping, Sequence
from typing import Any

from .. import turns
from .._vendor.contraprova.log import read_events
from .._vendor.contraprova.projections import TERMINAL, project_tasks
from ..session import Runtime, SessionState
from ..util.log import get_logger
from . import consent, handover
from .engine import CURRENT, STOPPED, LaunchError, launch
from .links import Refusal, WorkerLink
from .runs import Final, TaskRun
from .state import Attempt, next_step, replay

_log = get_logger("governance.lifecycle")
SUBMISSION_GATE = "T0.submission"
SHIP_MARGIN_S = 300.0
AFTER_STOP = "Nothing of it was kept. Tell the user it was stopped, and stop. Do not dispatch it again."


def announce(rt: Runtime, state: SessionState, run: TaskRun, status: str, tier_index: int, attempt: int) -> None:
    payload = {
        "task_id": run.task_id,
        "tier": run.ladder.tiers[tier_index].name,
        "tier_index": tier_index,
        "status": status,
        "attempt": attempt,
    }
    try:
        rt.ctx.emit_to_session(state.session_id, "cascade.updated", payload)
    except Exception:  # noqa: BLE001 - a viewer problem never stops a cascade
        _log.warning("cascade.updated not delivered", exc_info=True)


def on_start(rt: Runtime, **kw: Any) -> None:
    launching = CURRENT.get()
    child = str(kw.get("child_session_id") or "")
    run = rt.cascades.find(launching.task_id) if launching is not None else None
    if launching is None or run is None or not child:
        return
    tier = run.ladder.tiers[launching.tier_index]
    link = WorkerLink(
        session_id=child,
        parent_session_id=launching.session_id,
        task_id=launching.task_id,
        tier_index=launching.tier_index,
        tier=tier.name,
        attempt=launching.attempt,
        provider=tier.model.provider,
        model=tier.model.id,
        scope=run.brief.scope,
    )
    run.worker, link.stopped = child, run.stopped
    rt.links[child] = link
    state = rt.state(launching.session_id)
    rt.ledger(state).append(
        "task.claimed",
        link.actor,
        {"task_id": run.task_id, "worker": link.actor, "attempt": link.attempt, "tier": link.tier},
    )


def stop_worker(rt: Runtime, session_id: str, child: str) -> bool:
    run = rt.cascades.active(session_id)
    if run is None or run.worker != child:
        return False
    run.stopped = True
    link = rt.links.get(child)
    return link is None or consent.stop(rt, link)


def on_stop(rt: Runtime, **kw: Any) -> None:
    link = rt.links.pop(str(kw.get("child_session_id") or ""), None)
    run = rt.cascades.find(link.task_id) if link is not None else None
    if link is None or run is None:
        return
    state = rt.state(link.parent_session_id)
    if kw.get("child_status") == "interrupted":
        run.stopped = True
        consent.stop(rt, link)
    consent.end(rt, link)
    gate_s = float(state.project.settings.gate_timeout_s) if state.project else 600.0
    settled = link.shipping.acquire(timeout=gate_s + SHIP_MARGIN_S)
    if settled:
        link.shipping.release()
    _tell_how_it_ended(rt, state, run, link, kw, settled)
    with run.lock:
        if not settled:
            fail(rt, state, run, "its change was still being checked when the worker ended", code="ship_unsettled")
            return
        try:
            _advance(rt, state, run, link, kw)
        except Exception as exc:  # noqa: BLE001
            _log.error("the cascade could not advance after attempt %d", link.attempt, exc_info=True)
            fail(
                rt,
                state,
                run,
                f"internal error after attempt {link.attempt}: {type(exc).__name__}: {exc}",
                code="internal_error",
            )


_CHILD_STATUS = {"completed": "done", "interrupted": "stopped"}


def _tell_how_it_ended(
    rt: Runtime, state: SessionState, run: TaskRun, link: WorkerLink, kw: Mapping[str, Any], settled: bool
) -> None:
    if not settled:
        outcome = "unknown"
    elif link.verdict == "pass":
        outcome = "shipped"
    elif link.refusal is not None:
        outcome = link.refusal.code
    elif link.stopped:
        outcome = "stopped"
    else:
        outcome = "nothing" if link.verdict is None and link.failure is None else "gate"
    duration = kw.get("duration_ms")
    worker = {
        "child_session_id": link.session_id,
        "task_id": run.task_id,
        "turn_id": run.turn_id,
        "model": f"{link.provider}/{link.model}",
        "goal": handover.worker_goal(run.brief),
        "status": _CHILD_STATUS.get(str(kw.get("child_status")), "failed"),
        "outcome": outcome,
        "summary": str(kw.get("child_summary") or ""),
        "duration_ms": duration if isinstance(duration, int) else None,
    }
    turns.worker_ended(rt, state, worker)


def _advance(rt: Runtime, state: SessionState, run: TaskRun, link: WorkerLink, kw: Mapping[str, Any]) -> None:
    run.gating = False
    if link.verdict != "pass" and run.stopped and link.refusal is None:
        fail(rt, state, run, STOPPED, code="stopped", advice=AFTER_STOP)
        return
    if link.verdict is None:
        _close_without_ship(rt, state, run, link, str(kw.get("child_status") or "ended"), kw.get("child_summary"))
    ledger = rt.ledger(state)
    if link.refusal is not None and link.verdict == "block" and link.gate == consent.APPROVAL_GATE:
        fail(rt, state, run, link.refusal.reason, code=link.refusal.code, advice=_after_refusal(link.refusal))
        return
    attempts = replay(ledger.read(), run.task_id)
    step = next_step(run.ladder, attempts)
    if step.kind != "launch":
        finish(rt, state, run, attempts, step.kind)
        return
    announce(rt, state, run, "escalating", link.tier_index, link.attempt)
    try:
        launch(rt, state, run, step, link.failure)
    except LaunchError as exc:
        fail(rt, state, run, str(exc))


def _after_refusal(refusal: Refusal) -> str:
    if refusal.words:
        return (
            f'Nothing was written. They said: "{refusal.words}". Dispatch again only for what those words ask for; '
            "otherwise tell the user what was not done, and stop."
        )
    return "Nothing was written. Tell the user the change was not made and why, and stop. Do not dispatch it again."


def _submitted(events: Sequence[Mapping[str, Any]], task_id: str) -> bool:
    for event in reversed(events):
        if event["payload"].get("task_id") != task_id:
            continue
        if event["type"] == "task.submitted":
            return True
        if event["type"] == "task.claimed":
            return False
    return False


def _close_without_ship(
    rt: Runtime, state: SessionState, run: TaskRun, link: WorkerLink, status: str, summary: Any
) -> None:
    from ..ship.gate import blocked_payload

    known = link.failure
    gate = known.gate if known is not None else SUBMISSION_GATE
    reason = (
        known.reason
        if known is not None
        else "the worker finished without shipping any change"
        if status == "completed"
        else f"the worker ended without shipping any change (status: {status})"
    )
    ledger = rt.ledger(state)
    if not _submitted(ledger.read(), run.task_id):
        ledger.append(
            "task.submitted",
            link.actor,
            {
                "task_id": run.task_id,
                "attempt": link.attempt,
                "tier": link.tier,
                "files": [],
                "files_sha256": hashlib.sha256(b"").hexdigest(),
            },
        )
    ledger.append("gate.decided", "gate", blocked_payload(run.task_id, gate, reason) | handover_tags(link))
    link.verdict, link.gate = "block", gate
    if known is None:
        report = str(summary or "").strip()
        link.failure = handover.Failure(
            tier=link.tier,
            attempt=link.attempt,
            gate=gate,
            reason=reason,
            output=f"The worker's own report (not verified): {report}" if report else "",
        )


def handover_tags(link: WorkerLink) -> dict[str, Any]:
    return {"attempt": link.attempt, "tier": link.tier}


def _report(events: Sequence[Mapping[str, Any]], run: TaskRun, attempts: Sequence[Attempt]) -> list[str]:
    findings: dict[int, tuple[str, str]] = {}
    seen = 0
    for event in events:
        payload = event["payload"]
        if event["type"] == "gate.decided" and payload.get("task_id") == run.task_id:
            seen += 1
            findings[seen] = (str(payload.get("gate") or ""), str(payload.get("reason") or ""))
    lines: list[str] = []
    for attempt in attempts:
        tier = run.ladder.tiers[attempt.tier_index].name
        gate, reason = findings.get(attempt.number, ("", ""))
        if attempt.verdict == "pass":
            lines.append(f"- attempt {attempt.number}, tier {tier}: passed the gate")
        else:
            lines.append(f"- attempt {attempt.number}, tier {tier}: blocked by {gate or 'the gate'}: {reason[:300]}")
    return lines


def _shipped(events: Sequence[Mapping[str, Any]], run: TaskRun) -> str:
    ship = next(
        (
            e["payload"]
            for e in reversed(events)
            if e["type"] == "ship.applied" and e["payload"].get("task_id") == run.task_id
        ),
        None,
    )
    if ship is None:
        return ""
    files = ", ".join(f["path"] for f in ship["files"])
    checkpoint = next(
        (
            e["payload"]
            for e in reversed(events)
            if e["type"] == "checkpoint.committed" and e["payload"].get("ship_id") == ship["ship_id"]
        ),
        None,
    )
    where = f" Checkpoint {checkpoint['ref']} at {checkpoint['commit'][:12]}." if checkpoint else ""
    return f"Changed: {files}.{where}"


def outcome_text(rt: Runtime, state: SessionState, run: TaskRun, attempts: Sequence[Attempt], status: str) -> str:
    events = rt.ledger(state).read()
    last = attempts[-1]
    tier = run.ladder.tiers[last.tier_index]
    where = f"tier {last.tier_index + 1} of {len(run.ladder.tiers)} ({tier.name})"
    if status == "passed":
        head = f"PASSED at {where}, on attempt {last.number}. The project's gate decided, not a worker's report."
        tail = _shipped(events, run)
        advice = "Tell the user what changed, in a few lines, and stop. Do not dispatch again unless asked."
    else:
        head = f"FAILED after the last tier, {where}, in {last.number} attempt(s). The workspace is unchanged."
        tail = ""
        advice = "Tell the user it failed and why (the last finding is above), and stop. Do not retry it yourself."
    lines = [f"[boopis cascade] Task {run.task_id}: {head}", *_report(events, run, attempts)]
    if tail:
        lines.append(tail)
    lines.append(advice)
    return "\n".join(lines)


def close_task(rt: Runtime, state: SessionState, run: TaskRun, reason: str, detail: str = "") -> None:
    ledger = rt.ledger(state)
    task = project_tasks(read_events(ledger.path)).get(run.task_id)
    if task is None or task.status in TERMINAL:
        return
    payload = {"task_id": run.task_id, "status": "failed", "reason": reason}
    ledger.append("task.closed", "plugin", payload | ({"detail": detail[:500]} if detail else {}))


def finish(rt: Runtime, state: SessionState, run: TaskRun, attempts: Sequence[Attempt], status: str) -> None:
    last = attempts[-1]
    tier = run.ladder.tiers[last.tier_index]
    passed = status == "passed"
    rt.ledger(state).append(
        "outcome.scored",
        "plugin",
        {
            "arm": "governed",
            "task_id": run.task_id,
            "log_task_id": run.task_id,
            "solved": passed,
            "gate_passed": passed,
            "model": tier.model.id,
            "evidence": {"source": "project gate", "tier": tier.name, "attempts": len(attempts)},
        },
    )
    if not passed:
        close_task(rt, state, run, "ladder_spent", f"{last.number} attempt(s); the last tier, {tier.name}, was blocked")
    message = outcome_text(rt, state, run, attempts, status)
    run.final = Final("passed" if passed else "failed", tier.name, len(attempts), message)
    announce(rt, state, run, run.final.status, last.tier_index, last.number)


def fail(
    rt: Runtime,
    state: SessionState,
    run: TaskRun,
    reason: str,
    code: str = "launch_failed",
    advice: str = "Tell the user, and stop. Do not retry it yourself.",
) -> None:
    try:
        close_task(rt, state, run, code, reason)
    except Exception:  # noqa: BLE001 - the task still ends, and the orchestrator is still told
        _log.error("task.closed not recorded", exc_info=True)
    attempts = replay(rt.ledger(state).read(), run.task_id)
    index = attempts[-1].tier_index if attempts else run.start_index
    tier = run.ladder.tiers[index]
    run.reason = reason
    message = (
        f"[boopis cascade] Task {run.task_id} FAILED after {len(attempts)} attempt(s), before a gate could decide: "
        f"{reason}\n{advice}"
    )
    run.final = Final("failed", tier.name, len(attempts), message)
    announce(rt, state, run, "failed", index, len(attempts))


def is_completion(user_message: str) -> bool:
    return "ASYNC DELEGATION" in user_message


def turn_directive(rt: Runtime, state: SessionState, user_message: str) -> dict[str, Any] | None:
    run = rt.cascades.latest(state.session_id)
    if run is None:
        return None
    with run.lock:
        if run.final is not None:
            if run.told:
                return None
            run.told = True
            return {"context": run.final.message}
        if is_completion(user_message):
            attempts = replay(rt.ledger(state).read(), run.task_id)
            tier = run.ladder.tiers[attempts[-1].tier_index].name if attempts else "?"
            return {
                "action": "block",
                "message": f"boopis: task {run.task_id} is running on tier {tier}; the plugin escalates "
                "on a gate block and reports the outcome when it ends.",
            }
        return {
            "context": f"[boopis cascade] Task {run.task_id} is still running; the plugin will report its outcome. "
            "Do not dispatch again."
        }
