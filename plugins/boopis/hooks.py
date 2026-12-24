from __future__ import annotations

import hashlib
from collections.abc import Mapping
from typing import Any

from . import budget, control, policy, turns
from .bots import origin
from .bots.rules import BotRules
from .hermes_api import bound
from .ledger import project_costs, usage_event_payload
from .policy import Decision, ToolCall
from .policy.types import block as block_decision
from .session import Caller, Runtime, SessionState
from .util.log import get_logger

_log = get_logger("hooks")
_runtime: Runtime | None = None
_STATUSES = frozenset({"ok", "error", "blocked"})


def install(runtime: Runtime) -> None:
    global _runtime
    _runtime = runtime


def runtime() -> Runtime:
    global _runtime
    if _runtime is None:
        _runtime = Runtime(bound())
    return _runtime


def _block(message: str) -> dict[str, Any]:
    return {"action": "block", "message": message}


def _args_digest(args: Any) -> str:
    from ._vendor.contraprova.events import canonical_json

    try:
        text = canonical_json(args if args is not None else {})
    except (TypeError, ValueError):
        text = repr(args)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _locked(rt: Runtime, session_id: str, **info: str) -> SessionState:
    return rt.lock(session_id, **info)


def _caller(rt: Runtime, kw: Mapping[str, Any]) -> Caller:
    return rt.caller(str(kw.get("session_id") or ""))


def _actor(caller: Caller) -> str:
    return caller.link.actor if caller.link is not None else caller.state.actor()


def _tags(caller: Caller) -> dict[str, Any]:
    link = caller.link
    if link is None:
        return {}
    return {"role": "worker", "task_id": link.task_id, "tier": link.tier, "attempt": link.attempt}


def ledger_identity(caller: Caller) -> tuple[str, dict[str, Any]]:
    return _actor(caller), _tags(caller)


def pre_tool_call(tool_name: str = "", args: Mapping[str, Any] | None = None, **kw: Any) -> dict[str, Any] | None:
    try:
        rt = runtime()
        session_id = str(kw.get("session_id") or "")
        caller = _caller(rt, kw)
        call = ToolCall(
            tool_name, args or {}, session_id, str(kw.get("tool_call_id") or ""), turn_id=str(kw.get("turn_id") or "")
        )
        decision = _control_gate(rt, _budget_gate(rt, caller, policy.check(call, rt.policy_for(caller))))
        if tool_name == "leave_blank" and decision.kind != "block":
            _note_blank_call(rt, session_id, args, call.tool_call_id)
        if decision.kind == "block" and call.tool_call_id:
            caller.state.blocked_calls[call.tool_call_id] = "hx.policy.denied"
            caller.state.blocked_rules[call.tool_call_id] = (decision.reason, decision.rule)
        if caller.link is not None:
            _worker_pre_call(
                rt, caller, call, args, blocked=decision.kind == "block", why=(decision.reason, decision.rule)
            )
        return decision.directive()
    except Exception:  # noqa: BLE001 - the policy hook fails closed
        _log.error("pre_tool_call failed closed for tool=%s", tool_name, exc_info=True)
        return _block("boopis could not evaluate its policy, so this call was blocked.")


def _note_blank_call(rt: Runtime, session_id: str, args: Any, tool_call_id: str) -> None:
    from .blanks.service import service
    from .blanks.tool import digest

    service(rt).note_call(session_id, digest(args), tool_call_id)


def _blanks_turn(rt: Runtime, session_id: str, *, started: bool) -> None:
    if rt.blanks is None:
        return
    if started:
        rt.blanks.turn_started(session_id)
    else:
        rt.blanks.turn_ended(session_id)


def _control_gate(rt: Runtime, decision: Decision) -> Decision:
    if decision.kind in ("block", "approve"):
        return decision
    bot = rt.bot_rules()
    if bot is None or control.read(rt.home) is None:
        return decision
    if decision.kind == "modify":
        return block_decision(control.refusal(bot.name), "control_held", "control")
    return Decision(
        "approve", message=control.message(bot.name), rule_key=control.rule_key(), reason="control_held", rule="control"
    )


def _budget_gate(rt: Runtime, caller: Caller, decision: Decision) -> Decision:
    if decision.kind == "block":
        return decision
    state = caller.state
    month = budget.month_stop(rt, state, state.provider, state.model)
    if month is not None:
        if budget.run.stop(state.run, "month"):
            budget.record_block(rt, state, "month_budget", cap=month[1], scope="month")
        return block_decision(month[0], "month_budget")
    bot = rt.bot_rules()
    verdict = budget.run_gate(state, bot, asked_by=origin.asked_by(state.origin))
    if verdict is None or bot is None or bot.cap_usd is None:
        return decision
    if verdict.kind == "stop":
        if budget.run.first_stop(state.run):
            budget.record_block(rt, state, verdict.reason, cap=bot.cap_usd, scope="run")
        return block_decision(verdict.message, verdict.reason)
    rt.pauses[verdict.rule_key] = state.session_id
    budget.record_block(rt, state, verdict.reason, cap=bot.cap_usd, scope="run")
    message = verdict.message if decision.kind != "approve" else f"{verdict.message} Also: {decision.message}"
    return Decision("approve", message=message, rule_key=verdict.rule_key, reason=verdict.reason, rule="run_cap")


def post_approval_response(**kw: Any) -> None:
    try:
        key = str(kw.get("pattern_key") or "").removeprefix("plugin_rule:")
        if not key.startswith(budget.run.RULE_PREFIX):
            return
        rt = runtime()
        session_id = rt.pauses.pop(key, None)
        if session_id is None:
            return
        budget.run.answered(rt.state(session_id).run, key, str(kw.get("choice") or ""))
    except Exception:  # noqa: BLE001
        _log.error("an answer at a run cap was not recorded; the run stops at its next tool call", exc_info=True)


def _why(reason: str, rule: str) -> dict[str, Any]:
    return {k: v for k, v in (("reason", reason), ("rule", rule)) if v}


def _worker_pre_call(
    rt: Runtime, caller: Caller, call: ToolCall, args: Any, *, blocked: bool, why: tuple[str, str] = ("", "")
) -> None:
    assert caller.link is not None
    if not blocked:
        caller.link.calls.append((call.tool, call.tool_call_id))
        return
    rt.ledger(caller.state).append(
        "tool.called",
        _actor(caller),
        {
            "tool_call_id": call.tool_call_id,
            "tool": call.tool,
            "status": "blocked",
            "duration_ms": 0,
            "args_sha256": _args_digest(args),
            "error_code": "hx.policy.denied",
        }
        | _why(*why)
        | _tags(caller),
    )


def record_worker_call(caller: Caller, tool: str, args: Any, duration_ms: int, failed: bool) -> None:
    try:
        link = caller.link
        assert link is not None
        index = next((i for i, (name, _) in enumerate(link.calls) if name == tool), None)
        if index is None:
            return
        call_id = link.calls.pop(index)[1]
        runtime().ledger(caller.state).append(
            "tool.called",
            _actor(caller),
            {
                "tool_call_id": call_id,
                "tool": tool,
                "status": "error" if failed else "ok",
                "duration_ms": max(duration_ms, 0),
                "args_sha256": _args_digest(args),
            }
            | _tags(caller),
        )
    except Exception:  # noqa: BLE001
        _log.error("worker tool.called not recorded", exc_info=True)


def pre_llm_call(**kw: Any) -> dict[str, Any] | None:
    answer = _before_turn(**kw)
    if answer is not None and answer.get("action") == "block":
        _turn_refused(
            str(kw.get("session_id") or ""),
            str(kw.get("turn_id") or ""),
            str(answer.get("message") or ""),
            interim=answer.get("interim") is True,
        )
        return {k: v for k, v in answer.items() if k != "interim"}
    return answer


def _turn_refused(session_id: str, turn_id: str, message: str, *, interim: bool) -> None:
    try:
        runtime().ctx.emit_to_session(
            session_id, "turn.refused", {"turn_id": turn_id, "message": message, "interim": interim}
        )
    except Exception:  # noqa: BLE001 - an observer never breaks the loop
        _log.warning("turn.refused not delivered", exc_info=True)


def _before_turn(**kw: Any) -> dict[str, Any] | None:
    try:
        rt = runtime()
        session_id = str(kw.get("session_id") or "")
        if rt.is_worker(session_id):
            return _worker_turn(rt, rt.caller(session_id), str(kw.get("model") or ""))
        rt.roster.note_message(session_id, str(kw.get("user_message") or ""))
        provider, model = _runs_on(rt, session_id, str(kw.get("model") or ""), str(kw.get("provider") or ""))
        state = _locked(rt, session_id, model=model, provider=provider)
        state.provider, state.model = provider, model
        state.origin = origin.read(kw)
        state.running = True
        _blanks_turn(rt, session_id, started=True)
        budget.run.begin(state.run, str(kw.get("turn_id") or ""))
        capped = _cost_cap(rt, state, state.provider, state.model) or _turn_budgets(rt, state)
        if capped is not None:
            state.track.armed_at = None
            return capped
        bot = rt.bot_rules()
        busy = _claim(rt, state, bot)
        if busy is not None:
            state.track.armed_at = None
            return _block(busy)
        said = origin.context(state.origin, bot.name if bot is not None else "this session")
        readings = _readings(rt, session_id, str(kw.get("user_message") or ""))
        notes = (said, _busy_note(rt, bot), *_session_notes(state), readings.block if readings else None)
        label = "\n\n".join(x for x in notes if x) or None
        answer = _turn_answer(rt, state, label, kw)
        if readings is not None and (answer is None or answer.get("action") != "block"):
            _settle(rt, state, readings, str(kw.get("turn_id") or ""))
        return answer
    except Exception:  # noqa: BLE001
        _log.error("pre_llm_call failed closed", exc_info=True)
        return _block("boopis could not evaluate the cost cap, so this turn was blocked.")


def _runs_on(rt: Runtime, session_id: str, model: str, provider: str) -> tuple[str, str]:
    from .governance.host import model_in_use

    if model and provider:
        return provider, model
    running = model_in_use(rt.active_parent(), session_id)
    if running is not None:
        return running
    known = rt.state(session_id)
    return (known.provider if model in ("", known.model) else "", model or known.model)


def _turn_answer(rt: Runtime, state: SessionState, label: str | None, kw: Mapping[str, Any]) -> dict[str, Any] | None:
    if turns.begin(rt, state, str(kw.get("turn_id") or "")):
        return _answer(state, label, {"context": turns.CONTEXT})
    if state.mode != "governed":
        return _answer(state, label, None)
    from .governance.frontier import session_refusal

    refused = session_refusal(state.provider, state.model)
    if refused is not None:
        return _block(refused)
    from .store.policy import session_refusal as store_refusal

    engine_plugins = store_refusal(rt, state.cwd, governed=True)
    if engine_plugins is not None:
        return _block(engine_plugins)
    from .governance.lifecycle import turn_directive

    return _answer(state, label, turn_directive(rt, state, str(kw.get("user_message") or "")))


def _readings(rt: Runtime, session_id: str, user_message: str) -> Any:
    try:
        from .feedforward.commit import for_turn

        return for_turn(rt, session_id, user_message)
    except Exception:  # noqa: BLE001 - feedforward fails quiet (docs/specs/feedforward.md section 8)
        _log.error("the committed readings could not be read", exc_info=True)
        return None


def _settle(rt: Runtime, state: SessionState, readings: Any, turn_id: str) -> None:
    try:
        from .feedforward.commit import settle

        settle(rt, state, readings, turn_id)
    except Exception:  # noqa: BLE001 - feedforward fails quiet (docs/specs/feedforward.md section 8)
        _log.error("the readings this turn runs with were not recorded", exc_info=True)


def _claim(rt: Runtime, state: SessionState, bot: BotRules | None) -> str | None:
    work = origin.work_of(state.origin, state.session_id)
    if bot is None or bot.parallel or work is None:
        return None
    from datetime import UTC, datetime

    from .bots import claims

    got = claims.take(rt.home, work[0], state.session_id, work[1])
    if got.held:
        return None
    if got.by is None:
        return f"boopis did not start {work[1]} for {bot.name}: {got.problem}. It starts once that is cleared."
    since = datetime.fromtimestamp(got.by.at, UTC).strftime("%H:%M UTC")
    return (
        f"{bot.name} is already working on {got.by.label or got.by.work} (since {since}). One bot works on one thing "
        f"at a time, so {work[1]} was not started; send it again when that is done, or let {bot.name} work in "
        "parallel in its settings."
    )


def _busy_note(rt: Runtime, bot: BotRules | None) -> str | None:
    if bot is None:
        return None
    import time

    from .bots import claims

    held = claims.read(rt.home)
    if not isinstance(held, claims.Claim) or claims.stale(held, time.time()):
        return None
    return (
        f"[boopis] {bot.name} is also working on {held.label or held.work} in another session right now. Do not start "
        "that work here a second time; say so if this message asks for it."
    )


def _release(rt: Runtime, session_id: str) -> None:
    if rt.bot_rules() is None:
        return
    from .bots import claims

    claims.release(rt.home, session_id=session_id)


def kanban_task_completed(**kw: Any) -> None:
    _card_ended(kw)


def kanban_task_blocked(**kw: Any) -> None:
    _card_ended(kw)


def _card_ended(kw: Mapping[str, Any]) -> None:
    try:
        from .bots import claims
        from .bots.homes import PROFILE_ID_RE

        profile, task = str(kw.get("profile_name") or ""), str(kw.get("task_id") or "")
        if not task or not PROFILE_ID_RE.match(profile) or profile == "default":
            return
        claims.release(runtime().root / "profiles" / profile, work=f"kanban:{task}")
    except Exception:  # noqa: BLE001 - an observer; a claim left behind goes stale with its process
        _log.error("a card's claim was not released", exc_info=True)


def _session_notes(state: SessionState) -> list[str]:
    notes: list[str] = []
    with state.lock:
        if state.continue_block:
            notes.append(state.continue_block)
        if state.rewound is not None:
            from .ship.rewind import notice_text

            notes.append(notice_text(state.rewound))
    return notes


def _answer(state: SessionState, label: str | None, answer: dict[str, Any] | None) -> dict[str, Any] | None:
    if answer is None or answer.get("action") != "block":
        with state.lock:
            state.continue_block = None
            state.rewound = None
    return _with_label(label, answer)


def _with_label(label: str | None, answer: dict[str, Any] | None) -> dict[str, Any] | None:
    if label is None or (answer is not None and answer.get("action") == "block"):
        return answer
    if answer is None:
        return {"context": label}
    return {**answer, "context": f"{label}\n\n{answer['context']}" if answer.get("context") else label}


def _worker_turn(rt: Runtime, caller: Caller, model: str) -> dict[str, Any] | None:
    link = caller.link
    assert link is not None
    if model and model != link.model:
        return _block(
            f"boopis chose {link.provider}/{link.model} for tier {link.tier}, but this worker runs on {model}. "
            "The attempt was stopped: a tier is the plugin's choice."
        )
    return _cost_cap(rt, caller.state, link.provider, link.model)


def _turn_budgets(rt: Runtime, state: SessionState) -> dict[str, Any] | None:
    refused = budget.bot_turn_refusal(rt.bot_rules())
    if refused is not None:
        return _block(refused)
    month = budget.month_stop(rt, state, state.provider, state.model)
    if month is None:
        return None
    budget.run.stop(state.run, "month")
    budget.record_block(rt, state, "month_budget", cap=month[1], scope="month")
    return _block(month[0])


def _cost_cap(rt: Runtime, state: SessionState, provider: str, model: str) -> dict[str, Any] | None:
    stop = budget.cap_block(state, provider, model)
    if stop is None:
        return None
    budget.record_block(rt, state, stop[1])
    return _block(stop[0])


def tool_called_payload(
    call_id: str, tool: str, status: str, duration_ms: int, args: Any, *, error_code: str = "", task_id: str = ""
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "tool_call_id": call_id,
        "tool": tool,
        "status": status if status in _STATUSES else "error",
        "duration_ms": max(int(duration_ms or 0), 0),
        "args_sha256": _args_digest(args),
    }
    if error_code:
        payload["error_code"] = error_code
    if task_id:
        payload["task_id"] = task_id
    return payload


def post_tool_call(tool_name: str = "", args: Any = None, **kw: Any) -> None:
    try:
        rt = runtime()
        caller = _caller(rt, kw)
        state = caller.state
        call_id = str(kw.get("tool_call_id") or "")
        code = state.blocked_calls.pop(call_id, None) or (str(kw["error_type"]) if kw.get("error_type") else "")
        payload = tool_called_payload(
            call_id,
            tool_name,
            str(kw.get("status")),
            int(kw.get("duration_ms") or 0),
            args,
            error_code=code,
            task_id="" if caller.worker else str(kw.get("task_id") or ""),
        )
        why = state.blocked_rules.pop(call_id, ("", "")) if code == "hx.policy.denied" else ("", "")
        if code == "hx.policy.denied":
            payload |= _why(*why)
        payload |= _tags(caller)
        rt.ledger(state).append("tool.called", _actor(caller), payload)
        if str(kw.get("status")) == "blocked" and caller.link is None:
            _refused(rt, state, tool_name, args, call_id, why[0] or code, str(kw.get("error_message") or ""))
        if tool_name == "exec" and kw.get("status") not in _STATUSES:
            _abandon_cell(str(kw.get("session_id") or ""))
    except Exception:  # noqa: BLE001
        _log.error("tool.called not recorded", exc_info=True)


_TARGET_KEYS = ("command", "path", "file_path", "url", "query", "pattern")
_TARGET_MAX = 200


def refused_target(args: Any) -> str:
    if not isinstance(args, Mapping):
        return ""
    for key in _TARGET_KEYS:
        value = args.get(key)
        if isinstance(value, str) and value.strip():
            line = value.strip().splitlines()[0]
            return line if len(line) <= _TARGET_MAX else line[: _TARGET_MAX - 1] + "…"
    return ""


def _refused(rt: Runtime, state: SessionState, tool: str, args: Any, call_id: str, reason: str, message: str) -> None:
    payload = {
        "tool_call_id": call_id,
        "name": tool,
        "target": refused_target(args),
        "reason": reason,
        "message": message[:300],
    }
    try:
        rt.ctx.emit_to_session(state.session_id, "tool.refused", payload)
    except Exception:  # noqa: BLE001 - an observer never breaks the loop
        _log.warning("tool.refused not delivered", exc_info=True)


def _abandon_cell(session_id: str) -> None:
    from .exec import abandon

    abandon(session_id)


def _record_usage(kw: Mapping[str, Any], *, auxiliary: bool) -> None:
    if auxiliary and _reader_task(str(kw.get("aux_task") or "")):
        return
    rt = runtime()
    caller = rt.caller(str(kw.get("session_id") or ""))
    state = caller.state
    provider, model = str(kw.get("provider") or ""), str(kw.get("model") or "")
    if not auxiliary:
        link = caller.link
        turns.note_call(
            state, provider=provider, model=model, worker=turns.ref(link.provider, link.model) if link else ""
        )
    if not auxiliary and not caller.worker:
        state.provider, state.model = provider or state.provider, model or state.model
    subscription = provider in state.settings.subscription_providers
    payload = usage_event_payload(
        kw.get("usage"),
        model=model,
        provider=provider,
        api_duration_s=kw.get("api_duration"),
        request_id=kw.get("api_request_id"),
        subscription=subscription,
    )
    if payload is None:
        return
    payload |= _tags(caller)
    if kw.get("turn_id"):
        payload["turn_id"] = str(kw["turn_id"])
    payload["role"] = "auxiliary" if auxiliary else ("worker" if caller.worker else "orchestrator")
    if auxiliary and kw.get("aux_task"):
        payload["aux_task"] = str(kw["aux_task"])
        if payload["aux_task"] == _reviewer_task():
            payload["purpose"] = "reviewer"
        elif payload["aux_task"] == "boopis_interview":
            payload["purpose"] = "interview"
    actor = "plugin" if auxiliary else _actor(caller)
    rt.ledger(state).append("usage.recorded", actor, payload)
    assert state.book is not None
    costs = project_costs([payload], state.book, state.settings.subscription_providers)
    with state.lock:
        if costs.billed_usd is None:
            state.unpriced.update(costs.billed_unpriced)
        else:
            state.spend_usd += costs.billed_usd
    budget.note_usage(rt, state, payload)


def _reader_task(task: str) -> bool:
    from .feedforward.data import load as feedforward_tables

    return task.startswith(str(feedforward_tables()["task_prefix"]) + "_")


def _reviewer_task() -> str:
    from .rules.data import load

    return str(load().reviewer.get("task", ""))


def post_api_request(**kw: Any) -> None:
    try:
        _record_usage(kw, auxiliary=False)
    except Exception:  # noqa: BLE001
        _log.error("usage.recorded not recorded", exc_info=True)


def post_auxiliary_call(**kw: Any) -> None:
    try:
        _record_usage(kw, auxiliary=True)
    except Exception:  # noqa: BLE001
        _log.error("auxiliary usage not recorded", exc_info=True)


def on_session_start(**kw: Any) -> None:
    try:
        rt = runtime()
        session_id = str(kw.get("session_id") or "")
        if session_id not in rt.links:
            state = _locked(rt, session_id, model=str(kw.get("model") or ""))
            from .blanks.service import service

            service(rt).settle(state)
    except Exception:  # noqa: BLE001
        _log.error("session open not recorded", exc_info=True)


def on_session_end(**kw: Any) -> None:
    try:
        rt = runtime()
        session_id = str(kw.get("session_id") or "")
        if rt.is_worker(session_id):
            return
        reason = "interrupted" if kw.get("interrupted") else "failed" if kw.get("failed") else "completed"
        state = rt.state(session_id)
        state.running = False
        _blanks_turn(rt, session_id, started=False)
        turns.end(rt, state, reason)
        from .rpc.careful import apply_held

        apply_held(rt, state)
        _release(rt, session_id)
    except Exception:  # noqa: BLE001
        _log.error("the end of a turn was not recorded", exc_info=True)


def on_session_finalize(**kw: Any) -> None:
    try:
        rt = runtime()
        _stop_kernel(str(kw.get("session_id") or ""))
        _release(rt, str(kw.get("session_id") or ""))
        _blanks_turn(rt, str(kw.get("session_id") or ""), started=False)
        if str(kw.get("session_id") or "") in rt.links:
            return
        if rt.forms is not None:
            rt.forms.close_session(str(kw.get("session_id") or ""))
        state = rt.forget(str(kw.get("session_id") or ""))
        if state is None or state.policy is None:
            return
        rt.ledger(state).append(
            "session.closed", "plugin", {"session_id": state.session_id, "reason": str(kw.get("reason") or "finalized")}
        )
    except Exception:  # noqa: BLE001
        _log.error("session.closed not recorded", exc_info=True)


def _stop_kernel(session_id: str) -> None:
    try:
        from .exec import stop_session

        stop_session(session_id, "the session ended")
    except Exception:  # noqa: BLE001
        _log.error("exec kernel not stopped", exc_info=True)


def recover_on_start() -> None:
    try:
        runtime().recover_journals()
    except Exception:  # noqa: BLE001
        _log.error("journal recovery failed", exc_info=True)


def subagent_start(**kw: Any) -> None:
    try:
        from .governance.lifecycle import on_start

        on_start(runtime(), **kw)
    except Exception:  # noqa: BLE001
        _log.error("subagent_start not handled", exc_info=True)


def subagent_stop(**kw: Any) -> None:
    try:
        from .governance.lifecycle import on_stop

        on_stop(runtime(), **kw)
    except Exception:  # noqa: BLE001
        _log.error("subagent_stop not handled", exc_info=True)


def system_prompt_section(info: Mapping[str, Any]) -> str:
    from .prompt import section_text, worker_text

    rt = runtime()
    session_id = str(info.get("session_id") or "")
    if rt.is_worker(session_id):
        return worker_text()
    state = rt.lock(
        session_id,
        cwd=str(info.get("cwd") or ""),
        model=str(info.get("model") or ""),
        provider=str(info.get("provider") or ""),
        profile=str(info.get("profile_name") or ""),
    )
    return section_text(state.mode)
