from __future__ import annotations

import json
import threading
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..errors import InvalidParamsError, PolicyError
from ..util.log import get_logger
from .text import BOT_REFUSAL, LateAnswer, correction, lapse_note, same_answer

if TYPE_CHECKING:
    from ..ledger.store import LedgerEvent
    from ..session import Caller, Runtime, SessionState

_DATA = Path(__file__).resolve().parent.parent / "data" / "blanks.json"
_log = get_logger("blanks")
NO_GUESS = "(no guess given)"


@dataclass(frozen=True, slots=True)
class Timing:
    wait_s: float
    answerable_s: float


def load_timing(path: Path = _DATA) -> Timing:
    raw: Mapping[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    wait, choices = raw["wait_s"], raw["wait_choices"]
    if isinstance(wait, bool) or not isinstance(wait, int) or wait not in choices or wait <= 0:
        raise ValueError(f"blanks.wait_s must be one of {choices}, not {wait!r}")
    return Timing(float(wait), float(raw["answerable_s"]))


@dataclass(frozen=True, slots=True)
class Question:
    blank_id: str
    question: str
    options: tuple[str, ...]
    guess: str
    depends: str = ""


@dataclass(slots=True)
class Waiting:
    session_id: str
    questions: tuple[Question, ...]
    deadline: datetime
    answers: dict[str, str] = field(default_factory=dict)
    woken: threading.Event = field(default_factory=threading.Event)
    ended: str = ""


def stamp(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def _parse(ts: str) -> datetime | None:
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None


class BlankService:
    def __init__(self, rt: Runtime, timing: Timing | None = None, now: Callable[[], datetime] | None = None) -> None:
        self._rt = rt
        self.timing = timing or load_timing()
        self._now = now or (lambda: datetime.now(UTC))
        self._lock = threading.RLock()
        self._waiting: dict[str, Waiting] = {}
        self._held: dict[str, list[LateAnswer]] = {}
        self._settled: set[str] = set()
        self._call_ids: dict[tuple[str, str], str] = {}
        self._asked: dict[str, Question] = {}

    def note_call(self, session_id: str, digest: str, tool_call_id: str) -> None:
        if tool_call_id:
            with self._lock:
                self._call_ids[(session_id, digest)] = tool_call_id

    def ask(self, caller: Caller, questions: Sequence[Question], *, via: str, digest: str = "") -> list[dict[str, Any]]:
        from ..hooks import ledger_identity

        state = caller.state
        sid = state.session_id
        self.settle(state)
        wait = self.timing.wait_s
        waiting = Waiting(sid, tuple(questions), self._now() + timedelta(seconds=wait))
        actor, tags = ledger_identity(caller)
        with self._lock:
            call_id = self._call_ids.pop((sid, digest), "")
            for q in questions:
                self._waiting[q.blank_id] = waiting
                self._asked[q.blank_id] = q
        try:
            for q in questions:
                payload: dict[str, Any] = {
                    "blank_id": q.blank_id,
                    "question": q.question,
                    "options": list(q.options),
                    "blocks": [],
                    "guess": q.guess,
                    "wait_s": wait,
                    "deadline": stamp(waiting.deadline),
                    "via": via,
                }
                if q.depends:
                    payload["depends"] = q.depends
                if call_id:
                    payload["tool_call_id"] = call_id
                event = self._rt.ledger(state).append("blank.opened", actor, {**payload, **tags})
                self._emit(sid, "blank.opened", {**payload, "asked_at": event["ts"]})
        except Exception:
            with self._lock:
                for q in questions:
                    self._waiting.pop(q.blank_id, None)
            raise
        waiting.woken.wait(wait)
        return self._close(state, waiting)

    def _close(self, state: SessionState, waiting: Waiting) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        with self._lock:
            if not waiting.ended:
                waiting.ended = "answered" if len(waiting.answers) == len(waiting.questions) else "timeout"
            for q in waiting.questions:
                self._waiting.pop(q.blank_id, None)
                answer = waiting.answers.get(q.blank_id)
                if answer is not None:
                    entry: dict[str, Any] = {"id": q.blank_id, "status": "answered", "answer": answer}
                    if same_answer(answer, q.guess):
                        entry["matches_guess"] = True
                    results.append(entry)
                    continue
                reason = "interrupted" if waiting.ended == "interrupted" else "timeout"
                self._lapse(state, q.blank_id, reason, q.guess)
                note = lapse_note(q.guess)
                results.append({"id": q.blank_id, "status": "no_answer_yet", "proceed_with": q.guess, "note": note})
        return results

    def _lapse(self, state: SessionState, blank_id: str, reason: str, guess: str) -> None:
        try:
            self._rt.ledger(state).append("blank.lapsed", "plugin", {"blank_id": blank_id, "reason": reason})
        except Exception:  # noqa: BLE001 - the call still returns; the card is drawn from the event
            _log.warning("blank.lapsed not recorded for %s", blank_id, exc_info=True)
        self._emit(state.session_id, "blank.lapsed", {"blank_id": blank_id, "reason": reason, "guess": guess})

    def fill(self, session_id: str, blank_id: str, answer: str) -> dict[str, Any]:
        if self._rt.bot_rules() is not None:
            raise PolicyError(BOT_REFUSAL)
        state = self._rt.state(session_id)
        with self._lock:
            waiting = self._waiting.get(blank_id)
            if waiting is not None and waiting.session_id == session_id and not waiting.ended:
                return self._in_time(state, waiting, blank_id, answer)
            return self._late(state, blank_id, answer)

    def _in_time(self, state: SessionState, waiting: Waiting, blank_id: str, answer: str) -> dict[str, Any]:
        if blank_id in waiting.answers:
            raise InvalidParamsError(f"blank {blank_id!r} is already answered")
        q = next(x for x in waiting.questions if x.blank_id == blank_id)
        matches = same_answer(answer, q.guess)
        self._filled(state, blank_id, answer, in_time=True, matches=matches, delivered="result")
        waiting.answers[blank_id] = answer
        if len(waiting.answers) == len(waiting.questions):
            waiting.ended = "answered"
            waiting.woken.set()
        return {"delivered": "result", **({"matches_guess": True} if matches else {})}

    def _late(self, state: SessionState, blank_id: str, answer: str) -> dict[str, Any]:
        events = self._rt.ledger(state).read()
        found = unanswered(events).get(blank_id)
        if found is None:
            raise InvalidParamsError(f"no open blank {blank_id!r} in this session")
        payload, asked_at = found
        mine = self._asked.get(blank_id)
        if mine is not None:
            payload = {**payload, "question": mine.question, "guess": mine.guess}
        guess = str(payload.get("guess") or "")
        asked = _parse(asked_at)
        if asked is not None and (self._now() - asked).total_seconds() > self.timing.answerable_s:
            return self._ignored(state, blank_id, answer, "expired")
        if _asked_again(events, payload):
            return self._ignored(state, blank_id, answer, "superseded")
        if guess and same_answer(answer, guess):
            self._filled(state, blank_id, answer, in_time=False, matches=True, delivered="none")
            return {"delivered": "none", "matches_guess": True}
        late = LateAnswer(str(payload.get("question") or ""), guess or NO_GUESS, answer)
        self._filled(state, blank_id, answer, in_time=False, matches=False, delivered="message")
        if not state.running:
            return {"delivered": "message", "message": correction([late])}
        held = self._held.setdefault(state.session_id, [])
        held.append(late)
        return {"delivered": "message", "message": correction(held), "held": True}

    def _ignored(self, state: SessionState, blank_id: str, answer: str, reason: str) -> dict[str, Any]:
        self._filled(state, blank_id, answer, in_time=False, matches=False, delivered="none", reason=reason)
        return {"delivered": "none", "reason": reason}

    def _filled(
        self,
        state: SessionState,
        blank_id: str,
        answer: str,
        *,
        in_time: bool,
        matches: bool,
        delivered: str,
        reason: str = "",
    ) -> None:
        extra: dict[str, Any] = {"in_time": in_time, "matches_guess": matches, "delivered": delivered}
        if reason:
            extra["reason"] = reason
        event = self._rt.ledger(state).append(
            "blank.filled", "user", {"blank_id": blank_id, "answer": answer, "decided_by": "user", **extra}
        )
        stored = str(event["payload"]["answer"])
        self._emit(state.session_id, "blank.filled", {"blank_id": blank_id, "answer": stored, **extra})

    def turn_started(self, session_id: str) -> None:
        with self._lock:
            self._held.pop(session_id, None)

    def turn_ended(self, session_id: str) -> None:
        with self._lock:
            for waiting in {id(w): w for w in self._waiting.values() if w.session_id == session_id}.values():
                if not waiting.ended:
                    waiting.ended = "interrupted"
                    waiting.woken.set()

    def settle(self, state: SessionState) -> None:
        with self._lock:
            if state.session_id in self._settled:
                return
            self._settled.add(state.session_id)
            ended = {e["payload"].get("blank_id") for e in self._read(state) if e["type"] == "blank.lapsed"}
            for blank_id, (payload, _) in unanswered(self._read(state)).items():
                if blank_id not in ended and blank_id not in self._waiting:
                    self._lapse(state, blank_id, "restart", str(payload.get("guess") or ""))

    def listing(self, session_id: str) -> list[dict[str, Any]]:
        state = self._rt.state(session_id)
        self.settle(state)
        out: list[dict[str, Any]] = []
        with self._lock:
            for blank_id, (payload, asked_at) in unanswered(self._read(state)).items():
                asked = _parse(asked_at)
                if asked is not None and (self._now() - asked).total_seconds() > self.timing.answerable_s:
                    continue
                waiting = self._waiting.get(blank_id)
                entry: dict[str, Any] = {
                    "blank_id": blank_id,
                    "question": payload.get("question", ""),
                    "options": list(payload.get("options") or []),
                    "guess": payload.get("guess", ""),
                    "depends": payload.get("depends", ""),
                    "state": "waiting" if waiting is not None and not waiting.ended else "lapsed",
                    "asked_at": asked_at,
                }
                if entry["state"] == "waiting" and waiting is not None:
                    entry["deadline"] = stamp(waiting.deadline)
                out.append(entry)
        return out

    def _read(self, state: SessionState) -> list[LedgerEvent]:
        return self._rt.ledger(state).read()

    def _emit(self, session_id: str, event: str, payload: dict[str, Any]) -> None:
        try:
            self._rt.ctx.emit_to_session(session_id, event, payload)
        except Exception:  # noqa: BLE001 - a viewer problem never fails a blank
            _log.warning("%s not delivered", event, exc_info=True)


def unanswered(events: Sequence[LedgerEvent]) -> dict[str, tuple[dict[str, Any], str]]:
    out: dict[str, tuple[dict[str, Any], str]] = {}
    for event in events:
        payload = event["payload"]
        if event["type"] == "blank.opened":
            out[str(payload["blank_id"])] = (dict(payload), str(event.get("ts") or ""))
        elif event["type"] == "blank.filled":
            out.pop(str(payload["blank_id"]), None)
    return out


def _asked_again(events: Sequence[LedgerEvent], payload: Mapping[str, Any]) -> bool:
    mine, seen = str(payload.get("blank_id")), False
    asked = " ".join(str(payload.get("question") or "").split()).casefold()
    for event in events:
        if event["type"] != "blank.opened":
            continue
        if event["payload"].get("blank_id") == mine:
            seen = True
        elif seen and " ".join(str(event["payload"].get("question") or "").split()).casefold() == asked:
            return True
    return False


def service(rt: Runtime) -> BlankService:
    if rt.blanks is None:
        rt.blanks = BlankService(rt)
    found: BlankService = rt.blanks
    return found
