from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from ..errors import InvalidParamsError
from ..hooks import runtime
from ..ledger.store import LedgerEvent
from ..util.log import get_logger

log = get_logger("rpc.checkpoints")


def session_id_of(params: Mapping[str, Any], session_id: str | None) -> str:
    sid = params.get("session_id") or session_id
    if not isinstance(sid, str) or not sid:
        raise InvalidParamsError("session_id is required")
    return sid


def checkpoints_of(events: Sequence[LedgerEvent]) -> list[dict[str, Any]]:
    applied = {e["payload"]["ship_id"]: e for e in events if e["type"] == "ship.applied"}
    out: list[dict[str, Any]] = []
    for event in events:
        if event["type"] != "checkpoint.committed":
            continue
        payload = event["payload"]
        ship = applied.get(payload["ship_id"])
        entry: dict[str, Any] = {
            "ship_id": payload["ship_id"],
            "commit": payload["commit"],
            "ref": payload["ref"],
            "files": [f["path"] for f in ship["payload"]["files"]] if ship else [],
            "ts": event["ts"],
        }
        entry["kind"] = "rewind" if ship is not None and ship["payload"].get("kind") == "rewind" else "ship"
        for key in ("task_id", "turn_id", "rewind_to"):
            if ship is not None and key in ship["payload"]:
                entry[key] = ship["payload"][key]
        out.append(entry)
    return out


def unsaved_of(events: Sequence[LedgerEvent]) -> list[dict[str, Any]]:
    passed: dict[str, dict[str, Any]] = {}
    latest: dict[str, dict[str, Any]] = {}
    for event in events:
        payload = event["payload"]
        if event["type"] == "ship.applied" and "task_id" in payload:
            entry = {"ship_id": payload["ship_id"], "files": [f["path"] for f in payload["files"]], "ts": event["ts"]}
            latest[payload["task_id"]] = entry | {k: payload[k] for k in ("task_id", "turn_id") if k in payload}
        elif event["type"] == "gate.decided" and payload.get("verdict") == "pass" and payload["task_id"] in latest:
            entry = latest[payload["task_id"]]
            passed[entry["ship_id"]] = entry
        elif event["type"] in ("ship.restored", "checkpoint.committed"):
            passed.pop(payload["ship_id"], None)
    return list(passed.values())


def folder_of(state_cwd: str, events: Sequence[LedgerEvent]) -> str:
    if state_cwd:
        return state_cwd
    for event in events:
        if event["type"] == "session.opened" and isinstance(event["payload"].get("cwd"), str):
            return str(event["payload"]["cwd"])
    return ""


def checkpoint_list(params: Mapping[str, Any], *, session_id: str | None = None, **_: Any) -> dict[str, Any]:
    sid = session_id_of(params, session_id)
    chain = params.get("chain", False)
    if not isinstance(chain, bool):
        raise InvalidParamsError("chain must be a boolean", data={"found": repr(chain)})
    rt = runtime()
    if not chain:
        events = rt.ledger(rt.state(sid)).read()
        return {
            "checkpoints": [c | {"session_id": sid} for c in checkpoints_of(events)],
            "unsaved": [u | {"session_id": sid} for u in unsaved_of(events)],
        }
    from .continuation import chain_of

    out: list[dict[str, Any]] = []
    unsaved: list[dict[str, Any]] = []
    for part, events in chain_of(rt, sid):
        out.extend(c | {"session_id": part} for c in checkpoints_of(events))
        unsaved.extend(u | {"session_id": part} for u in unsaved_of(events))
    return {"checkpoints": out, "unsaved": unsaved}


def checkpoint_rewind(params: Mapping[str, Any], *, session_id: str | None = None, **_: Any) -> dict[str, Any]:
    from ..ship.rewind import rewind

    sid = session_id_of(params, session_id)
    if "ship_id" not in params:
        raise InvalidParamsError("ship_id is required (a kept ship's id, or null for before the session's changes)")
    ship_id = params["ship_id"]
    if ship_id is not None and (not isinstance(ship_id, str) or not ship_id):
        raise InvalidParamsError("ship_id must be a ship id or null", data={"found": repr(ship_id)})
    dry_run = params.get("dry_run", False)
    if not isinstance(dry_run, bool):
        raise InvalidParamsError("dry_run must be a boolean")
    expect = params.get("expect_head")
    if expect is not None and (not isinstance(expect, str) or not expect):
        raise InvalidParamsError("expect_head must be a ship id or a commit")
    if params.get("conversation", False) is not False:
        raise InvalidParamsError("rewinding the conversation is not available yet: only files can be rewound")
    rt = runtime()
    return rewind(rt, rt.state(sid), ship_id, dry_run=dry_run, expect_head=expect)


def checkpoint_diff(params: Mapping[str, Any], *, session_id: str | None = None, **_: Any) -> dict[str, Any]:
    from ..ship.checkpoint import CheckpointError, diff_between, tree_before
    from ..ship.diffview import parse_unified

    sid = session_id_of(params, session_id)
    wanted = params.get("ship_id")
    if wanted is not None and not isinstance(wanted, str):
        raise InvalidParamsError("ship_id must be a string", data={"found": repr(wanted)})
    rt = runtime()
    state = rt.state(sid)
    events = rt.ledger(state).read()
    kept = checkpoints_of(events)
    if wanted is not None:
        kept = [c for c in kept if c["ship_id"] == wanted]
        if not kept:
            raise InvalidParamsError(f"no kept ship {wanted!r} in this session")
    unsaved = sorted({path for u in unsaved_of(events) for path in u["files"]}) if wanted is None else []
    empty = {"files": [], "truncated": False} | ({"unsaved": unsaved} if unsaved else {})
    if not kept:
        return empty
    folder = folder_of(state.cwd, events)
    if not folder or not Path(folder).is_dir():
        return empty | {"unavailable": "This session's folder is gone."}
    root = Path(folder)
    head = kept[-1]["commit"]
    try:
        base = tree_before(root, [c["commit"] for c in kept])
        diff = parse_unified(diff_between(root, base, head))
    except CheckpointError as exc:
        log.warning("the session's diff could not be read: %s", exc)
        return empty | {"unavailable": "The changes could not be read."}
    return empty | {"ship_id": kept[-1]["ship_id"] if wanted else None, "base": base, "head": head, **diff}
