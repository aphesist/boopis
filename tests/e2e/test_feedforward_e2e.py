"""Feedforward on a real, unmodified engine with the fake model (ADR-0064): a draft read by the reader the plugin picks,
its cost in the aside ledger, then the readings committed and carried into the next turn, with ``feedforward.set``."""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fake_model_server import FakeModelServer, text_of
from hx_ws_client import GatewayClient
from stack import AUX_MODEL, SIDE_PROVIDER, HermesInstall, HermesStack, open_gateway, run_stack, verify_ledger

JsonObject = dict[str, Any]
# USD per Mtok: the side model is the cheaper one, so it is the reader
RATES = {"claude-opus-5-5": {"input": 5.0, "output": 25.0}, AUX_MODEL: {"input": 1.0, "output": 5.0}}
PRICES = {f"{p}/{m}": r for p in ("custom", "main", SIDE_PROVIDER) for m, r in RATES.items()}
DRAFT = "refactor the billing helpers and ship it today"
PLAIN_MODEL = "e2e-plain-mini"  # a model with no price, as a subscription's or a program's are before any catalogue
# What the reader model answers (the fake model's script for drafts): one mark, one assumption, a level.
READING = {
    "marks": [
        {
            "id": "m1",
            "text": "ship it",
            "occurrence": 1,
            "kind": "ambiguous",
            "reading": "When done",
            "question": "What does ship it mean here?",
            "options": [
                {"value": "pr", "label": "open a pull request", "desc": "You review it"},
                {"value": "push", "label": "push to main", "desc": "No review"},
            ],
            "guess": "pr",
            "confidence": 0.6,
            "free": True,
        }
    ],
    "assumptions": [{"id": "a1", "text": "the helpers in billing/"}],
    "level": {"value": 1, "why": "a refactor across one module"},
}


@pytest.fixture(scope="module")
def fake_model() -> Iterator[FakeModelServer]:
    script = {"<draft id=": ("reply " + json.dumps(READING),)}
    with FakeModelServer(scripts={AUX_MODEL: script, PLAIN_MODEL: script}) as server:
        yield server


@pytest.fixture(scope="module")
def stack(hermes_install: HermesInstall, stack_root: Path, fake_model: FakeModelServer) -> Iterator[HermesStack]:
    yield from run_stack(hermes_install, stack_root, fake_model.url, {"prices": {"overrides": PRICES}})


@pytest.fixture(scope="module")
def gateway(stack: HermesStack, stack_root: Path) -> Iterator[GatewayClient]:
    with open_gateway(stack, stack_root / "frames.jsonl") as gw:
        # the models the person can use, as the desktop sets them: the reader is the cheapest of the answering provider
        gw.result(
            "plugin.boopis.dispatch.roster",
            {"models": [{"provider": SIDE_PROVIDER, "model": m} for m in ("claude-opus-5-5", AUX_MODEL)]},
        )
        yield gw


def ledger(path: Path) -> list[JsonObject]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def test_a_draft_is_read_by_the_cheapest_model_of_the_answering_provider(
    gateway: GatewayClient, stack: HermesStack, fake_model: FakeModelServer
) -> None:
    assert "feedforward" in gateway.result("plugin.boopis.describe", {})["capabilities"]
    before = len(fake_model.chat_requests())
    got = gateway.result(
        "plugin.boopis.feedforward.read",
        {
            "draft_id": "d1",
            "rev": 1,
            "draft": DRAFT,
            "cursor": len(DRAFT),
            "context": {"answering": {"provider": SIDE_PROVIDER, "model": "claude-opus-5-5"}, "governed": False},
        },
    )
    assert got.get("skipped") is None, got
    assert (got["rev"], got["stale"], got["cached"]) == (1, False, False)
    assert got["route"] == {"provider": SIDE_PROVIDER, "model": AUX_MODEL}
    assert [(m["id"], m["at"], m["text"], m["guess"], m["free"]) for m in got["marks"]] == [
        ("m1", DRAFT.index("ship it"), "ship it", "pr", True)
    ]
    assert [a["text"] for a in got["assumptions"]] == ["the helpers in billing/"]
    assert got["level"] == {"value": 1, "why": "a refactor across one module"}
    asked = [r for r in fake_model.chat_requests()[before:] if r.body.get("model") == AUX_MODEL]
    assert len(asked) == 1, "one model call for one read"
    said = " ".join(text_of(m.get("content")) for m in asked[0].body.get("messages") or [])
    assert DRAFT in said and "<draft id=" in said

    # the same draft again is the cache: no model call, no usage
    again = gateway.result(
        "plugin.boopis.feedforward.read",
        {
            "draft_id": "d1",
            "rev": 2,
            "draft": DRAFT,
            "cursor": len(DRAFT),
            "context": {"answering": {"provider": SIDE_PROVIDER, "model": "claude-opus-5-5"}, "governed": False},
        },
    )
    assert again["cached"] is True
    assert len([r for r in fake_model.chat_requests()[before:] if r.body.get("model") == AUX_MODEL]) == 1

    # no session yet: the cost is in this month's aside ledger, which contraprova verifies
    aside = stack.ledger_dir / ("aside-" + time.strftime("%Y-%m", time.gmtime()) + ".jsonl")
    assert aside.exists()
    events = ledger(aside)
    assert events[0]["type"] == "session.opened"
    used = [e["payload"] for e in events if e["type"] == "usage.recorded"]
    assert [(u["purpose"], u["role"], u["model"]) for u in used] == [("feedforward", "auxiliary", AUX_MODEL)]
    checked = verify_ledger(aside)
    assert checked.returncode == 0, checked.stderr


def test_the_readings_travel_with_the_next_turn_and_are_written_to_the_ledger(
    gateway: GatewayClient, stack: HermesStack, fake_model: FakeModelServer
) -> None:
    created = gateway.result(
        "session.create",
        {
            "source": "gui",
            "cwd": str(stack.workdir),
            "request_id": f"req-{time.time_ns()}",
            "model": "claude-opus-5-5",
            "provider": "main",
            "toolsets": ["file"],
            "client": {"name": "boopis-e2e", "version": "0"},
        },
    )
    sid: str = created["session_id"]
    gateway.result("plugin.boopis.mode.set", {"session_id": sid, "mode": "ungoverned"})  # a custom endpoint: ungoverned
    armed = gateway.result(
        "plugin.boopis.feedforward.commit",
        {
            "session_id": sid,
            "draft_id": "d2",
            "text": DRAFT,
            "readings": [
                {"id": "m1", "text": "ship it", "kind": "ambiguous", "reading": "When done", "value": "push",
                 "label": "push to main", "source": "user"},
            ],
            "assumptions": [{"id": "a1", "text": "the helpers in billing/"}],
        },
    )  # fmt: skip
    assert armed == {"armed": True}
    before = len(fake_model.chat_requests())
    start = len(gateway.events)
    gateway.result("prompt.submit", {"session_id": sid, "text": DRAFT + " @@reply done@@", "submission_id": "s1"})
    gateway.wait_event(lambda e: e.get("type") == "message.complete" and e.get("session_id") == sid, 90, start)

    turn = [r for r in fake_model.chat_requests()[before:] if r.body.get("model") == "claude-opus-5-5"]
    assert turn, "the turn reached the model"
    users = [text_of(m.get("content")) for m in turn[0].body.get("messages") or [] if m.get("role") == "user"]
    last = users[-1]
    assert DRAFT in last
    assert '<boopis-readings v="1">' in last
    assert "push to main" in last and "the helpers in billing/" in last

    path = stack.ledger_dir / f"{sid}.jsonl"
    events = ledger(path)
    sets = [e["payload"] for e in events if e["type"] == "feedforward.set"]
    # one per reading that travelled; the free text goes through the ledger's redactor (withheld where there is none)
    assert [(s["source"], s["draft_id"]) for s in sets] == [("user", "d2"), ("model", "d2")]
    assert all(s["turn_id"] for s in sets)
    checked = verify_ledger(path)
    assert checked.returncode == 0, checked.stderr


def test_a_provider_whose_models_have_no_price_still_reads_with_the_first_in_the_roster(
    gateway: GatewayClient, stack: HermesStack, fake_model: FakeModelServer
) -> None:
    gateway.result("plugin.boopis.dispatch.roster", {"models": [{"provider": SIDE_PROVIDER, "model": PLAIN_MODEL}]})
    before = len(fake_model.chat_requests())
    draft = DRAFT + " please"
    got = gateway.result(
        "plugin.boopis.feedforward.read",
        {
            "draft_id": "d3",
            "rev": 1,
            "draft": draft,
            "cursor": len(draft),
            "context": {"answering": {"provider": SIDE_PROVIDER, "model": "claude-opus-5-5"}, "governed": False},
        },
    )
    assert got.get("skipped") is None, got
    assert got["route"] == {"provider": SIDE_PROVIDER, "model": PLAIN_MODEL}
    assert [m["text"] for m in got["marks"]] == ["ship it"]
    asked = [r for r in fake_model.chat_requests()[before:] if r.body.get("model") == PLAIN_MODEL]
    assert asked, "the plain model read it"
    aside = stack.ledger_dir / ("aside-" + time.strftime("%Y-%m", time.gmtime()) + ".jsonl")
    used = [e["payload"] for e in ledger(aside) if e["type"] == "usage.recorded"]
    assert used[-1]["model"] == PLAIN_MODEL  # its tokens are on the ledger, unpriced, never as free
    assert verify_ledger(aside).returncode == 0
