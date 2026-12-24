from __future__ import annotations

import json
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from boopis.forms.rpc import form_cancel, form_submit
from boopis.policy import SessionPolicy, ToolCall, check
from boopis.tools import exec_handler
from test_worker_asks import BEFORE, EDIT, SID, World, world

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


def test_a_project_trusted_after_the_start_brings_its_rules_with_its_gate(world: World, ran: list[Any]) -> None:
    from boopis.config import KIND_SETTINGS, ProjectConfig, ProjectSettings, TrustStore, content_hash
    from boopis.tools import dispatch_handler

    pytest.importorskip("hermes_yaml", reason="needs Hermes's loader (set HX_HERMES_SRC)")
    world.state.careful = "auto"
    world.state.project = ProjectConfig(ProjectSettings(), "absent")
    config = world.root / ".hermes" / "boopis.yaml"
    config.parent.mkdir()
    config.write_text(
        "gate:\n  command: python3 -c pass\nprotected: [keep.py]\npermissions:\n  deny: [exec]\n  ask: [ship]\n"
    )
    TrustStore(world.rt.home).approve(world.root, KIND_SETTINGS, "boopis.yaml", content_hash(config.read_bytes()))
    args = {"brief": "scope: calc.py\ngoal: make add add"}
    assert json.loads(dispatch_handler(args, session_id=SID))["status"] == "dispatched"
    assert json.loads(exec_handler({"code": "1"}, session_id="child-1"))["code"] == "hx.policy.denied"
    assert ran == []
    ship = world.ship()
    form_cancel({"form_id": world.question()["form_id"]})
    assert ship.done()["code"] == "ask_declined"
    assert world.text == BEFORE
    assert world.state.policy is not None
    assert world.state.policy.protected == ("keep.py",)


def allow(world: World, choice: str) -> None:
    form_submit({"form_id": world.question()["form_id"], "values": {"choice": choice}})


def asked(world: World) -> int:
    return len([e for _, e, _ in world.ctx.emitted if e == "form.opened"])


def test_always_for_changes_does_not_cover_code(world: World, ran: list[Any]) -> None:
    world.state.careful = "auto"
    rules(world, default="ask")
    world.dispatch()
    ship = world.ship()
    allow(world, "session")
    assert ship.done()["status"] == "shipped"
    world.stop()
    world.told()
    world.dispatch()
    call = world.call(exec_handler, "exec", {"code": "1"}, "child-2")
    form_cancel({"form_id": world.question()["form_id"]})
    assert call.done()["code"] == "ask_declined"
    assert ran == []


def test_always_ends_when_the_step_changes(world: World, ran: list[Any]) -> None:
    from boopis.rpc.careful import apply_step

    world.dispatch()
    first = world.call(exec_handler, "exec", {"code": "1"})
    allow(world, "session")
    assert first.done()["status"] == "ok"
    assert world.call(exec_handler, "exec", {"code": "2"}).done()["status"] == "ok"
    apply_step(world.rt, world.state, "auto")
    apply_step(world.rt, world.state, "supervised")
    third = world.call(exec_handler, "exec", {"code": "3"})
    allow(world, "once")
    third.done()
    assert asked(world) == 2


def test_always_given_after_the_step_changed_is_for_that_call_only(world: World, ran: list[Any]) -> None:
    from boopis.rpc.careful import apply_step

    world.dispatch()
    call = world.call(exec_handler, "exec", {"code": "1"})
    form = world.question()
    apply_step(world.rt, world.state, "auto_edits")
    form_submit({"form_id": form["form_id"], "values": {"choice": "session"}})
    call.done()
    assert world.state.allowed_asks == set()


def test_once_is_once(world: World, ran: list[Any]) -> None:
    world.dispatch()
    for n in (1, 2):
        call = world.call(exec_handler, "exec", {"code": str(n)})
        allow(world, "once")
        assert call.done()["status"] == "ok"
    assert asked(world) == 2


def test_always_for_the_steps_question_leaves_a_persons_own_rule_asking(world: World, ran: list[Any]) -> None:
    rules(world, ask=("exec(code:*rm*)",))
    world.dispatch()
    first = world.call(exec_handler, "exec", {"code": "1"})
    allow(world, "session")
    first.done()
    second = world.call(exec_handler, "exec", {"code": "rm()"})
    form_cancel({"form_id": world.question()["form_id"]})
    assert second.done()["code"] == "ask_declined"
    assert len(ran) == 1


WEB = {"urls": ["https://example.com"]}


@pytest.mark.parametrize(
    ("tool", "args", "role", "source", "by_tool"),
    [
        ("ship", EDIT, "worker", "hook", True),
        ("exec", {"code": "1"}, "worker", "hook", True),
        ("web_extract", WEB, "worker", "hook", False),
        ("read_file", {"path": "a"}, "worker", "hook", False),
        ("web_extract", WEB, "orchestrator", "hook", False),
        ("web_extract", WEB, "worker", "kernel", False),
    ],
)
def test_only_a_workers_own_ship_and_exec_ask_for_themselves(
    tmp_path: Path, tool: str, args: dict[str, Any], role: Any, source: Any, by_tool: bool
) -> None:
    session = SessionPolicy(
        mode="governed", cwd=str(tmp_path), role=role, careful="supervised", surface="session", exec_network="on",
        ask=("read_file",),
    )  # fmt: skip
    decision = check(ToolCall(tool, args, "s", "c", source=source), session)
    assert decision.asked_by_tool is by_tool
    directive = decision.directive()
    assert (directive is None) is by_tool
    assert by_tool or directive["action"] == "approve"  # type: ignore[index]


@pytest.mark.parametrize("careful", ["full", "auto"])
def test_a_ship_of_no_worker_that_must_ask_goes_to_the_engine(tmp_path: Path, careful: str) -> None:
    session = SessionPolicy(mode="ungoverned", cwd=str(tmp_path), careful=careful, ask=("ship",), surface="cli")
    decision = check(ToolCall("ship", EDIT, "s", "c"), session)
    assert not decision.asked_by_tool
    assert decision.kind == ("allow" if careful == "full" else "approve")
