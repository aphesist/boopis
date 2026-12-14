"""How a bot asks for the person: the words the app also holds, and the skill only a bot with a screen gets."""

from __future__ import annotations

from pathlib import Path

import pytest
from boopis.bots import engine_config
from boopis.bots.service import BotService
from boopis.control import guide

from .test_bots import hermes, make_profile, root, svc  # noqa: F401 - the fixtures of the bots' tests


def test_the_words_the_app_holds_the_same(tmp_path: Path) -> None:
    # apps/desktop/ui/src/host/live/bot-ask.ts: the same two choices and the same two sentences
    assert guide.CHOICES == ("Take over", "Skip")
    assert guide.DONE == "The person is done with your computer and handed it back. Carry on."
    assert (
        guide.STEER == "The person is in control of your computer. Your next steps will wait until they hand it back."
    )


def test_the_skill_names_the_pair_and_is_one_short_paragraph() -> None:
    assert "`Take over` and `Skip`" in guide.TEXT and "clarify" in guide.TEXT
    body = guide.TEXT.split("# Asking the person to use your screen\n", 1)[1].strip()
    assert "\n\n" not in body and len(body) < 600


def test_install_is_once_and_leaves_a_file_it_did_not_write(tmp_path: Path) -> None:
    assert guide.install(tmp_path) is True and guide.install(tmp_path) is False
    target = tmp_path / "skills" / guide.NAME / "SKILL.md"
    assert guide.installed_version(target) == guide.VERSION
    target.write_text("mine\n")
    assert guide.install(tmp_path) is False and guide.remove(tmp_path) is False and target.read_text() == "mine\n"


def test_only_a_bot_in_a_container_gets_it_and_loses_it_when_it_leaves(
    root: Path,  # noqa: F811
    svc: BotService,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    path = make_profile(root, "atlas")
    target = path / "skills" / guide.NAME / "SKILL.md"
    where = ["local"]
    monkeypatch.setattr(engine_config, "backend_of", lambda _p: where[0])
    assert "screen_skill" not in svc.guide("atlas") and not target.exists()
    where[0] = "docker"
    assert svc.guide("atlas")["screen_skill"] == {"skill": guide.NAME, "written": True} and target.exists()
    where[0] = "ssh"
    assert svc.guide("atlas")["screen_skill"] == {"skill": guide.NAME, "removed": True} and not target.exists()
