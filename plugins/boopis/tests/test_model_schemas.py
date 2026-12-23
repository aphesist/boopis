from __future__ import annotations

from typing import Any

import pytest

UNSUPPORTED = {
    "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
    "minLength", "maxLength", "minItems", "maxItems", "uniqueItems", "nullable",
}  # fmt: skip


def keywords(node: Any) -> set[str]:
    if isinstance(node, dict):
        return set(node).union(*(keywords(v) for v in node.values()))
    return set().union(*(keywords(v) for v in node)) if isinstance(node, list) else set()


def test_no_schema_a_model_gets_uses_a_keyword_structured_outputs_lack() -> None:
    from boopis.bots.interview import NEXT_SCHEMA, WRITE_SCHEMA
    from boopis.feedforward.read import SCHEMA as READING
    from boopis.rules.kinds import schema
    from boopis.rules.reviewer import SCHEMA as VERDICTS

    for body in (NEXT_SCHEMA, WRITE_SCHEMA, READING, VERDICTS, schema(("a", "b"))):
        assert not keywords(body) & UNSUPPORTED


CARD = {"ack": "Great.", "ask": "Which one?", "choices": ["one", "two", "three"]}


@pytest.mark.parametrize(
    "bad",
    [
        {"ack": "x" * 121},
        {"ask": "x" * 120 + "?"},
        {"choices": ["one", "two"]},
        {"choices": ["one", "two", "three", "four", "five"]},
        {"choices": ["one", "two", "x" * 49]},
    ],
)
def test_the_interview_parser_holds_each_limit_of_a_card(bad: dict[str, Any]) -> None:
    from boopis.bots.interview import InterviewFailure, parse_next

    assert parse_next(CARD) == CARD
    with pytest.raises(InterviewFailure):
        parse_next(CARD | bad)


@pytest.mark.parametrize("bad", [{"description": "x" * 73}, {"instructions": "x" * 4001}])
def test_the_interview_parser_holds_each_limit_of_the_written_bot(bad: dict[str, str]) -> None:
    from boopis.bots.interview import InterviewFailure, parse_written

    with pytest.raises(InterviewFailure):
        parse_written({"description": "Edits posts", "instructions": "You edit."} | bad)


def test_the_reviewers_reason_is_cut_to_its_limit() -> None:
    from boopis.rules.reviewer import parse_reply

    got = parse_reply({"verdicts": [{"id": "r", "applies": True, "why": "x" * 500}]}, ["r"])
    assert len(got.why["r"]) == 160


@pytest.mark.parametrize("bad", [{"occurrence": 0}, {"confidence": -0.1}, {"confidence": 1.1}])
def test_the_reader_holds_each_limit_of_a_mark(bad: dict[str, Any]) -> None:
    from boopis.feedforward.read import ReadFailure, parse_reply, parse_request

    request = parse_request({"rev": 1, "draft_id": "d", "draft": "fix it", "cursor": 6, "context": {}}, session_id="s")
    mark = {
        "id": "m", "text": "fix", "occurrence": 1, "kind": "ambiguous", "reading": "r", "question": "q",
        "options": [], "guess": "g", "confidence": 0.5, "free": True,
    }  # fmt: skip
    level = {"value": 0, "why": ""}
    assert parse_reply({"marks": [mark], "assumptions": [], "level": level}, request)["marks"]
    with pytest.raises(ReadFailure):
        parse_reply({"marks": [mark | bad], "assumptions": [], "level": level}, request)
