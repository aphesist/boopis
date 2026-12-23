from __future__ import annotations

import json
import os
import signal
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fake_model_server import FakeModelServer
from hx_ws_client import GatewayClient
from stack import GOVERNED_PROVIDER, HermesInstall, HermesStack, open_gateway, run_stack

JsonObject = dict[str, Any]
HX_BIN = os.environ.get("HX_BIN", "")


@pytest.fixture(scope="module")
def stack(hermes_install: HermesInstall, stack_root: Path, fake_model: FakeModelServer) -> Iterator[HermesStack]:
    if not HX_BIN:
        pytest.skip("set HX_BIN to a built hx (cargo build -p hx)")
    yield from run_stack(hermes_install, stack_root / "recovery", fake_model.url, {"hx_path": HX_BIN})


@pytest.fixture
def project(tmp_path: Path) -> Path:
    (tmp_path / "a.txt").write_text("zero\n")
    return tmp_path


def create(gw: GatewayClient, cwd: str, careful: str = "supervised", **model: str) -> JsonObject:
    made = gw.result(
        "session.create",
        {
            "source": "gui",
            "cwd": cwd,
            "cwd_explicit": True,
            "toolsets": ["boopis"],
            **model,
        },
    )
    mode = "ungoverned" if careful == "full" else "governed"
    gw.result(
        "plugin.boopis.mode.set",
        {
            "session_id": made["session_id"],
            "mode": mode,
            "careful": careful,
            "surface": "session",
        },
    )
    return made


def submit(gw: GatewayClient, sid: str, text: str) -> JsonObject:
    return gw.call(
        "prompt.submit",
        {"session_id": sid, "text": text, "submission_id": f"sub-{time.time_ns()}"},
    )


def call_exec(code: str) -> str:
    return f"@@call exec {json.dumps({'code': code})}@@ @@reply lost@@"


def turn(gw: GatewayClient, sid: str, text: str) -> None:
    start = len(gw.events)
    answer = submit(gw, sid, text)
    assert "error" not in answer, answer
    gw.wait_event(
        lambda e: e.get("type") == "message.complete" and e.get("session_id") == sid,
        120,
        start,
    )


def said(gw: GatewayClient, sid: str, text: str) -> str:
    start = len(gw.events)
    turn(gw, sid, text)
    return json.dumps([e for e in gw.events[start:] if e.get("type") == "message.complete"])


def kill_engine(stack: HermesStack) -> None:
    pid = json.loads((stack.home / "gateway.pid").read_text())["pid"]
    assert pid > 1
    os.kill(pid, signal.SIGKILL)


def rename(gw: GatewayClient, made: JsonObject, operation: str, payload: JsonObject) -> JsonObject:
    return gw.call(
        "session.mutate",
        {
            "session_id": made["session_id"],
            "request_id": f"r-{time.time_ns()}",
            "expected_revision": made["revision"],
            "expected_generation": made["execution_generation"],
            "operation": operation,
            "payload": payload,
        },
    )


def test_a_folder_in_its_short_form_is_refused_by_name(stack: HermesStack) -> None:
    with open_gateway(stack, stack.root / "short.jsonl") as gw:
        said = gw.call(
            "session.create",
            {"source": "gui", "cwd": "~/projects/calc", "toolsets": ["boopis"]},
        )
    assert said["error"]["data"]["field"] == "cwd", said


def test_a_killed_engine_takes_the_session_back_once_it_is_resumed(stack: HermesStack, project: Path) -> None:
    with open_gateway(stack, stack.root / "before.jsonl") as gw:
        sid = create(gw, str(project), "full")["session_id"]
        turn(gw, sid, "@@reply one@@")
        pid = json.loads((stack.home / "gateway.pid").read_text())["pid"]
        assert pid > 1
        os.kill(pid, signal.SIGKILL)
    with open_gateway(stack, stack.root / "after.jsonl") as gw:
        assert submit(gw, sid, "@@reply lost@@")["error"]["data"]["reason"] == "permission_denied"
        back = gw.result("session.resume", {"session_id": sid})
        assert back["subscription_id"] and [p for p in back["pending"] if p["status"] == "unknown"] == []
        assert gw.result("plugin.boopis.describe", {"session_id": sid})["session"]["careful"] == "full"
        turn(gw, sid, "@@reply two@@")


def test_a_continued_thread_keeps_its_name_and_its_earlier_part_can_be_read(stack: HermesStack, project: Path) -> None:
    with open_gateway(stack, stack.root / "name.jsonl") as gw:
        first = create(gw, str(project), "full")
        sid = first["session_id"]
        turn(gw, sid, "@@reply one@@")
        assert gw.call("session.title", {"session_id": sid, "title": "x"})["error"]["code"] == -32601
        now = gw.result("session.resume", {"session_id": sid})
        assert "error" not in rename(gw, now, "rename", {"title": "my work"})
        now = gw.result("session.resume", {"session_id": sid})
        second = create(gw, str(project), "full")
        assert "error" in rename(gw, second, "rename", {"title": "my work"})
        marker = "Continued in " + second["session_id"]
        assert "error" not in rename(gw, now, "sidebar", {"hidden": True, "title": marker})
        assert "error" not in rename(gw, second, "rename", {"title": "my work"})
        gone = gw.result(
            "session.detach",
            {"session_id": sid, "subscription_id": now["subscription_id"]},
        )
        assert gone["detached"] is True
        shown = {s["id"]: s["title"] for s in gw.result("session.list", {"limit": 100})["sessions"]}
        assert shown[second["session_id"]] == "my work" and sid not in shown
        every = gw.result("session.list", {"limit": 100, "include_hidden": True})["sessions"]
        assert marker in [s["title"] for s in every]
        rows = gw.result("session.transcript", {"session_id": sid, "order": "oldest", "limit": 500})["rows"]
        assert "one" in [r.get("text") for r in rows if r["role"] == "assistant"]


def test_a_continued_thread_is_still_whole_after_the_engine_was_killed(stack: HermesStack, project: Path) -> None:
    with open_gateway(stack, stack.root / "chain.jsonl") as gw:
        first, second = (
            create(gw, str(project), "full")["session_id"],
            create(gw, str(project), "full")["session_id"],
        )
        turn(gw, first, "@@reply one@@")
        link = {
            "session_id": second,
            "parent_session_id": first,
            "because": ["Full access"],
            "rows": [],
        }
        gw.result("plugin.boopis.continue.arm", link)
        turn(gw, second, "@@reply two@@")
        pid = json.loads((stack.home / "gateway.pid").read_text())["pid"]
        assert pid > 1
        os.kill(pid, signal.SIGKILL)
    with open_gateway(stack, stack.root / "chain2.jsonl") as gw:
        gw.result("session.resume", {"session_id": second})
        turn(gw, second, "@@reply three@@")
        chain = gw.result("plugin.boopis.continue.chain", {"session_id": second})["chain"]
        assert [p["session_id"] for p in chain] == [first, second]
        assert chain[-1]["because"] == ["Full access"]


def test_a_turn_the_kill_cut_off_is_acknowledged_by_its_generation(stack: HermesStack, project: Path) -> None:
    with open_gateway(stack, stack.root / "cut.jsonl") as gw:
        sid = create(gw, str(project), "full")["session_id"]
        turn(gw, sid, "@@reply one@@")
        start = len(gw.events)
        submit(gw, sid, call_exec("import time; time.sleep(30)"))
        gw.wait_event(
            lambda e: e.get("type") == "tool.start" and e.get("session_id") == sid,
            60,
            start,
        )
        pid = json.loads((stack.home / "gateway.pid").read_text())["pid"]
        assert pid > 1
        os.kill(pid, signal.SIGKILL)
    with open_gateway(stack, stack.root / "cut2.jsonl") as gw:
        pending = gw.result("session.resume", {"session_id": sid})["pending"]
        assert [p["status"] for p in pending] == ["unknown"]
        gw.result(
            "prompt.resolve_unknown",
            {
                "session_id": sid,
                "admission_id": pending[0]["admission_id"],
                "execution_generation": pending[0]["execution_generation"],
            },
        )
        turn(gw, sid, "@@reply two@@")


@pytest.mark.parametrize(
    ("provider", "model", "answers", "named"),
    [
        (GOVERNED_PROVIDER, "claude-opus-5-5", True, ""),
        (
            GOVERNED_PROVIDER,
            "claude-sonnet-5-5",
            False,
            f"{GOVERNED_PROVIDER}/claude-sonnet-5-5",
        ),
        ("main", "claude-opus-5-5", False, "custom/claude-opus-5-5"),
    ],
)
def test_a_governed_session_is_judged_the_same_after_the_engine_was_killed(
    stack: HermesStack,
    project: Path,
    provider: str,
    model: str,
    answers: bool,
    named: str,
) -> None:
    with open_gateway(stack, stack.root / "gov.jsonl") as gw:
        sid = create(gw, str(project), provider=provider, model=model)["session_id"]
        first = said(gw, sid, "@@reply one@@")
        assert ("Governed mode runs only on frontier models" in first) is not answers, first
        kill_engine(stack)
    with open_gateway(stack, stack.root / "gov2.jsonl") as gw:
        gw.result("session.resume", {"session_id": sid})
        again = said(gw, sid, "@@reply two@@")
        assert ("Governed mode runs only on frontier models" in again) is not answers, again
        assert ("two" in again) is answers and named in again, again
        assert (
            gw.result("plugin.boopis.describe", {"session_id": sid})["frontier"]["session_model"]["frontier"] is answers
        )
