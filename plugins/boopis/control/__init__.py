"""Take over: while the person drives a bot's screen, the bot waits at its next tool call (spec
``docs/specs/bots-computer.md`` 2b, ADR-0067).

**What holds.** The host writes ``<bot home>/boopis/control.json`` through ``plugin.boopis.control.set`` (``rpc.py``)
and renews it while the person is in control. Every ``pre_tool_call`` of that bot, a delegated worker's included, reads
it. While it holds, the call is not refused and not run: it is held at the engine's own approval gate (the ``approve``
directive, as a run cap's pause is), so the bot loses no turn and spends nothing while it waits. A refusal would end
the wait at once, the model would try another tool and be refused again, and every try is a model request that costs.

**What the engine does with a held call** (v0.23.2, read, not run): the plugin's callback itself is bounded by
``plugins.hook_callback_timeout`` (30 s) and a timeout there blocks the call, so the callback cannot wait; it answers
at once and the wait is the gate's, up to ``approvals.timeout`` (300 s by default). When that runs out the gate
**denies** ("Silence is not consent"): the call still does not run, the model reads the refusal, and its next tool
call is held again, because this file still says so. A hold is therefore renewed by being asked again, never lapsed.
The gate answers an approving choice from the person's window: the host's "I'm done" ends the hold and the window
answers the waiting cards (once), so the held call goes ahead.

**The rule key is new for every card**, so an "always" or "session" answer on one card cannot let a later call
through, and a card the engine skips (``approvals.mode: off``, yolo) is the one case the gate cannot hold, which
``policy.protections`` (H7) already refuses a bot's session for.

**The file is the whole state, and it expires.** ``until`` is a time, the host renews it every few seconds, and a host
that is gone (the app quit, crashed, its window closed without a word) stops renewing, so the hold ends by itself
within ``TTL_S``: nobody is in control of a screen the person has left. A file that cannot be read fails closed (held)
until the host writes it again. The file is in the bot's home, which a bot in a container cannot see.
"""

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
#: how long a write holds without being renewed; the host renews well inside it (every 10 s)
TTL_S = 45.0
MIN_TTL_S = 5.0
MAX_TTL_S = 120.0
MAX_BYTES = 1024


@dataclass(frozen=True, slots=True)
class Hold:
    """The person has this bot's screen until ``until`` (epoch seconds), unless renewed."""

    since: float
    until: float
    unreadable: bool = False


def path(home: Path) -> Path:
    return home / "boopis" / FILE


def read(home: Path, now: float | None = None) -> Hold | None:
    """The hold on the bot whose home this is, None when nothing holds. Never raises: a file that is there and cannot be
    read, or says something this version does not know, is a hold (fail closed) until the host writes it again."""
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
    """Hold the bot (``held``) for ``ttl_s`` seconds more, or release it. Atomic: the hook never reads half a file."""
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
    """What the card reads, and what the model reads if the gate times out: paused, why, and not to give up."""
    return (
        f"{bot} is paused: a person is in control of its screen. This step waits and goes ahead when they hand control "
        "back. Do not try another tool and do not end the task; wait."
    )


def rule_key() -> str:
    """A key no earlier answer can match (an "always" on one card does not carry to the next)."""
    return RULE_PREFIX + secrets.token_hex(8)
