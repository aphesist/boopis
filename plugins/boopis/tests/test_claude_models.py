from __future__ import annotations

import json
from pathlib import Path

import pytest
from boopis.governance import frontier, roster
from boopis.governance.ladder import default_ladder

ROOT = Path(__file__).resolve().parents[3]
DATA = json.loads((ROOT / "apps" / "shared" / "data" / "claude-models.json").read_text("utf-8"))
SUB = "claude-subscription-directsdk-experimental"


def test_the_default_ladder_is_the_data_files() -> None:
    (tier,) = default_ladder().tiers
    assert (tier.name, tier.model.id) == (DATA["api_key_default"]["tier"], DATA["api_key_default"]["model"])


def test_an_alias_is_answered_today_by_its_one_model() -> None:
    assert roster.answered_by(SUB, "opus", SUB, "claude-opus-5-5[1m]")
    for got in ("claude-opus-5-4[1m]", "claude-opus-5-6[1m]", "claude-sonnet-5-5[1m]"):
        assert not roster.answered_by(SUB, "opus", SUB, got), got


def test_when_the_alias_moves_up_its_older_model_still_answers_for_it(monkeypatch: pytest.MonkeyPatch) -> None:
    def moved(_provider: str, model: str) -> str:
        return "claude-opus-5-6" if model == "opus" else model

    monkeypatch.setattr(frontier, "resolve_alias", moved)
    assert roster.answered_by(SUB, "opus", SUB, "claude-opus-5-5[1m]")
    for got in ("claude-opus-5-4[1m]", "claude-opus-5-7[1m]", "claude-sonnet-5-5[1m]", "opus-large"):
        assert not roster.answered_by(SUB, "opus", SUB, got), got
    assert not roster.answered_by(SUB, "claude-opus-5-6", SUB, "claude-opus-5-5")
    assert not roster.answered_by(SUB, "opus", "anthropic", "claude-opus-5-5")
