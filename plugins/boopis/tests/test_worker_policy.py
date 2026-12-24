from __future__ import annotations

import json
from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import pytest
from boopis.forms.rpc import form_cancel
from boopis.tools import exec_handler
from test_worker_asks import World, world

__all__ = ["world"]


@pytest.fixture
def ran(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[Any]]:
    calls: list[Any] = []
    monkeypatch.setattr("boopis.exec.run_exec", lambda *a: calls.append(a[2]) or {"status": "ok"})
    yield calls


def rules(world: World, **changes: Any) -> None:
    assert world.state.policy is not None
    world.state.policy = replace(world.state.policy, **changes)


@pytest.mark.parametrize("step", ["supervised", "auto_edits", "auto"])
def test_a_persons_rule_on_what_the_code_holds_is_asked_at_every_step(world: World, ran: list[Any], step: str) -> None:
    world.state.careful = step
    rules(world, ask=("exec(code:*rm*)",))
    world.dispatch()
    call = world.call(exec_handler, "exec", {"code": "rm()"})
    form_cancel({"form_id": world.question()["form_id"]})
    assert call.done()["code"] == "ask_declined"
    assert ran == []


def test_a_persons_deny_rule_on_what_the_code_holds_is_kept_by_the_tool_itself(world: World, ran: list[Any]) -> None:
    world.state.careful = "auto"
    rules(world, deny=("exec(code:*rm*)",))
    world.dispatch()
    assert json.loads(exec_handler({"code": "rm()"}, session_id="child-1"))["code"] == "hx.policy.denied"
    assert ran == []
