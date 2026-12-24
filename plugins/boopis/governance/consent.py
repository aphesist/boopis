from __future__ import annotations

import time
from collections.abc import Callable, Mapping
from dataclasses import replace
from typing import TYPE_CHECKING, Any, Final

from .. import policy, turns
from ..forms.presets import Draft
from ..hostsecrets.channel import HostChannel
from ..session import Caller, Runtime
from ..util.log import get_logger
from .links import Refusal, WorkerLink
from .shown import TooLong, Unshowable

if TYPE_CHECKING:
    from ..forms.model import Form
    from ..forms.service import FormService

_log = get_logger("governance.consent")
Shown = tuple[str, dict[str, Any]]
ASK_S: Final = 300.0
GRACE_S: Final = 5.0
LOOK_S: Final = 1.0
LOOKS: Final = 2
MAX_ASKS: Final = 20
APP_CLOSED: Final = "app_closed"
MAY_GO_ON: Final = frozenset({"ask_too_long", "ask_busy"})
NO_STEP_ASKS: Final = "auto"
REASONS: Final[Mapping[str, str]] = {
    "ask_declined": "the person denied it",
    "ask_unanswered": "nobody answered the question in time",
    "ask_withdrawn": "the worker was stopped before the person answered",
    "ask_failed": "the person could not be asked",
    "ask_unshowable": "it could not be shown to the person safely",
    "ask_limit": "this worker has asked too many times",
    "ask_busy": "another question of this worker is still open; make one such call at a time",
    "ask_too_long": "it is too long to be shown to the person whole; send it in smaller parts",
}


def _schema(whole: bool) -> dict[str, Any]:
    choices = ["once", "session"] if whole else ["once"]
    return {
        "type": "object",
        "properties": {"choice": {"type": "string", "enum": choices}},
        "required": ["choice"],
    }


def decision_for(
    rt: Runtime, caller: Caller, tool: str, args: Mapping[str, Any]
) -> tuple[policy.Decision, tuple[str, ...]]:
    assert caller.link is not None
    call, session = policy.ToolCall(tool, args, caller.link.session_id), rt.policy_for(caller)
    careful, given = session.careful, list[str]()
    while True:
        decision = policy.check(call, session)
        if decision.kind != "approve":
            return decision, tuple(given)
        approval = caller.state.allowed_asks.get(_grant(careful, tool, decision))
        if approval is None:
            return decision, ()
        given.append(approval)
        if decision.reason == "careful" and session.careful != NO_STEP_ASKS:
            session = replace(session, careful=NO_STEP_ASKS)
            continue
        others = tuple(rule for rule in session.ask if rule.strip() != decision.rule)
        if len(others) == len(session.ask):
            return policy.ALLOW, tuple(given)
        session = replace(session, ask=others, default="allow")


def _grant(careful: str, tool: str, decision: policy.Decision) -> tuple[str, str, str]:
    return careful, tool, decision.rule_key


def require(
    rt: Runtime, caller: Caller, tool: str, args: Mapping[str, Any], show: Callable[[], Shown]
) -> dict[str, Any] | None:
    decision, given = decision_for(rt, caller, tool, args)
    if decision.kind == "approve":
        refusal = ask(rt, caller, tool, decision, show)
        if refusal is not None:
            record_refused(rt, caller, tool, args, refusal)
            return refuse(caller, refusal)
        decision, given = decision_for(rt, caller, tool, args)[0], ()
    if decision.kind == "block":
        return {"status": "refused", "wrote_nothing": True, "code": decision.reason, "reason": decision.message}
    for approval in given:
        _decided(rt, caller, approval, "approve", by="user", scope="session", tool=tool, given_before=True)
    return None


def ask(rt: Runtime, caller: Caller, tool: str, decision: policy.Decision, show: Callable[[], Shown]) -> Refusal | None:
    link = caller.link
    assert link is not None
    if not link.asking.acquire(blocking=False):
        return _refusal("ask_busy")
    try:
        link.asked += 1
        return _refusal("ask_limit") if link.asked > MAX_ASKS else _ask(rt, caller, link, tool, decision, show)
    finally:
        link.asking.release()


def _ask(
    rt: Runtime, caller: Caller, link: WorkerLink, tool: str, decision: policy.Decision, show: Callable[[], Shown]
) -> Refusal | None:
    state = caller.state
    grant = _grant(state.careful, tool, decision)
    asked: list[str] = []
    try:
        title, about = show()
        result = _answer(
            rt,
            caller,
            link,
            title,
            about,
            lambda form_id: _requested(rt, caller, form_id, tool, title, decision, asked),
        )
        refusal = _recorded(rt, caller, link, tool, asked, result)
        if asked:
            ended = refusal.code if refusal is not None else _choice(result)
            turns.asked(rt, state, asked[0], link.session_id, title, about, str(ended))
    except TooLong:
        return _refusal("ask_too_long")
    except Unshowable:
        _log.warning("a worker's call could not be shown whole, so it was not asked about", exc_info=True)
        return _refusal("ask_unshowable")
    except Exception:  # noqa: BLE001 - a question that cannot be asked is a refusal
        _log.error("a worker's question could not be asked", exc_info=True)
        return _refusal("ask_failed")
    if refusal is None and _choice(result) == "session":
        with state.lock:
            if state.careful == grant[0]:
                state.allowed_asks[grant] = asked[0]
    return refusal


def _choice(result: Mapping[str, Any]) -> str | None:
    values = result.get("values") if result.get("status") == "submitted" else None
    choice = values.get("choice") if isinstance(values, dict) else None
    return choice if choice in ("once", "session") else None


def _recorded(
    rt: Runtime, caller: Caller, link: WorkerLink, tool: str, asked: list[str], result: Mapping[str, Any]
) -> Refusal | None:
    choice, status = _choice(result), result.get("status")
    if link.ended:
        refusal: Refusal | None = _refusal("ask_withdrawn")
    elif choice is not None:
        refusal = None
    elif status == "cancelled":
        refusal = _refusal("ask_declined", str(result.get("note") or ""))
    else:
        refusal = _refusal("ask_unanswered")
    if not asked:
        return refusal or _refusal("ask_failed")
    if refusal is None:
        _decided(rt, caller, asked[0], "approve", by="user", scope=choice, tool=tool)
    elif refusal.code == "ask_declined":
        _decided(rt, caller, asked[0], "deny", by="user", reason=refusal.code, tool=tool)
    else:
        kind = "timeout" if refusal.code == "ask_unanswered" else "deny"
        closed = {"app_closed": True} if result.get("why") == APP_CLOSED else {}
        _decided(rt, caller, asked[0], kind, by="plugin", reason=refusal.code, tool=tool, **closed)
    return refusal


def _requested(
    rt: Runtime, caller: Caller, form_id: str, tool: str, title: str, decision: policy.Decision, asked: list[str]
) -> None:
    from ..hooks import ledger_identity

    actor, tags = ledger_identity(caller)
    payload = {"approval_id": form_id, "kind": tool, "summary": title, "rule": decision.rule or decision.reason}
    rt.ledger(caller.state).append("approval.requested", actor, payload | tags)
    asked.append(form_id)


def _decided(rt: Runtime, caller: Caller, approval: str, decision: str, *, by: str, **more: Any) -> None:
    assert caller.link is not None
    payload = {"approval_id": approval, "decision": decision, "decided_by": by, "surface": "app"}
    actor = "plugin" if more.get("given_before") else by
    rt.ledger(caller.state).append("approval.decided", actor, payload | more | {"task_id": caller.link.task_id})


def _refusal(code: str, words: str = "") -> Refusal:
    return Refusal(code, REASONS[code], words)


def _answer(
    rt: Runtime, caller: Caller, link: WorkerLink, title: str, about: dict[str, Any], opened: Callable[[str], None]
) -> dict[str, Any]:
    from ..forms.tools import service

    forms = service(rt)
    draft = Draft("permission", title, "", _schema(about.get("whole") is True), about=about)
    HostChannel().app_gone()
    with link.lock:
        if link.ended:
            return {}
        form = forms.open(caller.state.session_id, caller, draft, expires_s=ASK_S)
        link.ask = form.form_id
    try:
        opened(form.form_id)
        _wait(forms, form)
        return dict(form.result or {})
    finally:
        forms.expire(form.form_id)
        with link.lock:
            link.ask = ""


def _wait(forms: FormService, form: Form) -> None:
    end, missed = time.monotonic() + ASK_S + GRACE_S, 0
    while form.status == "open" and (left := end - time.monotonic()) > 0:
        forms.wait(form, min(LOOK_S, left))
        if form.status != "open":
            return
        missed = missed + 1 if HostChannel().app_gone() else 0
        if missed >= LOOKS:
            forms.expire(form.form_id, APP_CLOSED)
    forms.expire(form.form_id)


def stop(rt: Runtime, link: WorkerLink) -> bool:
    in_time = link.stop()
    end(rt, link)
    try:
        from ..exec import stop_session

        stop_session(link.session_id, "the worker was stopped")
    except Exception:  # noqa: BLE001 - its code has no way to write; the ship is what the stop holds back
        _log.error("a stopped worker's code could not be ended", exc_info=True)
    return in_time


def end(rt: Runtime, link: WorkerLink) -> None:
    from ..forms.tools import service

    with link.lock:
        link.ended = True
        waiting = link.ask
    if waiting:
        service(rt).expire(waiting, "stopped")


def refuse(caller: Caller, refusal: Refusal) -> dict[str, Any]:
    link = caller.link
    assert link is not None
    over = refusal.code not in MAY_GO_ON
    if over:
        link.refusal = refusal
    said = f' They said: "{refusal.words}".' if refusal.words else ""
    again = "" if refusal.code in MAY_GO_ON else " Do not try the same thing another way."
    return {
        "status": "refused",
        "wrote_nothing": True,
        "code": refusal.code,
        "reason": f"This did not run: {refusal.reason}.{said}{again}",
        **({"attempt_over": link.closed_reason()} if over else {}),
    }


def record_refused(rt: Runtime, caller: Caller, tool: str, args: Any, refusal: Refusal) -> None:
    from ..hooks import ledger_identity, tool_called_payload

    link = caller.link
    assert link is not None
    index = next((i for i, (name, _) in enumerate(link.calls) if name == tool), None)
    call_id = link.calls.pop(index)[1] if index is not None else ""
    actor, tags = ledger_identity(caller)
    payload = tool_called_payload(call_id, tool, "blocked", 0, args, error_code="hx.policy.denied")
    try:
        rt.ledger(caller.state).append("tool.called", actor, payload | {"reason": refusal.code} | tags)
    except Exception:  # noqa: BLE001 - the refusal stands whether or not it could be recorded
        _log.error("a refused call was not recorded", exc_info=True)
