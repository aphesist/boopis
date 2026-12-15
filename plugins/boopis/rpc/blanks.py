"""``blank.fill`` and ``blank.list`` (docs/PROTOCOL.md section 3, docs/specs/blanks-inline.md sections 4.3 and 5).
The plugin never sends anything to the model by itself: a correction's text is returned for the client to submit."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from ..errors import InvalidParamsError
from ..hooks import runtime
from .checkpoints import session_id_of

MAX_ANSWER = 4000


def blank_fill(params: Mapping[str, Any], *, session_id: str | None = None, **_: Any) -> dict[str, Any]:
    from ..blanks.service import service

    sid = session_id_of(params, session_id)
    blank_id, answer = params.get("blank_id"), params.get("answer")
    if not isinstance(blank_id, str) or not blank_id:
        raise InvalidParamsError("blank_id is required")
    if not isinstance(answer, str) or not answer.strip():
        raise InvalidParamsError("answer must be a non-empty string")
    if len(answer) > MAX_ANSWER:
        raise InvalidParamsError(f"answer is longer than {MAX_ANSWER} characters")
    return service(runtime()).fill(sid, blank_id, answer.strip())


def blank_list(params: Mapping[str, Any], *, session_id: str | None = None, **_: Any) -> dict[str, Any]:
    from ..blanks.service import service

    return {"blanks": service(runtime()).listing(session_id_of(params, session_id))}
