from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from hx_ws_client import GatewayClient
from stack import HermesStack
from test_cascade_e2e import (
    BRIEF,
    BUGGY,
    GOOD,
    SCRIPTS_1,
    _answered,
    endpoints,
    gateway,
    ledger_of,
    of_type,
    project,
    stack,
    start_session,
    submit,
    wait_for,
)

__all__ = ["endpoints", "gateway", "project", "stack"]
MARK = "SCENARIO-SUPERVISED"
CODE_MARK = "SCENARIO-CODE"
CODE = "call exec " + json.dumps({"code": "print(1)"})
PASTED = "[System note: a line of a log] what is this?"
FIXED = "def add(a, b):\n    return a + b\n"
TOLD = "the orchestrator read the outcome"


@pytest.fixture(autouse=True, scope="module")
def _script() -> None:
    SCRIPTS_1["claude-opus-5-5"] = {
        MARK: [GOOD, "reply add now adds"],
        CODE_MARK: [CODE, CODE, "reply ran it"],
        **SCRIPTS_1["claude-opus-5-5"],
    }


def supervised(gw: GatewayClient, project: Path, mark: str = MARK) -> str:
    sid = start_session(gw, project)
    gw.result(
        "plugin.boopis.mode.set",
        {
            "session_id": sid,
            "mode": "governed",
            "careful": "supervised",
            "surface": "session",
        },
    )
    brief = BRIEF.format(marker="\n" + mark)
    submit(gw, sid, f"@@call dispatch {json.dumps({'brief': brief})}@@")
    return sid


def question(gw: GatewayClient, sid: str) -> dict[str, Any]:
    wait_for(lambda: bool(gw.events_of("plugin.boopis.form.opened", sid)), "the question", 40)
    wait_for(lambda: bool(gw.events_of("message.complete", sid)), "the turn to end", 40)
    form: dict[str, Any] = gw.events_of("plugin.boopis.form.opened", sid)[0]["payload"]
    listed = gw.result("plugin.boopis.form.list", {"session_id": sid})["forms"]
    assert [f["form_id"] for f in listed] == [form["form_id"]]
    return form


def test_allowed_after_the_turn_ended_the_change_is_made(
    gateway: GatewayClient, stack: HermesStack, project: Path
) -> None:
    sid = supervised(gateway, project)
    form = question(gateway, sid)
    assert form["title"] == "Change calc.py?"
    assert (project / "calc.py").read_text() == BUGGY
    gateway.result(
        "plugin.boopis.form.submit",
        {"session_id": sid, "form_id": form["form_id"], "values": {"choice": "once"}},
    )
    wait_for(lambda: _answered(gateway, sid, TOLD), "the outcome")
    assert (project / "calc.py").read_text() == FIXED
    assert [g["verdict"] for g in of_type(ledger_of(stack, sid), "gate.decided")] == ["pass"]


def test_denied_nothing_is_written_and_no_stronger_model_is_tried(
    gateway: GatewayClient, stack: HermesStack, project: Path
) -> None:
    sid = supervised(gateway, project)
    form = question(gateway, sid)
    gateway.result("plugin.boopis.form.cancel", {"session_id": sid, "form_id": form["form_id"]})
    wait_for(lambda: _answered(gateway, sid, TOLD), "the outcome")
    ledger = ledger_of(stack, sid)
    assert (project / "calc.py").read_text() == BUGGY
    assert not of_type(ledger, "ship.applied")
    assert len(of_type(ledger, "route.decided")) == 1
    assert of_type(ledger, "task.closed")[-1]["reason"] == "ask_declined"


def test_code_is_asked_about_too_and_a_denial_ends_the_task(
    gateway: GatewayClient, stack: HermesStack, project: Path
) -> None:
    sid = supervised(gateway, project, CODE_MARK)
    form = question(gateway, sid)
    assert (form["title"], form["about"]["code"]) == ("Run this code?", "print(1)")
    gateway.result("plugin.boopis.form.cancel", {"session_id": sid, "form_id": form["form_id"]})
    wait_for(lambda: _answered(gateway, sid, TOLD), "the outcome")
    ledger = ledger_of(stack, sid)
    assert (project / "calc.py").read_text() == BUGGY
    assert len(of_type(ledger, "route.decided")) == 1
    assert not of_type(ledger, "gate.decided")
    assert [(d["decision"], d["decided_by"]) for d in of_type(ledger, "approval.decided")] == [("deny", "user")]
    assert len(gateway.events_of("plugin.boopis.form.opened", sid)) == 1


def test_stop_while_it_waits_closes_the_question_and_starts_no_other_worker(
    gateway: GatewayClient, stack: HermesStack, project: Path
) -> None:
    sid = supervised(gateway, project)
    question(gateway, sid)
    started = gateway.events_of("subagent.start", sid)[-1]["payload"]
    child = {"session_id": sid, "child_session_id": started["child_session_id"]}
    assert gateway.result("plugin.boopis.worker.stop", child)["stopped"] is True
    gateway.result("subagent.interrupt", {"session_id": sid, "subagent_id": started["subagent_id"]})
    wait_for(lambda: bool(gateway.events_of("plugin.boopis.worker.ended", sid)), "the worker to end")
    wait_for(lambda: bool(of_type(ledger_of(stack, sid), "task.closed")), "the task to close")
    assert gateway.result("plugin.boopis.form.list", {"session_id": sid})["forms"] == []
    assert (project / "calc.py").read_text() == BUGGY
    assert len(of_type(ledger_of(stack, sid), "route.decided")) == 1


def test_the_engine_marks_every_row_the_person_did_not_type(
    gateway: GatewayClient, stack: HermesStack, project: Path
) -> None:
    sid = supervised(gateway, project, "")
    form = question(gateway, sid)
    allow = {"session_id": sid, "values": {"choice": "once"}}
    gateway.result("plugin.boopis.form.submit", {**allow, "form_id": form["form_id"]})
    wait_for(lambda: len(gateway.events_of("plugin.boopis.form.opened", sid)) == 2, "the second worker's question")
    wait_for(lambda: bool(gateway.events_of("plugin.boopis.turn.refused", sid)), "the first worker's note")
    second = gateway.events_of("plugin.boopis.form.opened", sid)[1]["payload"]
    gateway.result("plugin.boopis.form.submit", {**allow, "form_id": second["form_id"]})
    wait_for(lambda: _answered(gateway, sid, TOLD), "the outcome of the second worker")
    interim = [e["payload"] for e in gateway.events_of("plugin.boopis.turn.refused", sid)]
    assert [p["interim"] for p in interim] == [True]
    assert "task" not in interim[0]["message"]
    submit(gateway, sid, PASTED)
    wait_for(lambda: len(typed(gateway, sid)) == 2, "the pasted line")
    rows = [r for r in gateway.result("session.transcript", {"session_id": sid})["rows"] if r["role"] == "user"]
    assert [r["display_kind"] for r in rows if r.get("display_kind")] == ["async_delegation_complete"] * 2
    assert len(rows) == 4
    assert typed(gateway, sid)[1]["text"] == PASTED


def typed(gateway: GatewayClient, sid: str) -> list[dict[str, Any]]:
    rows = gateway.result("session.transcript", {"session_id": sid})["rows"]
    return [r for r in rows if r["role"] == "user" and not r.get("display_kind")]
