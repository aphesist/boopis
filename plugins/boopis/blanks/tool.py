"""The ``leave_blank`` tool, in toolset ``boopis_blanks``: ask the owner with a guess, wait a while, then go on.
The handler returns a JSON string and never raises; the policy decides first who may ask (bots and workers may not)."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from typing import Any

from ..errors import BoopisError
from ..util.ids import uuid7
from .service import Question, service

TOOL = "leave_blank"
TOOLSET = "boopis_blanks"
LIMITS = {"questions": 4, "question": 300, "options": 4, "option": 120, "guess": 200, "depends": 200}


def digest(args: Any) -> str:
    """The arguments' canonical hash, which ties the engine's tool call id (``pre_tool_call``) to the handler's call."""
    text = json.dumps(args if args is not None else {}, sort_keys=True, ensure_ascii=False, default=repr)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _text(value: Any, what: str, limit: int, *, required: bool = True) -> str:
    if value is None and not required:
        return ""
    if not isinstance(value, str) or (required and not value.strip()):
        raise ValueError(f"{what} must be a non-empty string")
    if len(value) > limit:
        raise ValueError(f"{what} is longer than {limit} characters")
    return value.strip()


def questions_of(args: Mapping[str, Any]) -> list[Question]:
    """The call's questions, checked against the schema's limits (the engine checks types; the plugin checks again)."""
    raw = args.get("questions")
    if not isinstance(raw, list) or not 1 <= len(raw) <= LIMITS["questions"]:
        raise ValueError(f"questions must be a list of 1 to {LIMITS['questions']} questions")
    out: list[Question] = []
    for item in raw:
        if not isinstance(item, Mapping):
            raise ValueError("each question must be an object")
        options = item.get("options") or []
        if not isinstance(options, list) or len(options) > LIMITS["options"]:
            raise ValueError(f"options must be a list of at most {LIMITS['options']} strings")
        out.append(
            Question(
                blank_id="b_" + uuid7(),
                question=_text(item.get("question"), "question", LIMITS["question"]),
                options=tuple(_text(o, "an option", LIMITS["option"]) for o in options),
                guess=_text(item.get("guess"), "guess", LIMITS["guess"]),
                depends=_text(item.get("depends"), "depends", LIMITS["depends"], required=False),
            )
        )
    return out


def leave_blank_handler(args: Mapping[str, Any], **kw: Any) -> str:
    from .. import policy
    from ..hooks import runtime

    try:
        rt = runtime()
        sid = str(kw.get("session_id") or "")
        if not sid:
            return json.dumps({"error": "leave_blank needs a session", "code": "hx.config.invalid"})
        caller = rt.caller(sid)
        decision = policy.check(policy.ToolCall(TOOL, dict(args), sid), rt.policy_for(caller))
        if decision.kind == "block":  # the hook refused it already; a handler reached any other way refuses too
            return json.dumps({"error": decision.message, "code": "hx.policy.denied"})
        try:
            questions = questions_of(args)
        except ValueError as exc:
            return json.dumps({"error": str(exc), "code": "hx.invalid_params"})
        results = service(rt).ask(caller, questions, via="tool", digest=digest(args))
        return json.dumps({"blanks": results}, ensure_ascii=False)
    except BoopisError as exc:
        return json.dumps({"error": exc.message, "code": exc.code})
    except Exception as exc:  # noqa: BLE001 - a tool handler never raises into the engine
        return json.dumps({"error": f"leave_blank failed: {type(exc).__name__}", "code": "hx.internal_error"})
