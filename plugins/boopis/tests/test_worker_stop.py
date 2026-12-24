from __future__ import annotations

import json
import shlex
import sys
import time
from typing import Any

import pytest
from boopis.config import ProjectConfig, ProjectSettings
from boopis.forms.rpc import form_list
from boopis.rpc import worker_stop
from boopis.tools import exec_handler, ship_handler
from test_worker_asks import AFTER, BEFORE, EDIT, HX_BIN, SID, World, world

__all__ = ["world"]
pytestmark = pytest.mark.skipif(not HX_BIN, reason="set HX_BIN to a built hx (cargo build -p hx)")


def slow_gate(world: World, seconds: float = 1.5) -> None:
    command = shlex.join([sys.executable, "-c", f"import time; time.sleep({seconds})"])
    world.state.project = ProjectConfig(ProjectSettings(gate_command=command, gate_timeout_s=20), "trusted")


def until(check: Any) -> None:
    end = time.monotonic() + 10
    while not check():
        assert time.monotonic() < end
        time.sleep(0.02)


def stop(world: World, child: str = "child-1") -> bool:
    return bool(worker_stop({"session_id": SID, "child_session_id": child})["stopped"])


def outcome(world: World) -> str:
    return [p for _, e, p in world.ctx.emitted if e == "worker.ended"][-1]["outcome"]


@pytest.mark.parametrize("step", ["supervised", "auto_edits", "auto"])
def test_a_stopped_worker_is_followed_by_no_other(world: World, step: str) -> None:
    world.state.careful = step
    world.dispatch()
    world.stop(status="interrupted")
    assert len(world.ctx.hermes.launched) == 1
    told = world.told()
    assert "it was stopped" in told
    assert "Do not dispatch it again" in told
    assert outcome(world) == "stopped"
    assert world.payloads("task.closed")[-1]["reason"] == "stopped"
    assert world.payloads("gate.decided") == []
    assert world.rt.ledger(world.state).verify()[0] is True


def test_after_stop_its_change_and_its_code_are_refused_at_once(world: World, monkeypatch: Any) -> None:
    ran: list[Any] = []
    monkeypatch.setattr("boopis.exec.run_exec", lambda *a: ran.append(a) or {"status": "ok"})
    world.state.careful = "auto"
    world.dispatch()
    assert stop(world) is True
    assert json.loads(ship_handler(EDIT, session_id="child-1"))["status"] == "refused"
    assert "error" in json.loads(exec_handler({"code": "1"}, session_id="child-1"))
    assert ran == []
    assert world.text == BEFORE


def test_a_change_being_checked_when_stop_is_pressed_is_put_back(world: World) -> None:
    world.state.careful = "auto_edits"
    slow_gate(world)
    world.dispatch()
    ship = world.ship()
    until(lambda: world.payloads("task.submitted"))
    assert world.text == AFTER
    assert stop(world) is True
    assert ship.done()["status"] == "restored"
    assert world.text == BEFORE
    told = [p for _, e, p in world.ctx.emitted if e == "ship.completed"][-1]
    assert (told["status"], told["gate"], told["reason"]) == ("restored", None, "stopped")
    world.stop(status="interrupted")
    assert outcome(world) == "stopped"
    assert world.payloads("gate.decided") == []
    assert len(world.ctx.hermes.launched) == 1
    assert world.rt.ledger(world.state).verify()[0] is True


def test_with_the_gate_switched_off_stop_still_holds(world: World, monkeypatch: Any) -> None:
    from boopis.ship import finish

    world.state.careful = "auto_edits"
    world.state.gate_enabled = False
    world.dispatch()
    kept = finish.record

    def record(state: Any, rt: Any, type_: str, *rest: Any) -> None:
        kept(state, rt, type_, *rest)
        if type_ == "task.submitted":
            stop(world)

    monkeypatch.setattr(finish, "record", record)
    assert world.ship().done()["status"] == "restored"
    assert world.text == BEFORE


def test_a_change_that_was_kept_before_stop_stands_and_says_so(world: World) -> None:
    world.state.careful = "auto_edits"
    world.dispatch()
    assert world.ship().done()["status"] == "shipped"
    assert stop(world) is False
    world.stop(status="interrupted")
    assert world.text == AFTER
    assert outcome(world) == "shipped"
    assert "PASSED" in world.told()


def test_stop_between_two_workers_reaches_the_next_one(world: World) -> None:
    world.state.careful = "auto"
    world.dispatch()
    run = world.rt.cascades.active(SID)
    assert run is not None
    link = world.rt.links.pop("child-1")
    assert stop(world) is True
    world.rt.links["child-1"] = link
    world.stop()
    assert len(world.ctx.hermes.launched) == 1
    assert "it was stopped" in world.told()


def test_stop_names_a_worker_of_its_own_session(world: World) -> None:
    world.dispatch()
    ship = world.ship()
    world.question()
    assert stop(world, "child-9") is False
    assert worker_stop({"session_id": "another", "child_session_id": "child-1"})["stopped"] is False
    assert len(form_list({"session_id": SID})["forms"]) == 1
    assert stop(world) is True
    assert ship.done()["code"] == "ask_withdrawn"
    world.stop(status="interrupted")
    assert len(world.ctx.hermes.launched) == 1


def test_a_stop_that_comes_with_the_answer_writes_nothing(world: World, monkeypatch: Any) -> None:
    from boopis.governance import consent

    world.dispatch()
    monkeypatch.setattr(consent, "require", lambda *_: stop(world) and None)
    assert world.ship().done()["status"] == "refused"
    assert world.payloads("ship.applied") == []
    assert world.text == BEFORE


def test_a_stop_before_the_gate_runs_no_gate(world: World, monkeypatch: Any) -> None:
    from boopis.ship import finish

    world.state.careful = "auto"
    world.dispatch()
    kept, ran = finish.record, []

    def record(state: Any, rt: Any, type_: str, *rest: Any) -> None:
        kept(state, rt, type_, *rest)
        if type_ == "task.submitted":
            stop(world)

    monkeypatch.setattr(finish, "record", record)
    monkeypatch.setattr(finish.gate_mod, "run_gate", lambda **kw: ran.append(kw))
    assert world.ship().done()["status"] == "restored"
    assert ran == []
    assert world.text == BEFORE


def test_a_stopped_task_launches_nothing_even_when_asked_to(world: World) -> None:
    from boopis.governance.engine import LaunchError, launch
    from boopis.governance.state import first_step

    world.dispatch()
    run = world.rt.cascades.active(SID)
    assert run is not None
    run.stopped = True
    with pytest.raises(LaunchError, match="stopped"):
        launch(world.rt, world.state, run, first_step(), None)
    assert len(world.ctx.hermes.launched) == 1
