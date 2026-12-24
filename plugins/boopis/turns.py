from __future__ import annotations

import json
import os
import threading
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from .errors import InvalidParamsError
from .util.log import get_logger

if TYPE_CHECKING:
    from .session import Runtime, SessionState

_log = get_logger("turns")
ONCE_TTL_S = 120.0
MAX_BOOK = 5000
MAX_MEMBERS = 12
MEMBER_TEXT_MAX = 6000
MAX_CHILDREN = 20
SUMMARY_MAX = 1500
GOAL_MAX = 400
NAME_MAX = 200
ABOUT_MAX = 32 * 1024
REPLY_MAX = 512 * 1024
MEMBER_STATES = frozenset({"waiting", "answered", "failed"})
CHILD_STATUSES = frozenset({"queued", "running", "done", "failed", "stopped"})
CONTEXT = (
    "[boopis] The person asked for this one message to be answered directly, outside governed mode: there is no "
    "cascade and no dispatch for it. Answer it yourself with your own tools (pack, exec, ship). The session is "
    "governed again from the next message."
)


@dataclass(slots=True)
class TurnTrack:
    armed_at: float | None = None
    active: bool = False
    turn_id: str = ""
    calls: list[str] = field(default_factory=list)
    route: list[str] = field(default_factory=list)
    ungoverned: bool = False
    lock: threading.Lock = field(default_factory=threading.Lock)


def ref(provider: str, model: str) -> str:
    return f"{provider}/{model}" if provider else model


def arm(rt: Runtime, state: SessionState, armed: bool) -> bool:
    track = state.track
    with track.lock:
        if armed and state.mode == "governed":
            track.armed_at = time.monotonic()
            return True
        track.armed_at = None
    return False


def begin(rt: Runtime, state: SessionState, turn_id: str) -> bool:
    track = state.track
    with track.lock:
        stale = track.active
        armed = track.armed_at is not None and time.monotonic() - track.armed_at <= ONCE_TTL_S
        track.armed_at = None
        track.active = armed and state.mode == "governed"
        track.turn_id = turn_id or track.turn_id
        if track.active:
            track.ungoverned = True
        active = track.active
    if stale:
        _changed(rt, state, "ungoverned", "governed", "lost", track.turn_id)
    if active:
        _changed(rt, state, "governed", "ungoverned", "armed", turn_id)
    return active


def end(rt: Runtime, state: SessionState, reason: str) -> None:
    track = state.track
    with track.lock:
        was = track.active
        track.active = False
    if was:
        _changed(rt, state, "ungoverned", "governed", reason, track.turn_id)


def _changed(rt: Runtime, state: SessionState, old: str, new: str, reason: str, turn_id: str) -> None:
    payload: dict[str, Any] = {"from": old, "to": new, "scope": "turn", "reason": reason}
    if new == "ungoverned":
        payload["gate"] = "skipped"
        payload["cascade"] = "skipped"
    if turn_id:
        payload["turn_id"] = turn_id
    try:
        rt.ledger(state).append("mode.changed", "plugin", payload)
    except Exception:  # noqa: BLE001 - an audit write that fails is logged loudly; it never runs a turn twice
        _log.error("mode.changed not recorded", exc_info=True)


def note_call(state: SessionState, *, provider: str, model: str, worker: str = "") -> None:
    track = state.track
    with track.lock:
        if worker:
            if not track.route or track.route[-1] != worker:
                track.route.append(worker)
        elif model:
            track.calls.append(ref(provider, model))


def _ids(value: Any, name: str) -> list[int]:
    if value is None:
        return []
    if not isinstance(value, Sequence) or isinstance(value, str):
        raise InvalidParamsError(f"{name} must be a list of row ids")
    out: list[int] = []
    for v in value:
        if isinstance(v, bool) or not isinstance(v, int) or v <= 0:
            raise InvalidParamsError(f"{name} must hold positive integers", data={"found": repr(v)})
        out.append(v)
    return out


def _text(value: Any, limit: int) -> tuple[str, bool]:
    if not isinstance(value, str):
        return "", False
    return (value[:limit], True) if len(value) > limit else (value, False)


def _count(value: Any) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else None


def _council(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, Mapping) or not isinstance(value.get("members"), Sequence):
        return None
    members: list[dict[str, Any]] = []
    for m in value["members"][:MAX_MEMBERS]:
        if not isinstance(m, Mapping) or not isinstance(m.get("model"), str) or not m["model"]:
            continue
        state = m.get("state")
        if state not in MEMBER_STATES:
            continue
        text, cut = _text(m.get("text"), MEMBER_TEXT_MAX) if state == "answered" else ("", False)
        item: dict[str, Any] = {"model": m["model"][:NAME_MAX], "state": state, "text": text}
        if cut or (state == "answered" and m.get("cut") is True):
            item["cut"] = True
        members.append(item)
    combiner = value.get("combiner")
    return {"members": members, "combiner": combiner[:NAME_MAX] if isinstance(combiner, str) and combiner else None}


def _children(value: Any) -> list[dict[str, Any]] | None:
    if not isinstance(value, Sequence) or isinstance(value, str):
        return None
    out: list[dict[str, Any]] = []
    for c in value[:MAX_CHILDREN]:
        if not isinstance(c, Mapping) or c.get("status") not in CHILD_STATUSES:
            continue
        summary, cut = _text(c.get("summary"), SUMMARY_MAX)
        goal, goal_cut = _text(c.get("goal"), GOAL_MAX)
        session = c.get("child_session_id")
        model = c.get("model")
        item: dict[str, Any] = {
            "model": model[:NAME_MAX] if isinstance(model, str) else "",
            "goal": goal,
            "status": c["status"],
            "summary": summary,
            "child_session_id": session[:NAME_MAX] if isinstance(session, str) else "",
            "tool_count": _count(c.get("tool_count")) or 0,
            "duration_ms": _count(c.get("duration_ms")),
        }
        if cut or goal_cut or c.get("cut") is True:
            item["cut"] = True
        out.append(item)
    return out


def bind(rt: Runtime, state: SessionState, params: Mapping[str, Any]) -> dict[str, Any]:
    row_ids = _ids(params.get("row_ids"), "row_ids")
    user_row = params.get("user_row_id")
    if user_row is not None and (isinstance(user_row, bool) or not isinstance(user_row, int) or user_row <= 0):
        raise InvalidParamsError("user_row_id must be a positive integer", data={"found": repr(user_row)})
    if user_row is not None and user_row not in row_ids:
        row_ids = [user_row, *row_ids]
    track = state.track
    with track.lock:
        calls, route, ungov, turn_id = list(track.calls), list(track.route), track.ungoverned, track.turn_id
        track.calls.clear()
        track.route.clear()
        track.ungoverned = track.active
    if not row_ids or not (calls or route):
        return {"recorded": False}
    answered = calls[-1] if calls else route[-1]
    record: dict[str, Any] = {
        "turn_id": turn_id,
        "model": answered,
        "route": route,
        "ungoverned": ungov,
        "user_row_id": user_row,
        "row_ids": row_ids,
        "at": time.time(),
    }
    council = _council(params.get("council"))
    if council is not None:
        record["council"] = council
    children = _children(params.get("children"))
    if children:
        record["children"] = children
    try:
        _write(rt, state, record)
    except OSError:
        _log.error("the turn's model was not recorded", exc_info=True)
        return {"recorded": False}
    return {"recorded": True}


def book_path(rt: Runtime, state: SessionState) -> Any:
    ledger = rt.ledger_path(state.session_id, state.settings)
    return ledger.with_name(ledger.name.removesuffix(".jsonl") + ".turns.jsonl")


def _write(rt: Runtime, state: SessionState, record: Mapping[str, Any]) -> None:
    line = json.dumps(record, separators=(",", ":")) + "\n"
    path = book_path(rt, state)
    path.parent.mkdir(parents=True, exist_ok=True)
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600), "a", encoding="utf-8") as f:
        os.chmod(path, 0o600)
        f.write(line)


def worker_ended(rt: Runtime, state: SessionState, worker: Mapping[str, Any]) -> None:
    summary, cut = _text(worker.get("summary"), SUMMARY_MAX)
    goal, _ = _text(worker.get("goal"), GOAL_MAX)
    record = {**worker, "summary": summary, "goal": goal, **({"cut": True} if cut else {})}
    try:
        _write(rt, state, {"worker": record})
    except OSError:
        _log.error("how a worker ended was not recorded", exc_info=True)
    try:
        rt.ctx.emit_to_session(state.session_id, "worker.ended", record)
    except Exception:  # noqa: BLE001 - a viewer problem never stops a cascade
        _log.warning("worker.ended not delivered", exc_info=True)


def asked(
    rt: Runtime, state: SessionState, form_id: str, child: str, title: str, about: Mapping[str, Any], ended: str
) -> None:
    try:
        question = {
            "form_id": form_id,
            "child_session_id": child,
            "title": title,
            "about": _kept_about(about),
            "ended": ended,
            "at": time.time(),
        }
        _write(rt, state, {"question": question})
    except Exception:  # noqa: BLE001 - the answer stands whether or not the thread can show it later
        _log.error("a worker's question was not kept", exc_info=True)


def _kept_about(about: Mapping[str, Any]) -> dict[str, Any]:
    return dict(about) if len(json.dumps(about)) <= ABOUT_MAX else _without_rows(about)


def _without_rows(about: Mapping[str, Any]) -> dict[str, Any]:
    masked = {"masked": about["masked"]} if "masked" in about else {}
    return {"files": [_kept_file(f) for f in about.get("files") or []], "cut": True} | masked


def _within(questions: Sequence[dict[str, Any]], room: int) -> None:
    whole = True
    for question in reversed(questions):
        about = question.get("about")
        if not isinstance(about, dict):
            continue
        whole = whole and len(json.dumps(about)) <= room
        if not whole:
            about = _without_rows(about)
            if len(json.dumps(about)) > room:
                about = {"files": [], "cut": True}
            question["about"] = about
        room = max(0, room - len(json.dumps(about)))


def _kept_file(file: Mapping[str, Any]) -> dict[str, Any]:
    gone = file.get("hidden") or {"lines": sum(1 for sign, _, _ in file["rows"] if sign != " ")}
    return {**file, "rows": [], "hidden": gone}


def dispatch_refused(rt: Runtime, state: SessionState, args: Mapping[str, Any], code: str) -> None:
    from .hooks import tool_called_payload

    digest = tool_called_payload("", "dispatch", "ok", 0, args)["args_sha256"]
    try:
        _write(rt, state, {"refused": {"args_sha256": digest, "code": code}})
    except OSError:
        _log.error("a refused dispatch was not recorded", exc_info=True)


def _refusals(rt: Runtime, state: SessionState, dispatches: Mapping[str, str]) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for event in rt.ledger(state).read():
        call = event["payload"]
        if event["type"] != "tool.called" or call.get("role") == "worker" or not call.get("tool_call_id"):
            continue
        code = str(call.get("reason") or call.get("error_code") or "") if call.get("status") == "blocked" else None
        if code is None and call.get("tool") == "dispatch":
            code = dispatches.get(str(call.get("args_sha256")))
        if code is not None:
            out.append({"tool_call_id": str(call["tool_call_id"]), "tool": str(call.get("tool") or ""), "code": code})
    return out[-MAX_BOOK:]


def _with_workers(turn: dict[str, Any], workers: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    kept: list[dict[str, Any]] = [dict(c) for c in turn.get("children") or [] if isinstance(c, Mapping)]
    known = {c.get("child_session_id"): c for c in kept}
    for worker in workers:
        found = known.get(worker["child_session_id"])
        if found is not None:
            found.update(worker)
        elif turn.get("turn_id") and worker.get("turn_id") == turn["turn_id"]:
            kept.append(dict(worker))
    return {**turn, "children": kept} if kept else turn


def models(rt: Runtime, state: SessionState) -> dict[str, Any]:
    out: list[dict[str, Any]] = []
    workers: list[dict[str, Any]] = []
    questions: dict[str, list[dict[str, Any]]] = {}
    asked_all: list[dict[str, Any]] = []
    dispatches: dict[str, str] = {}
    try:
        text = book_path(rt, state).read_text(encoding="utf-8")
    except FileNotFoundError:
        text = ""
    except OSError:
        _log.error("the turn book could not be read", exc_info=True)
        return {"turns": []}
    for line in text.splitlines():
        try:
            item = json.loads(line)
        except ValueError:
            continue
        worker = item.get("worker") if isinstance(item, dict) else None
        if isinstance(worker, Mapping) and isinstance(worker.get("child_session_id"), str):
            workers.append(dict(worker))
            continue
        question = item.get("question") if isinstance(item, dict) else None
        if isinstance(question, dict):
            asked_all.append(question)
            questions.setdefault(str(question.get("child_session_id")), []).append(question)
            continue
        refused = item.get("refused") if isinstance(item, dict) else None
        if isinstance(refused, Mapping):
            dispatches[str(refused.get("args_sha256"))] = str(refused.get("code") or "")
            continue
        if isinstance(item, dict) and isinstance(item.get("model"), str) and isinstance(item.get("row_ids"), list):
            out.append(item)
    _within(asked_all, REPLY_MAX)
    for ended in workers:
        if ended["child_session_id"] in questions:
            ended["asked"] = questions[ended["child_session_id"]]
    return {"turns": [_with_workers(turn, workers) for turn in out[-MAX_BOOK:]]} | _refused_calls(rt, state, dispatches)


def _refused_calls(rt: Runtime, state: SessionState, dispatches: Mapping[str, str]) -> dict[str, Any]:
    try:
        found = _refusals(rt, state, dispatches)
    except Exception:  # noqa: BLE001 - who answered is still told when the refusals cannot be read
        _log.error("the refused calls could not be read", exc_info=True)
        return {}
    return {"refused": found} if found else {}
