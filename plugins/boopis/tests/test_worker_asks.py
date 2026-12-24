from __future__ import annotations

import json
import os
import shlex
import sys
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from boopis import hooks, hx
from boopis.config import ProjectConfig, ProjectSettings
from boopis.forms.rpc import form_cancel, form_list, form_submit
from boopis.governance import consent
from boopis.hermes_api import bind
from boopis.session import Runtime, SessionState
from boopis.tools import dispatch_handler, exec_handler, ship_handler
from support import FakeCtx

HX_BIN = os.environ.get("HX_BIN", "")
pytestmark = pytest.mark.skipif(not HX_BIN, reason="set HX_BIN to a built hx (cargo build -p hx)")
SID = "orch-asks"
LADDER = {
    "tiers": [
        {"name": "one", "model": "main/claude-opus-5-5", "effort": "low"},
        {"name": "two", "model": "main/claude-opus-5-6", "effort": "high"},
    ]
}
BEFORE = "def add(a, b):\n    return a - b\n"
AFTER = "def add(a, b):\n    return a + b\n"
EDIT = {"edits": [{"op": "replace", "path": "calc.py", "old": "return a - b", "new": "return a + b"}]}


class World:
    def __init__(self, rt: Runtime, ctx: FakeCtx, state: SessionState, root: Path) -> None:
        self.rt, self.ctx, self.state, self.root = rt, ctx, state, root

    @property
    def text(self) -> str:
        return (self.root / "calc.py").read_text()

    def dispatch(self) -> None:
        out = json.loads(dispatch_handler({"brief": "scope: calc.py\ngoal: make add add"}, session_id=SID))
        assert out["status"] == "dispatched", out

    def call(self, handler: Callable[..., str], tool: str, args: dict[str, Any], child: str = "child-1") -> Call:
        verdict = hooks.pre_tool_call(tool, args, session_id=child, tool_call_id=f"tc-{child}")
        return Call(handler, args, child, verdict)

    def ship(self, child: str = "child-1") -> Call:
        return self.call(ship_handler, "ship", EDIT, child)

    def question(self) -> dict[str, Any]:
        end = time.monotonic() + 10
        while time.monotonic() < end:
            forms = form_list({"session_id": SID})["forms"]
            if forms:
                return forms[0]
            time.sleep(0.01)
        raise AssertionError("no question was asked")

    def stop(self, child: str = "child-1", status: str = "completed") -> None:
        hooks.subagent_stop(child_session_id=child, child_status=status, child_summary="add now adds")

    def told(self) -> str:
        answer = hooks.pre_llm_call(session_id=SID, user_message="[ASYNC DELEGATION COMPLETE]", model="claude-opus-5-5")
        return str((answer or {}).get("context") or "")

    def payloads(self, type_: str) -> list[dict[str, Any]]:
        return [e["payload"] for e in self.rt.ledger(self.state).read() if e["type"] == type_]


class Call(threading.Thread):
    def __init__(self, handler: Callable[..., str], args: dict[str, Any], child: str, verdict: Any) -> None:
        super().__init__(daemon=True)
        self.verdict = verdict
        self._run = lambda: json.loads(handler(args, session_id=child))
        self.result: dict[str, Any] = {}
        self.start()

    def run(self) -> None:
        self.result = self._run()

    def done(self) -> dict[str, Any]:
        self.join(20)
        assert not self.is_alive()
        return self.result


@pytest.fixture
def world(tmp_path: Path, home: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[World]:
    monkeypatch.setenv("HOME", str(tmp_path))
    root = tmp_path / "calc"
    root.mkdir()
    (root / "calc.py").write_text(BEFORE)
    ctx = FakeCtx({"mode": "governed", "hx_path": HX_BIN, "ladder": LADDER}, cwd=str(root))
    bind(ctx)
    rt = Runtime(
        ctx, home=home, provider_known=lambda _: True, delegation_backend=lambda: "boopis", active_parent=object
    )
    hooks.install(rt)
    rt.set_mode(SID, "governed", careful="supervised", surface="session")
    state = rt.lock(SID, cwd=str(root), model="claude-opus-5-5", provider="main")
    command = shlex.join([sys.executable, "-c", "pass"])
    state.project = ProjectConfig(ProjectSettings(gate_command=command, gate_timeout_s=20), "trusted")
    yield World(rt, ctx, state, root)
    hx.shutdown()


def test_a_worker_asks_the_person_after_the_turn_ended_and_ships_once_allowed(world: World) -> None:
    world.dispatch()
    hooks.on_session_end(session_id=SID)
    ship = world.ship()
    form = world.question()
    assert ship.verdict is None
    assert (form["kind"], form["title"]) == ("permission", "Change calc.py?")
    (view,) = form["about"]["files"]
    assert (view["path"], view["state"], view["add"], view["del"]) == ("calc.py", "changed", 1, 1)
    assert view["rows"][1:3] == [["-", 2, "    return a - b"], ["+", 2, "    return a + b"]]
    assert world.text == BEFORE
    assert not world.payloads("ship.applied")
    form_submit({"form_id": form["form_id"], "values": {"choice": "once"}})
    assert ship.done()["status"] == "shipped"
    assert world.text == AFTER
    world.stop()
    assert "PASSED" in world.told()


def test_a_denied_change_writes_nothing_ends_the_task_and_says_so(world: World) -> None:
    world.dispatch()
    ship = world.ship()
    form_cancel({"form_id": world.question()["form_id"], "note": "keep add as it is"})
    out = ship.done()
    assert (out["status"], out["code"], out["wrote_nothing"]) == ("refused", "ask_declined", True)
    assert "keep add as it is" in out["reason"]
    assert world.text == BEFORE
    assert not world.payloads("ship.applied")
    again = hooks.pre_tool_call("ship", EDIT, session_id="child-1", tool_call_id="tc-2")
    assert again is not None
    assert again["action"] == "block"
    world.stop()
    assert len(world.ctx.hermes.launched) == 1
    told = world.told()
    assert "FAILED" in told
    assert "the person denied it" in told
    assert "keep add as it is" in told
    assert world.payloads("task.closed")[-1]["reason"] == "ask_declined"
    blocked = [p for p in world.payloads("tool.called") if p["tool"] == "ship"]
    assert [(p["status"], p["reason"]) for p in blocked] == [
        ("blocked", "ask_declined"),
        ("blocked", "attempt_over"),
    ]
    (ended,) = [p for _, e, p in world.ctx.emitted if e == "worker.ended"]
    assert (ended["child_session_id"], ended["outcome"], ended["status"]) == ("child-1", "ask_declined", "done")
    assert "keep add as it is" not in json.dumps(world.rt.ledger(world.state).read())
    assert world.rt.ledger(world.state).verify()[0] is True


def test_nobody_answering_denies(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(consent, "ASK_S", 0.3)
    world.dispatch()
    out = world.ship().done()
    assert out["code"] == "ask_unanswered"
    assert world.text == BEFORE
    world.stop()
    assert len(world.ctx.hermes.launched) == 1
    assert "nobody answered" in world.told()


def test_a_late_answer_changes_nothing(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(consent, "ASK_S", 0.3)
    world.dispatch()
    ship = world.ship()
    form_id = world.question()["form_id"]
    ship.done()
    with pytest.raises(Exception, match="expired"):
        form_submit({"form_id": form_id, "values": {"choice": "once"}})
    assert world.text == BEFORE


@pytest.mark.parametrize("values", [{}, {"choice": "deny"}, {"choice": True}, {"choice": "once", "x": 1}])
def test_only_the_offered_words_allow(world: World, values: dict[str, Any]) -> None:
    world.dispatch()
    ship = world.ship()
    form_id = world.question()["form_id"]
    with pytest.raises(Exception, match="does not fit"):
        form_submit({"form_id": form_id, "values": values})
    assert world.text == BEFORE
    form_cancel({"form_id": form_id})
    ship.done()


def test_a_question_that_cannot_be_asked_denies(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    from boopis.forms.service import FormService

    def broken(*_: Any, **__: Any) -> Any:
        raise RuntimeError("no")

    monkeypatch.setattr(FormService, "open", broken)
    world.dispatch()
    assert world.ship().done()["code"] == "ask_failed"
    assert world.text == BEFORE


def test_a_worker_that_ends_while_it_waits_is_denied_and_no_other_worker_starts(world: World) -> None:
    world.dispatch()
    ship = world.ship()
    world.question()
    world.stop(status="interrupted")
    assert ship.done()["code"] == "ask_withdrawn"
    assert form_list({"session_id": SID})["forms"] == []
    assert world.text == BEFORE
    assert len(world.ctx.hermes.launched) == 1


def test_files_that_changed_while_the_question_was_open_are_not_overwritten(world: World) -> None:
    world.dispatch()
    ship = world.ship()
    form = world.question()
    mine = "# mine\n" + BEFORE
    (world.root / "calc.py").write_text(mine)
    form_submit({"form_id": form["form_id"], "values": {"choice": "once"}})
    assert ship.done()["code"] == "hx.txn.changed_since"
    assert world.text == mine


def test_allowed_for_the_session_is_not_asked_again_at_that_step(world: World) -> None:
    world.dispatch()
    ship = world.ship()
    form_submit({"form_id": world.question()["form_id"], "values": {"choice": "session"}})
    assert ship.done()["status"] == "shipped"
    world.stop()
    world.told()
    (world.root / "calc.py").write_text(BEFORE)
    world.dispatch()
    assert world.ship("child-2").done()["status"] == "shipped"


def test_code_a_worker_runs_is_asked_about_too(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    ran: list[Any] = []
    monkeypatch.setattr("boopis.exec.run_exec", lambda *a: ran.append(a) or {"status": "ok"})
    world.dispatch()
    first = world.call(exec_handler, "exec", {"code": "print(1)"})
    form = world.question()
    assert first.verdict is None
    assert form["about"]["code"] == "print(1)"
    form_cancel({"form_id": form["form_id"]})
    assert first.done()["code"] == "ask_declined"
    assert ran == []
    second = world.call(exec_handler, "exec", {"code": "print(1)"})
    form_submit({"form_id": world.question()["form_id"], "values": {"choice": "once"}})
    assert second.done()["status"] == "ok"
    assert len(ran) == 1


def test_a_worker_that_ends_during_its_gate_is_judged_by_the_gate(world: World) -> None:
    world.state.careful = "auto_edits"
    slow = shlex.join([sys.executable, "-c", "import time; time.sleep(1.5)"])
    world.state.project = ProjectConfig(ProjectSettings(gate_command=slow, gate_timeout_s=20), "trusted")
    world.dispatch()
    ship = world.ship()
    end = time.monotonic() + 10
    while not world.payloads("task.submitted") and time.monotonic() < end:
        time.sleep(0.02)
    assert json.loads(ship_handler(EDIT, session_id="child-1"))["code"] == "ship_in_progress"
    world.stop()
    assert ship.done()["status"] == "shipped"
    assert len(world.ctx.hermes.launched) == 1
    assert "PASSED" in world.told()


def test_how_a_worker_ended_is_read_back_with_the_turn_that_started_it(world: World) -> None:
    from boopis import turns

    world.state.track.turn_id = "turn-1"
    world.dispatch()
    child = {"status": "running", "goal": "make add add", "child_session_id": "child-1", "summary": ""}
    turns.note_call(world.state, provider="main", model="claude-opus-5-5")
    turns.bind(world.rt, world.state, {"row_ids": [1, 2], "children": [child]})
    ship = world.ship()
    form_cancel({"form_id": world.question()["form_id"]})
    ship.done()
    world.stop()
    (turn,) = turns.models(world.rt, world.state)["turns"]
    (read,) = turn["children"]
    assert (read["status"], read["outcome"]) == ("done", "ask_declined")


def test_a_gate_trusted_after_the_session_started_is_seen_by_the_next_dispatch(world: World) -> None:
    from boopis import turns
    from boopis.config import KIND_SETTINGS, TrustStore, content_hash

    pytest.importorskip("hermes_yaml", reason="needs Hermes's loader (set HX_HERMES_SRC)")
    world.state.project = ProjectConfig(ProjectSettings(), "absent")
    args = {"brief": "scope: calc.py\ngoal: make add add"}
    assert json.loads(dispatch_handler(args, session_id=SID))["code"] == "gate_missing"
    hooks.post_tool_call("dispatch", args, session_id=SID, tool_call_id="call-9", status="ok")
    assert turns.models(world.rt, world.state)["refused"] == [
        {"tool_call_id": "call-9", "tool": "dispatch", "code": "gate_missing"}
    ]
    config = world.root / ".hermes" / "boopis.yaml"
    config.parent.mkdir()
    config.write_text(f"gate:\n  command: {sys.executable} -c pass\n")
    assert json.loads(dispatch_handler(args, session_id=SID))["code"] == "gate_missing"
    TrustStore(world.rt.home).approve(world.root, KIND_SETTINGS, "boopis.yaml", content_hash(config.read_bytes()))
    assert json.loads(dispatch_handler(args, session_id=SID))["status"] == "dispatched"
