from __future__ import annotations

import json
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from boopis import hooks
from boopis.forms.rpc import form_cancel, form_list, form_submit
from boopis.governance import consent
from boopis.policy import SessionPolicy, ToolCall, check
from boopis.tools import exec_handler, ship_handler
from test_worker_asks import BEFORE, EDIT, HX_BIN, SID, World, world

__all__ = ["world"]
pytestmark = pytest.mark.skipif(not HX_BIN, reason="set HX_BIN to a built hx (cargo build -p hx)")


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
    assert world.state.allowed_asks == {}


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


def test_a_denied_run_of_code_ends_the_task_as_a_denied_change_does(world: World, ran: list[Any]) -> None:
    world.dispatch()
    call = world.call(exec_handler, "exec", {"code": "1"})
    form_cancel({"form_id": world.question()["form_id"], "note": "do not run that"})
    out = call.done()
    assert out["code"] == "ask_declined"
    assert "do not run that" in out["reason"]
    assert "over" in out["attempt_over"]
    for tool, args in (("exec", {"code": "2"}), ("ship", EDIT)):
        assert (hooks.pre_tool_call(tool, args, session_id="child-1", tool_call_id="x") or {})["action"] == "block"
    assert "error" in json.loads(exec_handler({"code": "2"}, session_id="child-1"))
    assert json.loads(ship_handler(EDIT, session_id="child-1"))["status"] == "refused"
    assert asked(world) == 1
    assert ran == []
    world.stop()
    assert len(world.ctx.hermes.launched) == 1
    assert "do not run that" in world.told()


def test_a_worker_asks_only_so_often(world: World, ran: list[Any], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(consent, "MAX_ASKS", 2)
    world.dispatch()
    for n in (1, 2):
        call = world.call(exec_handler, "exec", {"code": str(n)})
        allow(world, "once")
        assert call.done()["status"] == "ok"
    out = world.call(exec_handler, "exec", {"code": "3"}).done()
    assert (out["code"], asked(world), len(ran)) == ("ask_limit", 2, 2)
    world.stop()
    assert len(world.ctx.hermes.launched) == 1


def test_one_question_at_a_time_and_none_is_left_open_after_a_stop(world: World, ran: list[Any]) -> None:
    from boopis.rpc import worker_stop

    world.dispatch()
    first = world.call(exec_handler, "exec", {"code": "1"})
    world.question()
    second = world.call(exec_handler, "exec", {"code": "2"}).done()
    assert (second["code"], "attempt_over" in second) == ("ask_busy", False)
    worker_stop({"session_id": SID, "child_session_id": "child-1"})
    assert first.done()["code"] == "ask_withdrawn"
    assert form_list({"session_id": SID})["forms"] == []
    assert ran == []


def test_the_person_has_five_minutes() -> None:
    assert consent.ASK_S == 300


def test_the_ship_tool_keeps_a_block_of_the_policy_itself(world: World) -> None:
    world.state.careful = "auto"
    world.dispatch()
    rules(world, deny=("ship",))
    out = json.loads(ship_handler(EDIT, session_id="child-1"))
    assert (out["status"], out["code"]) == ("refused", "deny_rule")
    assert world.text == BEFORE


def test_a_worker_whose_change_never_settles_ends_the_task(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    from boopis.governance import lifecycle

    monkeypatch.setattr(lifecycle, "SHIP_MARGIN_S", -19.9)
    world.dispatch()
    world.rt.links["child-1"].shipping.acquire()
    world.stop()
    assert len(world.ctx.hermes.launched) == 1
    assert world.payloads("task.closed")[-1]["reason"] == "ship_unsettled"


def test_a_secret_in_code_is_masked_counted_and_offers_no_always(world: World, ran: list[Any]) -> None:
    world.dispatch()
    code = 'key = "sk-live-0123456789abcdefghijklmnopqrstuv"\nrun(key)'
    call = world.call(exec_handler, "exec", {"code": code})
    form = world.question()
    assert "0123456789abcdef" not in str(form)
    assert form["about"]["masked"]["lines"] == 1
    assert form["schema"]["properties"]["choice"]["enum"] == ["once"]
    form_cancel({"form_id": form["form_id"]})
    call.done()


def test_a_ship_from_inside_a_cell_does_not_ask_for_itself(tmp_path: Path) -> None:
    session = SessionPolicy(mode="governed", cwd=str(tmp_path), role="worker", careful="supervised", surface="session")
    for source in ("kernel", "mod"):
        decision = check(ToolCall("ship", EDIT, "s", "c", source=source), session)  # type: ignore[arg-type]
        assert not decision.asked_by_tool
        assert decision.directive() is not None


@pytest.mark.parametrize("allow", [(), ("ship",)])
@pytest.mark.parametrize("default", ["allow", "ask", "deny"])
def test_a_change_the_ask_rules_name_is_asked_whatever_else_would_allow_or_refuse_it(
    world: World, default: str, allow: tuple[str, ...]
) -> None:
    world.state.careful = "auto"
    rules(world, ask=("ship(calc.py)",), allow=allow, default=default)
    world.dispatch()
    ship = world.ship()
    form_cancel({"form_id": world.question()["form_id"]})
    assert ship.done()["code"] == "ask_declined"
    assert world.text == BEFORE


@pytest.mark.parametrize("command", ["curl x", "/usr/bin/curl x"])
@pytest.mark.parametrize("step", ["supervised", "auto_edits", "auto"])
def test_a_command_in_a_workers_code_is_held_by_name_at_any_path(tmp_path: Path, step: str, command: str) -> None:
    session = SessionPolicy(mode="governed", cwd=str(tmp_path), role="worker", careful=step, surface="session")
    call = ToolCall("terminal", {"command": command}, "s", "c", source="kernel_sh")
    denied = check(call, replace(session, deny=("terminal(curl *)",)))
    assert (denied.kind, denied.reason) == ("block", "deny_rule")
    asked = check(call, replace(session, ask=("terminal(curl *)",)))
    assert (asked.kind, asked.asked_by_tool) == ("approve", False)
    assert asked.directive() is not None
    refused = check(call, replace(session, ask=("terminal(curl *)",), default="deny"))
    assert refused.kind != "allow"


def run_and(world: World, code: str, choice: str) -> None:
    call = world.call(exec_handler, "exec", {"code": code})
    allow(world, choice)
    assert call.done()["status"] == "ok"


def denied(world: World, code: str) -> None:
    call = world.call(exec_handler, "exec", {"code": code})
    form_cancel({"form_id": world.question()["form_id"]})
    assert call.done()["code"] == "ask_declined"


@pytest.mark.parametrize("order", [("exec", "exec(code:*rm*)"), (" exec ", "exec(code:*rm*)")])
def test_always_for_one_ask_rule_leaves_the_others_asking(world: World, ran: list[Any], order: tuple[str, ...]) -> None:
    world.state.careful = "auto"
    rules(world, ask=order)
    world.dispatch()
    run_and(world, "1", "session")
    assert world.call(exec_handler, "exec", {"code": "2"}).done()["status"] == "ok"
    denied(world, "rm()")
    assert len(ran) == 2


def test_a_call_two_ask_rules_name_needs_a_yes_for_each(world: World, ran: list[Any]) -> None:
    world.state.careful = "auto"
    rules(world, ask=("exec(code:*rm*)", "exec(code:*curl*)"))
    world.dispatch()
    run_and(world, "rm(); curl()", "session")
    run_and(world, "rm(); curl()", "session")
    assert world.call(exec_handler, "exec", {"code": "rm(); curl()"}).done()["status"] == "ok"
    assert (asked(world), len(ran)) == (2, 3)


def test_always_for_the_step_and_for_one_rule_leaves_the_others_asking(world: World, ran: list[Any]) -> None:
    rules(world, ask=("exec", "exec(code:*rm*)"))
    world.dispatch()
    run_and(world, "1", "session")
    run_and(world, "2", "session")
    assert world.call(exec_handler, "exec", {"code": "3"}).done()["status"] == "ok"
    denied(world, "rm()")
    assert len(ran) == 3


@pytest.mark.parametrize("default", ["allow", "ask", "deny"])
def test_always_for_the_only_ask_rule_that_matches_is_enough(world: World, ran: list[Any], default: str) -> None:
    world.state.careful = "auto"
    rules(world, ask=("exec", "ship"), default=default)
    world.dispatch()
    run_and(world, "1", "session")
    assert world.call(exec_handler, "exec", {"code": "2"}).done()["status"] == "ok"
    assert asked(world) == 1


def test_a_deny_rule_that_comes_while_the_question_waits_is_kept(world: World, ran: list[Any]) -> None:
    world.dispatch()
    call = world.call(exec_handler, "exec", {"code": "1"})
    form = world.question()
    rules(world, deny=("exec",))
    form_submit({"form_id": form["form_id"], "values": {"choice": "session"}})
    out = call.done()
    assert (out["status"], out["code"]) == ("refused", "deny_rule")
    assert ran == []


def test_a_worker_has_twenty_questions() -> None:
    assert consent.MAX_ASKS == 20


def test_a_project_that_is_not_trusted_is_not_taken(world: World) -> None:
    config = world.root / ".hermes" / "boopis.yaml"
    config.parent.mkdir(exist_ok=True)
    config.write_text("gate:\n  command: python3 -c pass\npermissions:\n  allow: [exec]\n")
    project, policy = world.state.project, world.state.policy
    world.rt.take_trusted_project(world.state)
    assert world.state.project is project
    assert world.state.policy is policy
