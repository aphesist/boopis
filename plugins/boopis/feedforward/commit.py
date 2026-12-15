"""How the readings travel with the message (``docs/specs/feedforward.md`` section 7).

``plugin.boopis.feedforward.commit {session_id, draft_id, text, readings, assumptions}`` arms the session's next user
turn, the pattern of ``mode.once`` (ADR-0036): one pending commit per session, replaced by a newer one, lapsing
``commit.ttl_s`` unused. ``pre_llm_call`` of a turn that is not a worker's gives the ``<boopis-readings v="1">`` block
as context when the turn's ``user_message`` contains the committed text (whitespace-normalised: attachments may add
lines around it). The block goes into the user message, never the system prompt (prompt caching, invariant 4), and is
deterministic: the fixed first line (``HEAD``), one line per item, the fixed last line (``FOOT``):

    - "refactor": rewrite (chosen)
    - "ship it" (When done): Draft a PR (assumed)
    - Tests: the project's gate command (assumed)

Marks in the order given (the composer's text order), then assumptions; each text one line, a double quote as a single
one, angle brackets as single guillemets, cut at ``item_max_chars`` with an ellipsis; ``(When done)`` is the reading's
name, left out for "Read as"; at most ``items_max`` lines and ``block_max_chars`` in all (an item past it is left out,
never cut mid-line).

One ledger ``feedforward.set`` per item that travelled (``turn_id``, ``decision``, ``value``, ``source`` ``user`` or
``model``, and ``draft_id``). A commit that lapsed tells the session ``feedforward.unused {draft_id}``, and the UI says
the message was not read by the agent."""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, cast

from ..errors import InvalidParamsError
from ..util.log import get_logger
from .data import load

if TYPE_CHECKING:
    from ..session import Runtime, SessionState

_log = get_logger("feedforward")
OPEN = '<boopis-readings v="1">'
CLOSE = "</boopis-readings>"
HEAD = (
    "The person read their own message with you before sending it. "
    "Take these as their instructions for this message only."
)
FOOT = (
    '"chosen" is the person\'s own pick. "assumed" is what they saw and sent without changing; '
    "follow it, and say so if it turns out wrong."
)
UNUSED = "feedforward.unused"


@dataclass(frozen=True, slots=True)
class Item:
    """One reading that travels: a mark's (``text``, ``reading``, ``label``) or an assumption (``text`` only)."""

    text: str
    label: str = ""
    reading: str = ""
    source: str = "model"  # user: the person's pick; model: a guess or an assumption left as it was
    assumption: bool = False


@dataclass
class Commit:
    session_id: str
    draft_id: str
    text: str
    items: tuple[Item, ...]
    block: str
    at: float


def one_line(value: str, limit: int) -> str:
    s = " ".join(value.split()).replace('"', "'").replace("<", "\u2039").replace(">", "\u203a")
    return s if len(s) <= limit else s[: limit - 1] + "…"


def item_line(item: Item, limit: int) -> str:
    if item.assumption:
        return f"- {one_line(item.text, limit)} (assumed)"
    said = "chosen" if item.source == "user" else "assumed"
    reading = one_line(item.reading, limit)
    name = "" if not reading or reading.lower() == "read as" else f" ({reading})"
    return f'- "{one_line(item.text, limit)}"{name}: {one_line(item.label, limit)} ({said})'


def block(items: tuple[Item, ...]) -> str:
    """The ``<boopis-readings>`` block, or ``""`` when nothing travels."""
    t = load()["commit"]
    limit, cap, most = int(t["item_max_chars"]), int(t["block_max_chars"]), int(t["items_max"])
    fixed = len(OPEN) + len(HEAD) + len(FOOT) + len(CLOSE) + 4  # the four newlines around the items
    lines: list[str] = []
    used = fixed
    for item in items:
        if len(lines) >= most:
            break
        line = item_line(item, limit)
        if used + len(line) + 1 > cap:
            break
        lines.append(line)
        used += len(line) + 1
    if not lines:
        return ""
    return "\n".join([OPEN, HEAD, *lines, FOOT, CLOSE])


def normalised(text: str) -> str:
    return " ".join(text.split())


def parse_items(params: Mapping[str, Any]) -> tuple[Item, ...]:
    t = load()["commit"]
    limit = int(t["item_max_chars"]) * 4  # cut for the block later; this only bounds what is held
    readings, assumptions = params.get("readings") or [], params.get("assumptions") or []
    if not isinstance(readings, list) or not isinstance(assumptions, list):
        raise InvalidParamsError("readings and assumptions must be lists")
    items: list[Item] = []
    for raw in cast("list[Any]", readings)[: int(t["readings_max"])]:
        if not isinstance(raw, Mapping):
            raise InvalidParamsError("each reading is an object")
        r = cast("Mapping[str, Any]", raw)
        text, label, source = r.get("text"), r.get("label") or r.get("value"), r.get("source")
        if not isinstance(text, str) or not text.strip() or not isinstance(label, str) or not label.strip():
            raise InvalidParamsError("a reading needs its text and its label")
        if source not in ("user", "model"):
            raise InvalidParamsError("a reading's source is user or model")
        reading = r.get("reading")
        items.append(
            Item(text[:limit], label[:limit], reading[:limit] if isinstance(reading, str) else "", str(source))
        )
    for raw in cast("list[Any]", assumptions)[: int(t["readings_max"])]:
        text = cast("Mapping[str, Any]", raw).get("text") if isinstance(raw, Mapping) else None
        if not isinstance(text, str) or not text.strip():
            raise InvalidParamsError("an assumption needs its text")
        items.append(Item(text[:limit], assumption=True))
    return tuple(items)


@dataclass
class Commits:
    """The armed commits of this process, one per session."""

    clock: Callable[[], float] = time.monotonic
    _lock: threading.Lock = field(default_factory=threading.Lock)
    _armed: dict[str, Commit] = field(default_factory=dict)

    def arm(self, session_id: str, draft_id: str, text: str, items: tuple[Item, ...]) -> Commit | None:
        """Arm the session's next turn (a newer commit replaces the one armed). None when nothing travels."""
        made = block(items)
        with self._lock:
            self._armed.pop(session_id, None)
            if not made:
                return None
            commit = Commit(session_id, draft_id, text, items, made, self.clock())
            self._armed[session_id] = commit
            return commit

    def lapsed(self) -> list[Commit]:
        """The commits armed longer than ``ttl_s``, taken out."""
        ttl = float(load()["commit"]["ttl_s"])
        now = self.clock()
        with self._lock:
            gone = [c for c in self._armed.values() if now - c.at > ttl]
            for c in gone:
                del self._armed[c.session_id]
        return gone

    def match(self, session_id: str, user_message: str) -> Commit | None:
        """The commit this turn carries, when its text is in the turn's message (left armed until ``spend``)."""
        with self._lock:
            c = self._armed.get(session_id)
        if c is None or normalised(c.text) not in normalised(user_message):
            return None
        return c

    def spend(self, commit: Commit) -> bool:
        with self._lock:
            if self._armed.get(commit.session_id) is not commit:
                return False
            del self._armed[commit.session_id]
            return True

    def clear(self) -> None:
        with self._lock:
            self._armed.clear()


COMMITS = Commits()


def decision_of(item: Item) -> str:
    if item.assumption:
        return "assumption"
    return f'{item.reading or "Read as"} "{one_line(item.text, 160)}"'


def written(rt: Runtime, state: SessionState, commit: Commit, turn_id: str) -> None:
    """One ``feedforward.set`` per item the block carried."""
    carried = commit.block.count("\n- ")
    ledger = rt.ledger(state)
    for item in commit.items[:carried]:
        ledger.append(
            "feedforward.set",
            "plugin",
            {
                "turn_id": turn_id,
                "decision": decision_of(item),
                "value": item.text if item.assumption else item.label,
                "source": "model" if item.assumption else item.source,
                "draft_id": commit.draft_id,
            },
        )


def tell_unused(rt: Runtime, commit: Commit) -> None:
    try:
        rt.ctx.emit_to_session(commit.session_id, UNUSED, {"draft_id": commit.draft_id})
    except Exception:  # noqa: BLE001 - a viewer problem never fails a turn
        _log.warning("feedforward.unused not delivered", exc_info=True)


def sweep(rt: Runtime) -> None:
    for c in COMMITS.lapsed():
        tell_unused(rt, c)


def _later(rt: Runtime) -> None:
    """A lapse is told even when no turn comes (a timer per commit, daemon, after ``ttl_s``)."""
    timer = threading.Timer(float(load()["commit"]["ttl_s"]) + 1.0, sweep, args=(rt,))
    timer.daemon = True
    timer.start()


def commit(rt: Runtime, params: Mapping[str, Any], session_id: str | None) -> dict[str, Any]:
    sid = params.get("session_id") or session_id
    draft_id, text = params.get("draft_id"), params.get("text")
    if not isinstance(sid, str) or not sid:
        raise InvalidParamsError("session_id is required")
    if not isinstance(draft_id, str) or not draft_id or len(draft_id) > 100:
        raise InvalidParamsError("draft_id is the composer's own id")
    if not isinstance(text, str) or not text.strip():
        raise InvalidParamsError("text is the message about to be submitted")
    items = parse_items(params)
    sweep(rt)
    made = COMMITS.arm(sid, draft_id, text, items)
    if made is not None:
        _later(rt)
    return {"armed": made is not None}


def for_turn(rt: Runtime, session_id: str, user_message: str) -> Commit | None:
    """The commit a turn of ``session_id`` carries, if any (a lapsed one is told and dropped first)."""
    sweep(rt)
    return COMMITS.match(session_id, user_message)


def settle(rt: Runtime, state: SessionState, commit: Commit, turn_id: str) -> None:
    """The turn ran with the block: the commit is spent and its items are written."""
    if COMMITS.spend(commit):
        written(rt, state, commit, turn_id)
