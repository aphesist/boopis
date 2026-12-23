from __future__ import annotations

import json
import re
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ..policy.types import ToolCall
from .park import PARKED, args_sha256

TTL_S = 600.0
_ID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


@dataclass(frozen=True, slots=True)
class Grant:
    parked_id: str
    tool: str
    args_sha256: str
    until: float


_lock = threading.Lock()
_grants: dict[str, Grant] = {}


def parked_step(root: Path, parked_id: str) -> dict[str, Any] | None:
    if not _ID.match(parked_id):
        return None
    try:
        doc = json.loads(root.joinpath(*PARKED, f"{parked_id}.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return doc if isinstance(doc, dict) else None  # pyright: ignore[reportUnknownVariableType]


def install(session_id: str, step: dict[str, Any], now: float | None = None) -> None:
    at = time.monotonic() if now is None else now
    grant = Grant(str(step.get("id", "")), str(step.get("tool", "")), str(step.get("args_sha256", "")), at + TTL_S)
    with _lock:
        for sid in [s for s, g in _grants.items() if g.until <= at]:
            del _grants[sid]
        _grants[session_id] = grant


def consume(call: ToolCall, now: float | None = None) -> str | None:
    at = time.monotonic() if now is None else now
    with _lock:
        grant = _grants.get(call.session_id or "")
        if grant is None:
            return None
        if grant.until <= at:
            del _grants[call.session_id or ""]
            return None
        if call.tool != grant.tool or args_sha256(dict(call.args)) != grant.args_sha256:
            return None
        del _grants[call.session_id or ""]
        return grant.parked_id


def clear() -> None:
    with _lock:
        _grants.clear()
