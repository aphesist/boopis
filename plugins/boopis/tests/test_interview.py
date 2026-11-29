"""A new bot's interview (bots/interview.py): the side calls through the engine's plugin LLM API (a fake facade here),
their strict shapes, and the failures the app falls back on."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import pytest
from boopis.bots import interview
from boopis.errors import InvalidParamsError

ANSWERS = [{"q": "What should I help with most?", "a": "Writing and drafting"}]


@dataclass
class Reply:
    parsed: Any


@dataclass
class FakeLlm:
    reply: Any = None
    raises: Exception | None = None
    calls: list[dict[str, Any]] = field(default_factory=list)

    def __call__(self, **kw: Any) -> Reply:
        self.calls.append(kw)
        if self.raises is not None:
            raise self.raises
        return Reply(self.reply)


GOOD_NEXT = {
    "ack": "Great, writing it is.",
    "ask": "What kind of writing do you do most?",
    "choices": ["Blog posts", "Emails", "Docs"],
}


def test_next_asks_the_interview_task_with_the_answers_as_data() -> None:
    llm = FakeLlm(GOOD_NEXT)
    got = interview.handle(llm, {"step": "next", "name": "Pip", "answers": ANSWERS, "want": "narrow"})
    assert got == {"ok": True, **GOOD_NEXT}
    call = llm.calls[0]
    assert (call["task"], call["purpose"], call["timeout"]) == ("boopis_interview", "interview", 8.0)
    assert "Writing and drafting" in call["input"][0]["text"] and "<answers id=" in call["input"][0]["text"]
    assert "Writing and drafting" not in call["system_prompt"] and "Pip" in call["system_prompt"]


@pytest.mark.parametrize(
    "reply",
    [
        None,
        "text",
        {**GOOD_NEXT, "extra": 1},
        {**GOOD_NEXT, "ask": "Tell me more"},
        {**GOOD_NEXT, "ack": ""},
        {**GOOD_NEXT, "choices": ["One", "Two"]},
        {**GOOD_NEXT, "choices": ["One", "Two", "Three", "Four", "Five"]},
        {**GOOD_NEXT, "choices": ["One", "Two", "Something else"]},
        {**GOOD_NEXT, "choices": ["One", "one", "Two"]},
        {**GOOD_NEXT, "choices": ["One", "Two", "x" * 49]},
        {**GOOD_NEXT, "choices": ["One", "Two", 3]},
    ],
)
def test_a_reply_out_of_shape_is_a_failure_the_app_falls_back_on(reply: Any) -> None:
    got = interview.handle(FakeLlm(reply), {"step": "next", "name": "Pip", "answers": ANSWERS})
    assert got["ok"] is False and got["reason"]


def test_a_timeout_or_an_error_or_no_model_access_is_a_failure() -> None:
    assert interview.handle(FakeLlm(raises=TimeoutError()), {"step": "next", "name": "Pip", "answers": ANSWERS}) == {
        "ok": False,
        "reason": "timed out",
    }
    assert interview.handle(
        FakeLlm(raises=RuntimeError("boom")), {"step": "next", "name": "Pip", "answers": ANSWERS}
    ) == {"ok": False, "reason": "failed"}
    assert interview.handle(None, {"step": "write", "name": "Pip", "answers": ANSWERS}) == {
        "ok": False,
        "reason": "no model access",
    }


def test_write_gives_a_description_of_eight_words_at_most_and_the_instructions() -> None:
    llm = FakeLlm({"description": "Drafts and edits your blog posts.", "instructions": "You help with writing.\n"})
    got = interview.handle(llm, {"step": "write", "name": "Pip", "answers": ANSWERS})
    assert got == {
        "ok": True,
        "description": "Drafts and edits your blog posts",
        "instructions": "You help with writing.",
    }
    assert llm.calls[0]["timeout"] == interview.WRITE_TIMEOUT_S
    long = FakeLlm({"description": "one two three four five six seven eight nine", "instructions": "You help."})
    assert interview.handle(long, {"step": "write", "name": "Pip", "answers": ANSWERS})["ok"] is False
    empty = FakeLlm({"description": "Writes", "instructions": "  "})
    assert interview.handle(empty, {"step": "write", "name": "Pip", "answers": ANSWERS})["ok"] is False


@pytest.mark.parametrize(
    "params",
    [
        {"step": "ask", "name": "Pip", "answers": ANSWERS},
        {"step": "next", "name": "", "answers": ANSWERS},
        {"step": "next", "name": "Pip", "answers": []},
        {"step": "next", "name": "Pip", "answers": ANSWERS * 4},
        {"step": "next", "name": "Pip", "answers": [{"q": "x"}]},
        {"step": "next", "name": "Pip", "answers": [{"q": "x", "a": "y" * 401}]},
        {"step": "next", "name": "Pip", "answers": ANSWERS, "want": "more"},
    ],
)
def test_bad_params_are_refused(params: dict[str, Any]) -> None:
    with pytest.raises(InvalidParamsError):
        interview.handle(FakeLlm(GOOD_NEXT), params)
