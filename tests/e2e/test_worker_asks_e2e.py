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
FIXED = "def add(a, b):\n    return a + b\n"
TOLD = "the orchestrator read the outcome"


@pytest.fixture(autouse=True, scope="module")
def _script() -> None:
    SCRIPTS_1["claude-opus-5-5"] = {
        MARK: [GOOD, "reply add now adds"],
        **SCRIPTS_1["claude-opus-5-5"],
    }


def supervised(gw: GatewayClient, project: Path) -> str:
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
    brief = BRIEF.format(marker="\n" + MARK)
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
