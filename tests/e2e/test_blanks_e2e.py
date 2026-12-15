"""``leave_blank`` through a real, unmodified Hermes gateway and the fake model (blanks-inline.md section 11.14): the
call waits inside the turn, the answer is its tool result in the same turn, and the turn ends with one reply."""

from __future__ import annotations

import json
import subprocess
import sys
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fake_model_server import FakeModelServer
from hx_ws_client import GatewayClient
from stack import HermesInstall, HermesStack, run_stack

JsonObject = dict[str, Any]
ASK = {
    "questions": [
        {
            "question": "Which environment should this deploy to?",
            "options": ["staging", "production"],
            "guess": "staging",
        }
    ]
}


@pytest.fixture(scope="module")
def stack(hermes_install: HermesInstall, stack_root: Path, fake_model: FakeModelServer) -> Iterator[HermesStack]:
    yield from run_stack(hermes_install, stack_root / "blanks", fake_model.url, {})


@pytest.fixture(scope="module")
def gateway(stack: HermesStack, stack_root: Path) -> Iterator[GatewayClient]:
    gw = GatewayClient(
        hermes_bin=str(stack.install.hermes), env=stack.env, frames_log=stack_root / "blanks-frames.jsonl"
    )
    gw.connect()
    gw.handshake()
    yield gw
    gw.close()


def session(gw: GatewayClient, cwd: Path) -> str:
    cwd.mkdir(parents=True, exist_ok=True)
    created = gw.result(
        "session.create",
        {
            "source": "gui",
            "cwd": str(cwd),
            "request_id": f"req-{time.time_ns()}",
            "model": "claude-opus-5-5",
            "provider": "main",
            "toolsets": ["boopis", "boopis_blanks"],
            "client": {"name": "boopis-e2e", "version": "0"},
        },
    )
    sid: str = created["session_id"]
    gw.result("plugin.boopis.mode.set", {"session_id": sid, "mode": "ungoverned"})
    return sid


def scripted(fake: FakeModelServer, start: int, marker: str) -> list[Any]:
    """The turn's requests: they offer leave_blank and carry the test's script (a title request does neither)."""
    out = []
    for request in fake.chat_requests()[start:]:
        users = [m for m in request.messages if m.get("role") == "user"]
        if users and marker in json.dumps(users[-1].get("content")) and "leave_blank" in request.tool_names:
            out.append(request)
    return out


def tool_result(request: Any) -> JsonObject:
    found = [m for m in request.messages if m.get("role") == "tool"]
    assert found, "the request holds no tool result"
    parsed: JsonObject = json.loads(found[-1]["content"])
    return parsed


def ledger(stack: HermesStack, sid: str) -> list[JsonObject]:
    path = stack.ledger_dir / f"{sid}.jsonl"
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def test_an_answer_in_time_is_the_tool_result_of_the_same_turn_and_one_reply(
    gateway: GatewayClient, stack: HermesStack, fake_model: FakeModelServer
) -> None:
    sid = session(gateway, stack.workdir / "answered")
    start, events = len(fake_model.chat_requests()), len(gateway.events)
    text = f"Deploy it. @@call leave_blank {json.dumps(ASK)}@@ @@reply Done.@@"
    gateway.result("prompt.submit", {"session_id": sid, "text": text, "submission_id": f"sub-{time.time_ns()}"})
    _, opened = gateway.wait_event(
        lambda e: e.get("type") == "plugin.boopis.blank.opened" and e.get("session_id") == sid, 120, events
    )
    payload = opened["payload"]
    assert payload["guess"] == "staging" and payload["wait_s"] == 60 and payload["deadline"].endswith("Z")
    time.sleep(1)  # the call is waiting now: the turn has not ended
    assert not [
        e for e in gateway.events[events:] if e.get("type") == "message.complete" and e.get("session_id") == sid
    ]
    assert gateway.result(
        "plugin.boopis.blank.fill", {"session_id": sid, "blank_id": payload["blank_id"], "answer": "production"}
    ) == {"delivered": "result"}
    gateway.wait_event(lambda e: e.get("type") == "message.complete" and e.get("session_id") == sid, 120, events)
    time.sleep(1)
    completes = [
        e for e in gateway.events[events:] if e.get("type") == "message.complete" and e.get("session_id") == sid
    ]
    assert len(completes) == 1
    asked = scripted(fake_model, start, "@@reply Done.@@")
    assert len(asked) == 2, [r.messages for r in asked]  # the call, then the answer as its result: one turn
    result = tool_result(asked[1])
    assert result == {"blanks": [{"id": payload["blank_id"], "status": "answered", "answer": "production"}]}
    users = [m for m in asked[1].messages if m.get("role") == "user"]
    assert len(users) == 1  # no message was added to the conversation: the answer came as the tool's result
    events_written = ledger(stack, sid)
    filled = [e["payload"] for e in events_written if e["type"] == "blank.filled"]
    assert len(filled) == 1 and filled[0]["in_time"] is True and filled[0]["delivered"] == "result"
    verified = subprocess.run(
        [sys.executable, "-m", "contraprova.cli", "verify", str(stack.ledger_dir / f"{sid}.jsonl")],
        capture_output=True,
        text=True,
        check=False,
    )
    assert verified.returncode == 0, verified.stderr + verified.stdout


def test_no_answer_goes_on_with_the_guess_in_the_same_turn_and_a_late_equal_answer_sends_nothing(
    gateway: GatewayClient, stack: HermesStack, fake_model: FakeModelServer
) -> None:
    sid = session(gateway, stack.workdir / "lapsed")
    start, events = len(fake_model.chat_requests()), len(gateway.events)
    text = f"Deploy it again. @@call leave_blank {json.dumps(ASK)}@@ @@reply Deployed to staging (assumed).@@"
    gateway.result("prompt.submit", {"session_id": sid, "text": text, "submission_id": f"sub-{time.time_ns()}"})
    gateway.wait_event(lambda e: e.get("type") == "message.complete" and e.get("session_id") == sid, 180, events)
    asked = scripted(fake_model, start, "@@reply Deployed to staging")
    assert len(asked) == 2
    (entry,) = tool_result(asked[1])["blanks"]
    assert entry["status"] == "no_answer_yet" and entry["proceed_with"] == "staging"
    assert entry["note"].startswith("The owner has not answered yet. Go on with your guess (staging)")
    lapsed = gateway.events_of("plugin.boopis.blank.lapsed", sid)
    assert [e["payload"]["reason"] for e in lapsed] == ["timeout"]
    listed = gateway.result("plugin.boopis.blank.list", {"session_id": sid})["blanks"]
    assert [(b["blank_id"], b["state"]) for b in listed] == [(entry["id"], "lapsed")]
    before = len(fake_model.chat_requests())
    same = gateway.result("plugin.boopis.blank.fill", {"session_id": sid, "blank_id": entry["id"], "answer": "staging"})
    assert same == {"delivered": "none", "matches_guess": True}
    time.sleep(2)
    assert len(fake_model.chat_requests()) == before  # the plugin sent nothing to the model by itself
