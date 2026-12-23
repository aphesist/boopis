from __future__ import annotations

import json
import os
import secrets
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ..util.log import get_logger

_log = get_logger("control")

FILE = "control.json"
RULE_PREFIX = "boopis:control:"
TTL_S = 45.0
MIN_TTL_S = 5.0
MAX_TTL_S = 120.0
MAX_BYTES = 1024


@dataclass(frozen=True, slots=True)
class Hold:
    since: float
    until: float
    unreadable: bool = False


def path(home: Path) -> Path:
    return home / "boopis" / FILE


def read(home: Path, now: float | None = None) -> Hold | None:
    file = path(home)
    when = time.time() if now is None else now
    try:
        raw = file.read_bytes()
    except FileNotFoundError:
        return None
    except OSError:
        return Hold(since=when, until=float("inf"), unreadable=True)
    try:
        doc = json.loads(raw[: MAX_BYTES + 1].decode("utf-8")) if len(raw) <= MAX_BYTES else None
    except (ValueError, UnicodeDecodeError):
        doc = None
    if not isinstance(doc, dict) or not isinstance(doc.get("held"), bool):  # pyright: ignore[reportUnknownMemberType]
        return Hold(since=when, until=float("inf"), unreadable=True)
    if not doc["held"]:
        return None
    since, until = doc.get("since"), doc.get("until")  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    ok = all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in (since, until))
    if not ok:
        return Hold(since=when, until=float("inf"), unreadable=True)
    return Hold(float(since), float(until)) if float(until) > when else None  # pyright: ignore[reportArgumentType]


def write(home: Path, held: bool, ttl_s: float = TTL_S, now: float | None = None) -> Hold | None:
    when = time.time() if now is None else now
    previous = read(home, when)
    since = previous.since if previous is not None and not previous.unreadable else when
    doc: dict[str, Any] = {"v": 1, "held": held}
    if held:
        doc.update(since=since, until=when + max(MIN_TTL_S, min(ttl_s, MAX_TTL_S)))
    file = path(home)
    file.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=file.parent, prefix=".control-")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(json.dumps(doc, separators=(",", ":")).encode())
            handle.flush()
            os.fsync(handle.fileno())
        Path(tmp).replace(file)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return Hold(since, doc["until"]) if held else None


def message(bot: str) -> str:
    return (
        f"{bot} is paused: a person is in control of its screen. This step waits and goes ahead when they hand control "
        "back. Do not try another tool and do not end the task; wait."
    )


def refusal(bot: str) -> str:
    return (
        f"{bot} is paused: a person is in control of its screen. This step did not run; "
        "try it again after they hand control back."
    )


def rule_key() -> str:
    return RULE_PREFIX + secrets.token_hex(8)
