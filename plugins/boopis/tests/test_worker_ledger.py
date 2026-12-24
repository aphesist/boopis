from __future__ import annotations

import json
from typing import Any

import pytest
from boopis.forms.rpc import form_cancel, form_submit
from boopis.governance import consent
from boopis.rpc import worker_stop
from boopis.tools import exec_handler
from test_worker_asks import HX_BIN, SID, World, world

__all__ = ["world"]
pytestmark = pytest.mark.skipif(not HX_BIN, reason="set HX_BIN to a built hx (cargo build -p hx)")


@pytest.fixture(autouse=True)
def _no_kernel(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("boopis.exec.run_exec", lambda *_: {"status": "ok"})


def approvals(world: World) -> list[tuple[Any, ...]]:
    return [
        (e["actor"], p["decision"], p["decided_by"], p.get("scope"), p.get("reason"), p.get("given_before"))
        for e in world.rt.ledger(world.state).read()
        if e["type"] == "approval.decided" and (p := e["payload"])
    ]


def run(world: World, code: str) -> Any:
    return world.call(exec_handler, "exec", {"code": code})


def answer(world: World, call: Any, choice: str) -> None:
    form_submit({"form_id": world.question()["form_id"], "values": {"choice": choice}})
    assert call.done()["status"] == "ok"


def test_what_the_person_allowed_and_for_how_long_is_told_apart(world: World) -> None:
    world.dispatch()
    answer(world, run(world, "1"), "once")
    answer(world, run(world, "2"), "session")
    assert run(world, "3").done()["status"] == "ok"
    assert approvals(world) == [
        ("user", "approve", "user", "once", None, None),
        ("user", "approve", "user", "session", None, None),
        ("plugin", "approve", "user", "session", None, True),
    ]
    asked = world.payloads("approval.requested")
    decided = world.payloads("approval.decided")
    assert [a["kind"] for a in asked] == ["exec", "exec"]
    assert decided[2]["approval_id"] == asked[1]["approval_id"]
    assert world.rt.ledger(world.state).verify()[0] is True


def test_a_denial_is_the_persons_and_no_gates(world: World) -> None:
    world.dispatch()
    ship = world.ship()
    form_cancel({"form_id": world.question()["form_id"], "note": "keep my words out"})
    ship.done()
    world.stop()
    assert approvals(world) == [("user", "deny", "user", None, "ask_declined", None)]
    assert world.payloads("gate.decided") == []
    assert world.payloads("task.submitted") == []
    assert world.payloads("task.closed")[-1]["reason"] == "ask_declined"
    assert "keep my words out" not in json.dumps(world.rt.ledger(world.state).read())
    assert world.rt.ledger(world.state).verify()[0] is True


def test_a_lapse_is_nobodys_answer(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(consent, "ASK_S", 0.2)
    world.dispatch()
    world.ship().done()
    world.stop()
    assert approvals(world) == [("plugin", "timeout", "plugin", None, "ask_unanswered", None)]
    events = world.rt.ledger(world.state).read()
    resolved = [e for e in events if e["payload"].get("tool") == "form.resolved"]
    assert [(e["actor"], e["payload"]["form_status"]) for e in resolved] == [("plugin", "expired")]
    assert world.payloads("gate.decided") == []


def test_a_question_a_stop_closed_is_not_the_persons_no(world: World) -> None:
    world.dispatch()
    ship = world.ship()
    world.question()
    worker_stop({"session_id": SID, "child_session_id": "child-1"})
    ship.done()
    assert approvals(world) == [("plugin", "deny", "plugin", None, "ask_withdrawn", None)]


def test_an_answer_that_cannot_be_recorded_allows_nothing(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    world.dispatch()
    ledger = world.rt.ledger(world.state)
    kept = ledger.append

    def append(type_: str, *rest: Any, **more: Any) -> Any:
        if type_ == "approval.decided":
            raise RuntimeError("full")
        return kept(type_, *rest, **more)

    monkeypatch.setattr(ledger, "append", append)
    before = world.text
    ship = world.ship()
    form_submit({"form_id": world.question()["form_id"], "values": {"choice": "session"}})
    assert ship.done()["code"] == "ask_failed"
    assert world.text == before
    assert not world.state.allowed_asks


def test_a_task_a_denial_closed_still_reads_as_ended_after_a_restart(world: World) -> None:
    from boopis.governance.engine import state_view

    world.dispatch()
    ship = world.ship()
    form_cancel({"form_id": world.question()["form_id"]})
    ship.done()
    world.stop()
    world.rt.cascades.forget(SID)
    assert state_view(world.rt, world.state)["status"] == "failed"
