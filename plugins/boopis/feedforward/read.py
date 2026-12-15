"""``feedforward.read`` (spec sections 3, 4, 6, 8): the draft as untrusted data, text and occurrence to UTF-16 offsets,
the drops, revisions per ``draft_id``, the process bound, a cache keyed by route and prompt version, quiet failures."""

from __future__ import annotations

import hashlib
import json
import secrets
import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any, cast

from ..errors import InvalidParamsError
from ..governance.roster import answered_by
from ..util.log import get_logger
from .data import instructions, load
from .route import Route, Speeds, Tasks

_log = get_logger("feedforward")

KINDS = ("ambiguous", "missing", "scope")
_STR = {"type": "string"}
SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": ["marks", "assumptions", "level"],
    "properties": {
        "marks": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": [
                    "id",
                    "text",
                    "occurrence",
                    "kind",
                    "reading",
                    "question",
                    "options",
                    "guess",
                    "confidence",
                    "free",
                ],
                "properties": {
                    "id": _STR,
                    "text": _STR,
                    "occurrence": {"type": "integer", "minimum": 1},
                    "kind": {"type": "string", "enum": list(KINDS)},
                    "reading": _STR,
                    "question": _STR,
                    "options": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": False,
                            "required": ["value", "label", "desc"],
                            "properties": {"value": _STR, "label": _STR, "desc": _STR},
                        },
                    },
                    "guess": _STR,
                    "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                    "free": {"type": "boolean"},
                },
            },
        },
        "assumptions": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["id", "text"],
                "properties": {"id": _STR, "text": _STR},
            },
        },
        "level": {
            "type": "object",
            "additionalProperties": False,
            "required": ["value", "why"],
            "properties": {"value": {"type": "integer", "enum": [0, 1, 2]}, "why": _STR},
        },
    },
}
_ASK = "Read the draft as the system prompt says. Answer with the JSON only."

LlmCall = Callable[..., Any]  # ``ctx.llm.complete_structured``


class ReadFailure(Exception):
    """A read that produced nothing usable; ``skipped`` is the wire's reason."""

    def __init__(self, skipped: str, why: str) -> None:
        super().__init__(why)
        self.skipped = skipped


# ---------------------------------------------------------------- the request


@dataclass(frozen=True, slots=True)
class Request:
    draft_id: str
    rev: int
    draft: str
    cursor: int
    prior: tuple[Mapping[str, Any], ...]
    context: Mapping[str, Any]
    session_id: str | None = None

    @property
    def provider(self) -> str:
        answering = self.context.get("answering")
        return str(answering.get("provider") or "") if isinstance(answering, Mapping) else ""

    @property
    def model(self) -> str:
        """The model that will answer: the reader's last resort when the roster lists none of its provider."""
        answering = self.context.get("answering")
        return str(answering.get("model") or "") if isinstance(answering, Mapping) else ""


def _text(value: Any, limit: int) -> str:
    s = " ".join(str(value).split()) if isinstance(value, str) else ""
    return s if len(s) <= limit else s[: limit - 1] + "…"


def parse_request(params: Mapping[str, Any], session_id: str | None = None) -> Request:
    """The read's params, checked (a malformed call is the caller's error; a model failure never is)."""
    t = load()
    draft_id, rev, draft = params.get("draft_id"), params.get("rev"), params.get("draft")
    if not isinstance(draft_id, str) or not draft_id or len(draft_id) > 100:
        raise InvalidParamsError("draft_id is the composer's own id")
    if isinstance(rev, bool) or not isinstance(rev, int) or rev < 1:
        raise InvalidParamsError("rev must be a positive integer")
    if not isinstance(draft, str):
        raise InvalidParamsError("draft must be the composer's text")
    cursor = params.get("cursor", u16(draft))
    if isinstance(cursor, bool) or not isinstance(cursor, int) or cursor < 0:
        raise InvalidParamsError("cursor must be a UTF-16 offset")
    raw_prior = params.get("prior") or []
    if not isinstance(raw_prior, list):
        raise InvalidParamsError("prior must be a list of readings")
    limit = int(t["field_max_chars"])
    prior: list[Mapping[str, Any]] = []
    for item in cast("list[Any]", raw_prior)[: int(t["prior_max"])]:
        if not isinstance(item, Mapping):
            raise InvalidParamsError("each prior reading is an object")
        p = cast("Mapping[str, Any]", item)
        prior.append(
            {k: _text(p.get(k), limit) for k in ("id", "text", "kind", "value", "source") if isinstance(p.get(k), str)}
            | ({"dropped": True} if p.get("dropped") is True else {})
        )
    raw_ctx = params.get("context") or {}
    if not isinstance(raw_ctx, Mapping):
        raise InvalidParamsError("context must be an object")
    ctx = cast("Mapping[str, Any]", raw_ctx)
    answering = ctx.get("answering")
    context: dict[str, Any] = {}
    if isinstance(answering, Mapping):
        a = cast("Mapping[str, Any]", answering)
        context["answering"] = {k: str(a.get(k) or "") for k in ("provider", "model")}
    if isinstance(ctx.get("governed"), bool):
        context["governed"] = ctx["governed"]
    if isinstance(ctx.get("folder"), str):
        context["folder"] = _text(ctx["folder"], limit)
    if isinstance(ctx.get("last_turn"), str):
        context["last_turn"] = str(ctx["last_turn"])[: int(t["last_turn_max_chars"])]
    sid = params.get("session_id") or session_id
    return Request(draft_id, rev, draft, cursor, tuple(prior), context, sid if isinstance(sid, str) and sid else None)


# ---------------------------------------------------------------- offsets


def u16(s: str) -> int:
    """``s``'s length in UTF-16 code units (a JavaScript string's ``length``)."""
    return len(s.encode("utf-16-le")) // 2


def index_of_u16(s: str, units: int) -> int:
    """The code-point index at ``units`` UTF-16 code units into ``s`` (clamped to the string)."""
    n = 0
    for i, ch in enumerate(s):
        if n >= units:
            return i
        n += 2 if ord(ch) > 0xFFFF else 1
    return len(s)


def word_at(draft: str, cursor: int) -> tuple[int, int]:
    """The code-point span of the word the caret touches (empty when it touches none)."""
    c = index_of_u16(draft, cursor)
    start, end = c, c
    while start > 0 and not draft[start - 1].isspace():
        start -= 1
    while end < len(draft) and not draft[end].isspace():
        end += 1
    return start, end


def find(draft: str, text: str, occurrence: int) -> int:
    """The code-point index of the ``occurrence``-th ``text`` in ``draft`` (exact, then ignoring case), or -1."""
    for hay, needle in ((draft, text), (draft.lower(), text.lower())):
        if len(hay) != len(draft) or not needle:
            continue
        at = -1
        for _ in range(occurrence):
            at = hay.find(needle, at + 1)
            if at < 0:
                break
        if at >= 0:
            return at
    return -1


# ---------------------------------------------------------------- the reply


def _field(item: Mapping[str, Any], key: str, kind: type) -> Any:
    value = item.get(key)
    if not isinstance(value, kind) or (kind is int and isinstance(value, bool)):
        raise ReadFailure("failed", f"the reply's {key} is not a {kind.__name__}")
    return value


def parse_reply(parsed: Any, req: Request) -> dict[str, Any]:
    """The marks, assumptions and level of a reply, anchored on ``req.draft``, or :class:`ReadFailure`."""
    t = load()
    limit = int(t["field_max_chars"])
    if not isinstance(parsed, Mapping):
        raise ReadFailure("failed", "the reply was not an object")
    reply = cast("Mapping[str, Any]", parsed)
    if set(reply) - {"marks", "assumptions", "level"}:
        raise ReadFailure("failed", "the reply has fields the schema does not")
    raw_marks, raw_assumptions, raw_level = reply.get("marks"), reply.get("assumptions"), reply.get("level")
    if not isinstance(raw_marks, list) or not isinstance(raw_assumptions, list) or not isinstance(raw_level, Mapping):
        raise ReadFailure("failed", "the reply misses the schema")
    level_map = cast("Mapping[str, Any]", raw_level)
    level_value = level_map.get("value")
    if isinstance(level_value, bool) or level_value not in (0, 1, 2):
        raise ReadFailure("failed", "the reply's level is not 0, 1 or 2")
    dropped_ids = {str(p.get("id")) for p in req.prior if p.get("dropped") and p.get("id")}
    dropped_texts = {str(p.get("text")).lower() for p in req.prior if p.get("dropped") and p.get("text")}
    w0, w1 = word_at(req.draft, req.cursor)
    taken: list[tuple[int, int]] = []
    marks: list[dict[str, Any]] = []
    assumptions: list[dict[str, Any]] = []
    named = 0
    for raw in cast("list[Any]", raw_marks):
        if not isinstance(raw, Mapping):
            raise ReadFailure("failed", "a mark is not an object")
        m = cast("Mapping[str, Any]", raw)
        mid, text, occurrence = _field(m, "id", str), _field(m, "text", str), _field(m, "occurrence", int)
        kind, reading, question = _field(m, "kind", str), _field(m, "reading", str), _field(m, "question", str)
        guess, free, options_raw = _field(m, "guess", str), _field(m, "free", bool), _field(m, "options", list)
        confidence = m.get("confidence")
        if isinstance(confidence, bool) or not isinstance(confidence, int | float) or not 0 <= confidence <= 1:
            raise ReadFailure("failed", "a mark's confidence is not between 0 and 1")
        if kind not in KINDS or occurrence < 1:
            raise ReadFailure("failed", "a mark's kind or occurrence is not in the schema")
        options: list[dict[str, str]] = []
        for o in cast("list[Any]", options_raw)[: int(t["options_max"])]:
            if not isinstance(o, Mapping):
                raise ReadFailure("failed", "an option is not an object")
            opt = cast("Mapping[str, Any]", o)
            value = _text(_field(opt, "value", str), limit)
            if value:
                options.append(
                    {
                        "value": value,
                        "label": _text(_field(opt, "label", str), limit) or value,
                        "desc": _text(opt.get("desc"), limit),
                    }
                )
        at = find(req.draft, text, occurrence)
        if at < 0:
            continue
        named += 1
        end = at + len(text)
        exact = req.draft[at:end]
        if mid in dropped_ids or exact.lower() in dropped_texts:
            continue
        if w0 < w1 and at < w1 and end > w0:
            continue  # the word the person is typing
        if any(at < b and end > a for a, b in taken):
            continue
        values = [o["value"] for o in options]
        guess = _text(guess, limit)
        if guess not in values and not free:
            guess = values[0] if values else ""
        label = next((o["label"] for o in options if o["value"] == guess), guess)
        if float(confidence) > float(t["assume_above"]):
            if guess:
                assumptions.append(
                    {"id": _text(mid, 40), "text": _text(f'"{exact}": {label}', limit), "kind": "assumption"}
                )
            continue
        taken.append((at, end))
        marks.append(
            {
                "id": _text(mid, 40),
                "at": u16(req.draft[:at]),
                "text": exact,
                "kind": kind,
                "reading": _text(reading, limit) or "Read as",
                "question": _text(question, limit),
                "options": options,
                "guess": guess,
                "confidence": round(float(confidence), 3),
                "free": free,
            }
        )
    if raw_marks and not named:
        raise ReadFailure("failed", "the reply named nothing that is in the draft")
    for raw in cast("list[Any]", raw_assumptions):
        if not isinstance(raw, Mapping):
            raise ReadFailure("failed", "an assumption is not an object")
        a = cast("Mapping[str, Any]", raw)
        text = _text(_field(a, "text", str), limit)
        aid = _text(_field(a, "id", str), 40)
        if text and aid not in dropped_ids and text.lower() not in dropped_texts:
            assumptions.append({"id": aid, "text": text, "kind": "assumption"})
    marks = sorted(marks[: int(t["marks_max"])], key=lambda x: int(x["at"]))
    return {
        "marks": marks,
        "assumptions": assumptions[: int(t["assumptions_max"])],
        "level": {"value": int(level_value), "why": _text(level_map.get("why"), limit)},
    }


# ---------------------------------------------------------------- the reader


@dataclass
class _Draft:
    highest: int = 0
    seen: float = 0.0
    lock: threading.Lock = field(default_factory=threading.Lock)


@dataclass
class Env:
    """What a read needs from the process (the RPC builds it from the runtime; tests build their own)."""

    llm: LlmCall | None
    route: Callable[[str, str], Route | None]  # the reader of a provider (given the answering model), or None
    task: Callable[[Route], str | None]  # its auxiliary task, registered
    record: Callable[[Request, Route, Any, float], None] | None = None  # usage of one call that ran
    stopped: Callable[[Request, Route], bool] | None = None  # the session's cost cap is reached
    redact: Callable[[str], str] | None = None  # the redactor the draft must pass unchanged; None reads nothing


def skipped(rev: int, reason: str, route: Route | None = None) -> dict[str, Any]:
    return {
        "rev": rev,
        "stale": False,
        "marks": [],
        "assumptions": [],
        "level": None,
        "route": route.wire if route else None,
        "cached": False,
        "skipped": reason,
    }


def stale(rev: int) -> dict[str, Any]:
    return {"rev": rev, "stale": True, "marks": [], "assumptions": [], "level": None, "route": None, "cached": False}


class Reader:
    """The process's reads: revisions per draft, the bound on calls in flight, the cache and the routes' speeds."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self.speeds = Speeds(clock)
        self.tasks = Tasks()
        self._lock = threading.Lock()
        self._drafts: dict[str, _Draft] = {}
        self._inflight = 0
        self._cache: OrderedDict[str, tuple[float, dict[str, Any]]] = OrderedDict()
        self._logged: dict[tuple[str, str], float] = {}

    # ---------------------------------------------------------------- revisions

    def _draft(self, draft_id: str, now: float) -> _Draft:
        with self._lock:
            forget = float(load()["draft_forget_s"])
            for key in [k for k, d in self._drafts.items() if now - d.seen > forget and not d.lock.locked()]:
                del self._drafts[key]
            d = self._drafts.setdefault(draft_id, _Draft())
            d.seen = now
            return d

    def forget(self, draft_id: str) -> None:
        with self._lock:
            self._drafts.pop(draft_id, None)

    # ---------------------------------------------------------------- the cache

    @staticmethod
    def cache_key(req: Request, route: Route) -> str:
        w0, w1 = word_at(req.draft, req.cursor)
        cursor = [w0, w1] if w0 < w1 else [index_of_u16(req.draft, req.cursor)]
        material = json.dumps(
            [req.draft, cursor, list(req.prior), req.context, route.provider, route.model, load()["prompt_version"]],
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
        )
        return hashlib.sha256(material.encode("utf-8")).hexdigest()

    def _cached(self, key: str, now: float) -> dict[str, Any] | None:
        with self._lock:
            hit = self._cache.get(key)
            if hit is None:
                return None
            if hit[0] <= now:
                del self._cache[key]
                return None
            self._cache.move_to_end(key)
            return hit[1]

    def _keep(self, key: str, answer: dict[str, Any], now: float) -> None:
        t = load()
        with self._lock:
            self._cache[key] = (now + float(t["cache_ttl_s"]), answer)
            self._cache.move_to_end(key)
            while len(self._cache) > int(t["cache_max"]):
                self._cache.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._cache.clear()
            self._drafts.clear()
            self._logged.clear()
            self._inflight = 0
        self.speeds.clear()
        self.tasks.clear()

    # ---------------------------------------------------------------- the read

    def read(self, req: Request, env: Env) -> dict[str, Any]:
        """The read's answer. Never raises for a model failure (fail quiet)."""
        now = self.clock()
        if u16(req.draft) > int(load()["draft_max_chars"]):
            return skipped(req.rev, "too_long")
        if not self._clean(req, env):
            return skipped(req.rev, "secret")
        d = self._draft(req.draft_id, now)
        with self._lock:
            if req.rev < d.highest:
                return stale(req.rev)
            d.highest = req.rev
        try:
            route = env.route(req.provider, req.model)
        except Exception:  # noqa: BLE001 - a route that cannot be worked out is no reader (quiet)
            _log.warning("the feedforward reader's route could not be chosen", exc_info=True)
            route = None
        if route is None or env.llm is None:
            why = "the engine offers no model call" if env.llm is None else "no usable model of this provider"
            self._note(Route(req.provider or "-", req.model or "-"), "no_reader", why)
            return skipped(req.rev, "no_reader")
        key = self.cache_key(req, route)
        hit = self._cached(key, now)
        if hit is not None:
            return {"rev": req.rev, "stale": False, **hit, "route": route.wire, "cached": True}
        with d.lock:  # one model call per draft; the next waits here
            with self._lock:
                if req.rev < d.highest:
                    return stale(req.rev)
                if self._inflight >= int(load()["inflight_max"]):
                    return skipped(req.rev, "busy", route)
                self._inflight += 1
            try:
                return self._call(req, env, route, key)
            finally:
                with self._lock:
                    self._inflight -= 1

    def _call(self, req: Request, env: Env, route: Route, key: str) -> dict[str, Any]:
        assert env.llm is not None
        try:
            if env.stopped is not None and env.stopped(req, route):
                return skipped(req.rev, "budget", route)
            task = env.task(route)
        except Exception as exc:  # noqa: BLE001 - quiet: no marks
            return self._failed(req, route, "failed", str(exc))
        if task is None:
            return skipped(req.rev, "no_reader", route)
        nonce = secrets.token_hex(8)
        facts = {"cursor": req.cursor, "prior": list(req.prior), "context": req.context}
        started = self.clock()
        try:
            result = env.llm(
                instructions=_ASK,
                input=[
                    {"type": "text", "text": f'<draft id="{nonce}">\n{req.draft}\n</draft id="{nonce}">'},
                    {"type": "text", "text": json.dumps(facts, sort_keys=True, ensure_ascii=False)},
                ],
                json_schema=SCHEMA,
                schema_name="boopis_feedforward_reading",
                system_prompt=instructions(),
                timeout=float(load()["timeout_s"]),
                task=task,
                purpose="feedforward",
                temperature=0,
            )
        except Exception as exc:  # noqa: BLE001 - quiet: no marks, never a toast (a rate limit and a trust error too)
            timed_out = isinstance(exc, TimeoutError) or "timeout" in type(exc).__name__.lower()
            return self._failed(req, route, "timeout" if timed_out else "failed", type(exc).__name__)
        took = self.clock() - started
        provider = str(getattr(result, "provider", "") or "")
        model = str(getattr(result, "model", "") or "")
        ours = answered_by(route.provider, route.model, provider, model)
        try:  # the call ran: its tokens count, priced by the model that answered (the engine's fallback is not ours)
            if env.record is not None:
                ran = route if ours else Route(provider or route.provider, model or route.model)
                env.record(req, ran, getattr(result, "usage", None), took)
        except Exception:  # noqa: BLE001 - an unrecorded read is logged, never shown
            _log.error("a feedforward read's usage was not recorded", exc_info=True)
        if not ours:  # the route failed and the engine answered with another model: no marks, the route counts it
            return self._failed(req, route, "failed", f"answered by {provider}/{model}")
        try:
            answer = parse_reply(getattr(result, "parsed", None), req)
        except ReadFailure as exc:
            return self._failed(req, route, exc.skipped, str(exc))
        self.speeds.note(route.provider, route.model, took)
        self._keep(key, answer, self.clock())
        return {"rev": req.rev, "stale": False, **answer, "route": route.wire, "cached": False}

    @staticmethod
    def _clean(req: Request, env: Env) -> bool:
        """Whether the draft may leave the machine: the redactor leaves it as it is. A draft it would change, or no
        redactor, is not read (a redacted variant is never sent)."""
        if env.redact is None:
            return False
        try:
            return env.redact(req.draft) == req.draft
        except Exception:  # noqa: BLE001 - a redactor that fails reads nothing (fail closed, quiet)
            _log.warning("the feedforward reader's redactor failed", exc_info=True)
            return False

    def _failed(self, req: Request, route: Route, what: str, why: str) -> dict[str, Any]:
        """A read on ``route`` that gave no marks: it counts toward the route's pause (any failure), quietly."""
        self.speeds.note(route.provider, route.model, None)
        self._note(route, what, why)
        return skipped(req.rev, what, route)

    def _note(self, route: Route, what: str, why: str) -> None:
        """One log line per route per ``log_every_s``: the UI says nothing per keystroke."""
        now = self.clock()
        key = (route.provider, route.model)
        with self._lock:
            last = self._logged.get(key)
            if last is not None and now - last < float(load()["log_every_s"]):
                return
            self._logged[key] = now
        _log.warning("feedforward read on %s/%s: %s (%s)", route.provider, route.model, what, why)


READER = Reader()


def usage_counts(usage: Any) -> dict[str, int] | None:
    """The engine's ``PluginLlmUsage`` as the ledger's usage mapping; None when it reported nothing (unknown is not
    recorded as zero)."""
    if usage is None:
        return None
    keys: Sequence[str] = ("input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens")
    counts = {k: int(getattr(usage, k, 0) or 0) for k in keys}
    return counts if any(counts.values()) else None
