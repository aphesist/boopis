"""``leave_blank``: a session's question with a guess, which waits inline, lapses to the guess, and takes a late answer
as one labelled correction (docs/specs/blanks-inline.md, ADR-0065)."""

from __future__ import annotations

import json
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from boopis import hooks, rpc
from boopis.blanks import text
from boopis.blanks.service import BlankService, Timing, load_timing, service
from boopis.blanks.tool import leave_blank_handler
from boopis.bots import rules, store
from boopis.errors import InvalidParamsError, PolicyError
from boopis.hermes_api import bind
from boopis.policy import SessionPolicy, ToolCall, check
from boopis.session import Runtime
from support import FakeCtx

SID = "s1"
QUESTION = "Which environment should this deploy to?"
GOLDEN = (
    "[Correction to your guess]\n"
    'Earlier you asked: "Which environment should this deploy to?"\n'
    "You went on with: staging\n"
    "The owner's answer: production\n"
    "This corrects an assumption; it is not a new task. Change only what depended on it, say in one line what you "
    "changed, and stop."
)
NOTE = (
    "The owner has not answered yet. Go on with your guess (staging) and mention it once in your reply as an "
    "assumption. Do not ask this question again in your reply: it stays open for them as a card. If they answer "
    "later, you will get a message that starts with [Correction to your guess]."
)


def no_injection(_text: str) -> bool:
    raise AssertionError("a blank never calls inject_message")


@pytest.fixture
def session(home: Path, project: Path) -> tuple[Runtime, FakeCtx]:
    ctx = FakeCtx({"mode": "ungoverned"}, cwd=str(project))
    ctx.inject_message = no_injection  # type: ignore[attr-defined]
    bind(ctx)
    rt = Runtime(ctx, home=home, redactor=lambda value: value)  # no hx here: nothing to redact in these questions
    hooks.install(rt)
    hooks.system_prompt_section({"session_id": SID, "model": "m", "provider": "p", "cwd": str(project)})
    service(rt).timing = Timing(wait_s=0.4, answerable_s=86400)
    return rt, ctx


def ask(questions: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    args = {
        "questions": questions or [{"question": QUESTION, "options": ["staging", "production"], "guess": "staging"}]
    }
    assert hooks.pre_tool_call(tool_name="leave_blank", args=args, session_id=SID, tool_call_id="call-1") is None
    return json.loads(leave_blank_handler(args, session_id=SID))  # type: ignore[no-any-return]


def ask_in_background(questions: list[dict[str, Any]] | None = None) -> tuple[threading.Thread, list[dict[str, Any]]]:
    out: list[dict[str, Any]] = []
    thread = threading.Thread(target=lambda: out.append(ask(questions)))
    thread.start()
    return thread, out


def opened(ctx: FakeCtx, count: int = 1) -> list[dict[str, Any]]:
    for _ in range(200):
        found = [p for (_, e, p) in ctx.emitted if e == "blank.opened"]
        if len(found) >= count:
            return found
        time.sleep(0.01)
    raise AssertionError("no blank.opened was emitted")


def fill(blank_id: str, answer: str) -> dict[str, Any]:
    return rpc.handlers()["blank.fill"]({"session_id": SID, "blank_id": blank_id, "answer": answer})  # type: ignore[no-any-return]


def ledger(rt: Runtime, type_: str) -> list[dict[str, Any]]:
    return [e["payload"] for e in rt.ledger(rt.state(SID)).read() if e["type"] == type_]


def test_the_wait_is_read_from_data_and_only_takes_the_offered_values(tmp_path: Path) -> None:
    assert load_timing() == Timing(wait_s=60, answerable_s=86400)
    for wrong in (0, 45, True, "60"):
        path = tmp_path / "blanks.json"
        path.write_text(json.dumps({"wait_s": wrong, "wait_choices": [30, 60, 120], "answerable_s": 86400}))
        with pytest.raises(ValueError, match="must be one of"):
            load_timing(path)


def test_an_answer_in_time_wakes_the_call_and_is_its_result(session: tuple[Runtime, FakeCtx]) -> None:
    rt, ctx = session
    service(rt).timing = Timing(wait_s=30, answerable_s=86400)
    thread, out = ask_in_background()
    (event,) = opened(ctx)
    assert event["guess"] == "staging" and event["wait_s"] == 30 and event["deadline"].endswith("Z")
    assert fill(event["blank_id"], "production") == {"delivered": "result"}
    thread.join(5)
    assert out == [{"blanks": [{"id": event["blank_id"], "status": "answered", "answer": "production"}]}]
    (record,) = ledger(rt, "blank.opened")
    assert record["tool_call_id"] == "call-1" and record["via"] == "tool"
    (filled,) = ledger(rt, "blank.filled")
    assert filled["in_time"] is True and filled["delivered"] == "result" and filled["matches_guess"] is False
    assert not ledger(rt, "blank.lapsed")


def test_an_answer_equal_to_the_guess_says_so(session: tuple[Runtime, FakeCtx]) -> None:
    rt, ctx = session
    service(rt).timing = Timing(wait_s=30, answerable_s=86400)
    thread, out = ask_in_background()
    (event,) = opened(ctx)
    assert fill(event["blank_id"], " Staging ") == {"delivered": "result", "matches_guess": True}
    thread.join(5)
    assert out[0]["blanks"][0]["matches_guess"] is True


def test_no_answer_in_time_goes_on_with_the_guess_and_the_exact_note(session: tuple[Runtime, FakeCtx]) -> None:
    rt, ctx = session
    out = ask()
    (entry,) = out["blanks"]
    assert entry == {"id": entry["id"], "status": "no_answer_yet", "proceed_with": "staging", "note": NOTE}
    assert ledger(rt, "blank.lapsed") == [{"blank_id": entry["id"], "reason": "timeout"}]
    assert (SID, "blank.lapsed", {"blank_id": entry["id"], "reason": "timeout", "guess": "staging"}) in ctx.emitted


def test_a_late_answer_equal_to_the_guess_sends_nothing(session: tuple[Runtime, FakeCtx]) -> None:
    rt, _ = session
    blank_id = ask()["blanks"][0]["id"]
    assert fill(blank_id, "staging") == {"delivered": "none", "matches_guess": True}
    (filled,) = ledger(rt, "blank.filled")
    assert filled["in_time"] is False and filled["delivered"] == "none" and filled["matches_guess"] is True
    assert [b["blank_id"] for b in service(rt).listing(SID)] == []


def test_a_late_different_answer_is_exactly_one_correction(session: tuple[Runtime, FakeCtx]) -> None:
    rt, _ = session
    blank_id = ask()["blanks"][0]["id"]
    assert fill(blank_id, "production") == {"delivered": "message", "message": GOLDEN}
    with pytest.raises(InvalidParamsError):
        fill(blank_id, "production")  # answered once
    assert ledger(rt, "blank.filled")[0]["delivered"] == "message"


def test_late_answers_while_the_turn_runs_are_merged_into_one_message(session: tuple[Runtime, FakeCtx]) -> None:
    rt, _ = session
    first = ask()["blanks"][0]["id"]
    second = ask([{"question": "Keep the alias?", "guess": "yes"}])["blanks"][0]["id"]
    rt.state(SID).running = True
    assert fill(first, "production") == {"delivered": "message", "message": GOLDEN, "held": True}
    merged = fill(second, "no, drop it")
    assert merged["held"] is True
    assert merged["message"] == (
        "[Correction to your guess]\n"
        'Earlier you asked: "Which environment should this deploy to?"\n'
        "You went on with: staging\nThe owner's answer: production\n"
        'Earlier you asked: "Keep the alias?"\n'
        "You went on with: yes\nThe owner's answer: no, drop it\n" + text.CORRECTION_FOOTER
    )
    hooks.pre_llm_call(session_id=SID, model="m", user_message=merged["message"])  # the merged message is sent
    assert service(rt)._held == {}  # pyright: ignore[reportPrivateUsage]


def test_superseded_and_expired_answers_send_nothing(session: tuple[Runtime, FakeCtx]) -> None:
    rt, _ = session
    first = ask()["blanks"][0]["id"]
    ask()  # the same question again, later
    assert fill(first, "production") == {"delivered": "none", "reason": "superseded"}
    svc = service(rt)
    old = ask([{"question": "Rename it?", "guess": "no"}])["blanks"][0]["id"]
    svc._now = lambda: datetime.now(UTC) + timedelta(days=2)  # pyright: ignore[reportPrivateUsage]
    assert svc.listing(SID) == []  # an expired question is no longer offered
    assert fill(old, "yes") == {"delivered": "none", "reason": "expired"}


def test_stop_wakes_a_waiting_call_with_its_guess(session: tuple[Runtime, FakeCtx]) -> None:
    rt, ctx = session
    service(rt).timing = Timing(wait_s=30, answerable_s=86400)
    started = time.monotonic()
    thread, out = ask_in_background()
    (event,) = opened(ctx)
    hooks.on_session_end(session_id=SID, interrupted=True)
    thread.join(5)
    assert time.monotonic() - started < 10
    assert out[0]["blanks"][0]["status"] == "no_answer_yet"
    assert ledger(rt, "blank.lapsed") == [{"blank_id": event["blank_id"], "reason": "interrupted"}]
    assert fill(event["blank_id"], "production")["message"] == GOLDEN  # the card still takes an answer


def test_a_reloaded_window_lists_open_blanks_with_their_deadline(session: tuple[Runtime, FakeCtx]) -> None:
    rt, ctx = session
    service(rt).timing = Timing(wait_s=30, answerable_s=86400)
    lapsed = ask_lapsed(rt)
    thread, _ = ask_in_background([{"question": "Keep the alias?", "guess": "yes", "depends": "the rename"}])
    waiting = opened(ctx, 2)[-1]
    listed = rpc.handlers()["blank.list"]({"session_id": SID})["blanks"]
    assert [(b["blank_id"], b["state"]) for b in listed] == [(lapsed, "lapsed"), (waiting["blank_id"], "waiting")]
    assert listed[1]["deadline"] == waiting["deadline"] and listed[1]["depends"] == "the rename"
    assert "deadline" not in listed[0]
    fill(waiting["blank_id"], "yes")
    thread.join(5)


def ask_lapsed(rt: Runtime) -> str:
    svc = service(rt)
    was, svc.timing = svc.timing, Timing(wait_s=0.05, answerable_s=86400)
    try:
        return str(ask()["blanks"][0]["id"])
    finally:
        svc.timing = was


def test_a_blank_left_by_an_earlier_process_lapses_at_the_next_start(session: tuple[Runtime, FakeCtx]) -> None:
    rt, ctx = session
    payload = {"blank_id": "b_old", "question": QUESTION, "options": [], "blocks": [], "guess": "staging"}
    rt.ledger(rt.state(SID)).append("blank.opened", "agent", payload)
    rt.blanks = BlankService(rt)  # a new engine process
    hooks.on_session_start(session_id=SID, model="m")
    assert ledger(rt, "blank.lapsed") == [{"blank_id": "b_old", "reason": "restart"}]
    hooks.on_session_start(session_id=SID, model="m")
    assert len(ledger(rt, "blank.lapsed")) == 1  # once
    assert fill("b_old", "production")["message"] == GOLDEN
    assert ctx.emitted


def test_a_malformed_call_is_refused_before_anything_is_asked(session: tuple[Runtime, FakeCtx]) -> None:
    rt, _ = session
    for bad in ({"questions": []}, {"questions": [{"question": "x"}]}, {"questions": [{"question": "", "guess": "a"}]}):
        out = json.loads(leave_blank_handler(bad, session_id=SID))
        assert out["code"] == "hx.invalid_params"
    assert not ledger(rt, "blank.opened")


def test_only_a_sessions_orchestrator_may_ask(tmp_path: Path) -> None:
    from boopis.bots.rules import BotRules

    call = ToolCall("leave_blank", {"questions": []}, SID)
    assert check(call, SessionPolicy(mode="governed", cwd=str(tmp_path))).kind == "allow"
    assert check(call, SessionPolicy(mode="ungoverned", cwd=str(tmp_path))).kind == "allow"
    worker = check(call, SessionPolicy(mode="governed", cwd=str(tmp_path), role="worker"))
    assert worker.kind == "block" and worker.reason == "worker_no_blanks"
    bot = check(call, SessionPolicy(mode="ungoverned", cwd=str(tmp_path), bot=BotRules("kai")))
    assert (bot.kind, bot.message) == ("block", "Bots ask through approvals, not questions.")
    cell = check(ToolCall("leave_blank", {}, SID, source="kernel"), SessionPolicy(mode="ungoverned"))
    assert cell.kind == "block"


def test_a_bots_session_cannot_ask_or_answer_whatever_its_toolsets_say(tmp_path: Path, project: Path) -> None:
    root = tmp_path / "engine"
    home = root / "profiles" / "kai"
    home.mkdir(parents=True)
    store.update(home, approvals={})
    rules.forget_cache()
    ctx = FakeCtx({"mode": "ungoverned"}, cwd=str(project))
    ctx.inject_message = no_injection  # type: ignore[attr-defined]
    bind(ctx)
    rt = Runtime(ctx, home=home, root=root)
    hooks.install(rt)
    hooks.system_prompt_section({"session_id": SID, "model": "m", "provider": "p", "cwd": str(project)})
    args = {"questions": [{"question": QUESTION, "guess": "staging"}]}
    hook = hooks.pre_tool_call(tool_name="leave_blank", args=args, session_id=SID, tool_call_id="c")
    assert hook == {"action": "block", "message": "Bots ask through approvals, not questions."}
    out = json.loads(leave_blank_handler(args, session_id=SID))
    assert out == {"error": "Bots ask through approvals, not questions.", "code": "hx.policy.denied"}
    assert not ledger(rt, "blank.opened")
    with pytest.raises(PolicyError):
        fill("b_any", "yes")
