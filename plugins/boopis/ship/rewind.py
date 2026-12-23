from __future__ import annotations

import base64
import hashlib
import subprocess
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from ..config import load_project
from ..errors import BoopisError, HxCallError, InvalidParamsError
from ..hx.types import ApplyParams, ApplyResult, DeleteEdit, JournalRef, PathsData, PutEdit, RecoverParams
from ..session import Runtime, SessionState
from ..util.proc import safe_env
from .checkpoint import CheckpointError, commit_checkpoint, parent_of, rev_of, run_git, tree_before, work_tree
from .common import T_APPLY, T_DISCARD, T_RESTORE, effective_protected, file_entries, log
from .digest import changed_since, folder_state, record_fields
from .recover import journal_dir

MAX_NAMED = 5
WORKING = "Rewind when this turn has finished."
MOVED = "This session changed since you looked; look again."
OTHER_FOLDER = "That change was made in another folder."
OTHER_SESSION = "Another session is working in this folder."
SINCE = "after this session's last change"


class Refused(Exception):
    def __init__(self, why: str, isolation: str = "refused") -> None:
        super().__init__(why)
        self.why = why
        self.isolation = isolation


def owned_worktree(session_id: str, folder: str) -> bool:
    del session_id, folder
    return False


def _named(paths: Sequence[str]) -> str:
    shown = ", ".join(paths[:MAX_NAMED])
    return shown + (f" and {len(paths) - MAX_NAMED} more" if len(paths) > MAX_NAMED else "")


def kept_in_folder(rt: Runtime, state: SessionState) -> list[dict[str, Any]]:
    from ..rpc.checkpoints import checkpoints_of, folder_of
    from ..rpc.continuation import chain_of

    out: list[dict[str, Any]] = []
    for part, events in chain_of(rt, state.session_id):
        folder = folder_of(state.cwd if part == state.session_id else "", events)
        committed = {e["payload"]["ship_id"]: e["payload"] for e in events if e["type"] == "checkpoint.committed"}
        applied = {e["payload"]["ship_id"]: e["payload"]["files"] for e in events if e["type"] == "ship.applied"}
        for entry in checkpoints_of(events):
            out.append(
                entry
                | {
                    "session_id": part,
                    "folder": folder,
                    "committed": committed.get(entry["ship_id"], {}),
                    "before": {f["path"]: f["sha256_before"] for f in applied.get(entry["ship_id"], [])},
                }
            )
    return out


def folder_now(rt: Runtime, state: SessionState) -> str:
    from ..rpc.checkpoints import folder_of

    return state.cwd or folder_of("", rt.ledger(state).read())


def unsaved_in_folder(rt: Runtime, state: SessionState) -> list[dict[str, Any]]:
    from ..rpc.checkpoints import folder_of, unsaved_of
    from ..rpc.continuation import chain_of

    out: list[dict[str, Any]] = []
    here = folder_now(rt, state)
    for part, events in chain_of(rt, state.session_id):
        if folder_of(state.cwd if part == state.session_id else "", events) == here:
            out.extend(unsaved_of(events))
    return out


def _paths_of(ships: Sequence[Mapping[str, Any]]) -> list[str]:
    return sorted({path for ship in ships for path in ship["files"]})


def rewind_view(rt: Runtime, state: SessionState) -> dict[str, Any]:
    if rt.hx_client() is None:
        return {"ok": False, "why": "the hx binary was not found, so nothing can be rewound"}
    cwd = folder_now(rt, state)
    if not cwd:
        return {"ok": False, "why": "the session's folder is not known yet"}
    if not Path(cwd).is_dir():
        return {"ok": False, "why": "This session's folder is gone."}
    try:
        work_tree(Path(cwd))
    except CheckpointError as exc:
        return {"ok": False, "why": exc.why}
    if state.running:
        return {"ok": False, "why": WORKING}
    return {"ok": True}


def _blob(root: Path, commit: str, prefix: str, rel: str) -> tuple[str, bytes] | None:
    listed = run_git(root, ["ls-tree", "-z", "--full-tree", commit, "--", prefix + rel], strip=False)
    item = listed.split("\0")[0]
    if not item:
        return None
    meta, _ = item.split("\t", 1)
    mode, kind, sha = meta.split(" ")
    if kind != "blob" or mode not in ("100644", "100755"):
        raise Refused(f"{rel} is not a regular file in that checkpoint, so it cannot be rewound.")
    data = _bytes(root, sha)
    return mode, data


def _bytes(root: Path, sha: str) -> bytes:
    done = subprocess.run(  # noqa: S603 - a vector, no shell; the id comes from git's own ls-tree
        ["git", "-c", "core.fsmonitor=false", "cat-file", "blob", sha],  # noqa: S607 - as checkpoint.py's git
        cwd=root,
        env=safe_env(
            {"GIT_TERMINAL_PROMPT": "0", "GIT_OPTIONAL_LOCKS": "0", "GIT_CONFIG_NOSYSTEM": "1", "LC_ALL": "C"}
        ),
        capture_output=True,
        timeout=30,
        check=False,
    )
    if done.returncode != 0:
        raise CheckpointError(f"git cat-file failed: {done.stderr.decode('utf-8', 'replace').strip()[:200]}")
    return done.stdout


def _was_kept(after: Sequence[Mapping[str, Any]], rel: str, want: tuple[str, bytes] | None) -> None:
    for ship in after:
        if rel in ship["before"]:
            found = hashlib.sha256(want[1]).hexdigest() if want is not None else None
            if found != ship["before"][rel]:
                raise Refused(f"Nothing was rewound: {rel} had changes that this older checkpoint did not keep.")
            return


def _guard(rt: Runtime, state: SessionState, root: Path, head: Mapping[str, Any], lost: Sequence[str]) -> str:
    for other in rt.live_states():
        if other is state or other.cwd != str(root):
            continue
        if other.running or rt.cascades.active(other.session_id) is not None:
            raise Refused(OTHER_SESSION)
    if owned_worktree(state.session_id, str(root)):
        return "own_worktree"
    committed = head.get("committed") or {}
    recorded = committed.get("folder_digest")
    if not isinstance(recorded, str):
        raise Refused(f"How this folder was {SINCE} was not recorded.")
    digest, now = folder_state(root)
    if digest != recorded:
        paths = changed_since(committed.get("folder_entries"), now)
        if paths and set(paths) <= set(lost):
            raise Refused(f"This session changed {_named(paths)} without a checkpoint after this.")
        if paths:
            raise Refused(f"{_named(paths)} changed {SINCE}.")
        if paths is not None:
            raise Refused(f"A commit or a checkout was made in this folder {SINCE}.")
        raise Refused(f"Files changed in this folder {SINCE}.")
    return "shared_unchanged"


def rewind(
    rt: Runtime, state: SessionState, ship_id: str | None, *, dry_run: bool = False, expect_head: str | None = None
) -> dict[str, Any]:
    try:
        return _rewind(rt, state, ship_id, dry_run, expect_head)
    except Refused as exc:
        return {"status": "refused", "isolation": exc.isolation, "why": exc.why, "files": []}
    except CheckpointError as exc:
        log.warning("rewind refused: %s", exc)
        return {
            "status": "refused",
            "isolation": "refused",
            "why": "Nothing was rewound: the checkpoints could not be read.",
            "files": [],
        }


def _rewind(
    rt: Runtime, state: SessionState, ship_id: str | None, dry_run: bool, expect_head: str | None
) -> dict[str, Any]:
    client = rt.hx_client()
    if client is None:
        raise Refused("The hx binary was not found, so nothing can be rewound.")
    if state.running or rt.cascades.active(state.session_id) is not None:
        raise Refused(WORKING)
    cwd = folder_now(rt, state)
    if not cwd or not Path(cwd).is_dir():
        raise Refused("The session's folder is not known, so nothing can be rewound.")
    root = Path(cwd)
    kept = kept_in_folder(rt, state)
    here = [k for k in kept if k["folder"] == cwd]
    lost = unsaved_in_folder(rt, state)
    if not here and lost:
        raise Refused(f"This session changed {_named(_paths_of(lost))} without a checkpoint.")
    if not here:
        return {
            "status": "nothing_to_do",
            "isolation": "refused",
            "files": [],
            "why": "This session has no kept change here.",
        }
    head = here[-1]
    if ship_id is None:
        target = parent_of(root, here[0]["commit"])
        if target is None:
            raise Refused("The first checkpoint has no parent commit to go back to.")
        rewind_to = "base"
        after = here
        since = ""
    else:
        found = [k for k in kept if k["ship_id"] == ship_id]
        if not found:
            raise InvalidParamsError(f"no kept ship {ship_id!r} in this session")
        if found[-1]["folder"] != cwd:
            raise Refused(OTHER_FOLDER)
        target = found[-1]["commit"]
        rewind_to = ship_id
        after = here[here.index(found[-1]) + 1 :]
        since = found[-1]["ts"]
    if expect_head is not None and expect_head not in (head["ship_id"], head["commit"]):
        raise Refused(MOVED)
    was = tree_before(root, [k["commit"] for k in after]) if after else target
    raw = run_git(
        root, ["diff", "--name-only", "-z", "--no-renames", "--relative", was, head["commit"], "--"], strip=False
    )
    paths = sorted(p for p in raw.split("\0") if p) if after else []
    left = _paths_of([u for u in lost if u["ts"] > since])
    if not paths and left:
        raise Refused(f"This session changed {_named(left)} without a checkpoint.")
    if not paths:
        return {
            "status": "nothing_to_do",
            "isolation": "shared_unchanged",
            "from_commit": head["commit"],
            "to_commit": target,
            "files": [],
        }
    isolation = _guard(rt, state, root, head, _paths_of([u for u in lost if u["ts"] > head["ts"]]))
    prefix = run_git(root, ["rev-parse", "--show-prefix"])
    edits: list[PutEdit | DeleteEdit] = []
    files: list[dict[str, str]] = []
    for rel in paths:
        want = _blob(root, was, prefix, rel)
        now = _blob(root, head["commit"], prefix, rel)
        _was_kept(after, rel, want)
        expect = hashlib.sha256(now[1]).hexdigest() if now else "absent"
        if want is None:
            edits.append(DeleteEdit(path=rel, expect_sha256=expect if now else None))
            files.append({"path": rel, "action": "delete"})
        else:
            edits.append(
                PutEdit(path=rel, content_b64=base64.b64encode(want[1]).decode(), mode=want[0], expect_sha256=expect)
            )
            files.append({"path": rel, "action": "restore" if now else "recreate"})
    result: dict[str, Any] = {
        "isolation": isolation,
        "from_commit": head["commit"],
        "to_commit": target,
        "files": files,
    }
    stays = [p for p in left if p not in paths]
    if stays:
        result["unsaved"] = stays
    if dry_run:
        return {"status": "planned", **result}
    return _apply(rt, state, client, root, edits, result, head, rewind_to)


def _apply(
    rt: Runtime,
    state: SessionState,
    client: Any,
    root: Path,
    edits: Sequence[PutEdit | DeleteEdit],
    result: dict[str, Any],
    head: Mapping[str, Any],
    rewind_to: str,
) -> dict[str, Any]:
    from ..ledger import ledger_filename

    journals = journal_dir(rt.home, ledger_filename(state.session_id).removesuffix(".jsonl"))
    loaded = load_project(str(root), rt.home) if state.project is None else None
    protected = effective_protected(state, loaded)
    allowed = list(state.allowed) if state.allowed else None
    params = ApplyParams(
        root=str(root), journal_dir=str(journals), edits=list(edits), allowed=allowed, protected=protected
    )
    try:
        applied = ApplyResult.from_wire(client.request("txn.apply", params.to_wire(), timeout=T_APPLY))
    except HxCallError as exc:
        named = PathsData.from_wire(exc.data).paths if "paths" in exc.data else []
        if exc.code == "hx.txn.changed_since":
            raise Refused(f"{_named(named)} changed {SINCE}.") from exc
        if exc.code in ("hx.txn.protected_path", "hx.txn.scope_violation"):
            what = "protected" if exc.code.endswith("protected_path") else "outside this session's scope"
            raise Refused(f"Nothing was rewound: these files are {what}: {_named(named)}.") from exc
        if exc.code == "hx.txn.workspace_busy":
            raise Refused("A change is being written in this folder; try again in a moment.") from exc
        raise Refused(f"Nothing was rewound: {exc.message}") from exc
    ship_id = applied.journal_id
    ref = JournalRef(journal_dir=str(journals), journal_id=ship_id, root=str(root))
    applied_written = False
    try:
        payload: dict[str, Any] = {
            "ship_id": ship_id,
            "files": file_entries(applied.files),
            "journal_id": ship_id,
            "kind": "rewind",
            "rewind_to": rewind_to,
            "from_commit": result["from_commit"],
            "to_commit": result["to_commit"],
            "decided_by": "user",
            "surface": state.surface,
        }
        if state.track.turn_id:
            payload["turn_id"] = state.track.turn_id
        rt.ledger(state).append("ship.applied", "user", payload)
        applied_written = True
        checkpoint = commit_checkpoint(root, state.session_id, applied.files, f"boopis rewind {ship_id} to {rewind_to}")
        rt.ledger(state).append(
            "checkpoint.committed",
            "plugin",
            {"ship_id": ship_id, "ref": checkpoint.ref, "commit": checkpoint.commit} | record_fields(root),
        )
    except (BoopisError, CheckpointError) as exc:
        _undo(rt, state, client, ref, ship_id, applied_written, str(exc))
        why = exc.message if isinstance(exc, BoopisError) else str(exc)
        raise Refused(f"Nothing was rewound: the change could not be recorded, so it was undone ({why}).") from exc
    try:
        client.request("txn.discard", ref.to_wire(), timeout=T_DISCARD)
    except BoopisError:
        log.warning("the rewind's journal %s was not discarded; the change stands", ship_id, exc_info=True)
    out = {
        "status": "rewound",
        **result,
        "rewind_ship_id": ship_id,
        "rewind_to": rewind_to,
        "undo": {"ship_id": head["ship_id"]},
    }
    _notice(state, root, rewind_to, result)
    try:
        rt.ctx.emit_to_session(state.session_id, "checkpoint.rewound", dict(out))
    except Exception:  # noqa: BLE001 - the change stands; a client that missed it reads checkpoint.list
        log.warning("checkpoint.rewound not delivered", exc_info=True)
    return out


def _undo(
    rt: Runtime, state: SessionState, client: Any, ref: JournalRef, ship_id: str, written: bool, reason: str
) -> None:
    try:
        client.request("txn.restore", ref.to_wire(), timeout=T_RESTORE)
    except BoopisError:
        log.error(
            "the rewind %s could not be restored; recovery runs when the plugin next starts", ship_id, exc_info=True
        )
        try:
            client.request(
                "txn.recover", RecoverParams(journal_dir=ref.journal_dir, root=ref.root).to_wire(), timeout=60
            )
        except BoopisError:
            log.error("recovery of %s failed too", ship_id, exc_info=True)
        return
    if written:
        try:
            rt.ledger(state).append("ship.restored", "plugin", {"ship_id": ship_id, "reason": reason[:500]})
        except BoopisError:
            log.error("ship.restored not recorded for the rewind %s", ship_id)


def _tree(root: Path, commit: str) -> str | None:
    return rev_of(root, commit) and run_git(root, ["rev-parse", f"{commit}^{{tree}}"])


def _notice(state: SessionState, root: Path, rewind_to: str, result: Mapping[str, Any]) -> None:
    notice = state.rewound
    base = notice["base"] if notice else result["from_commit"]
    try:
        back = _tree(root, base) == _tree(root, result["to_commit"])
    except CheckpointError:
        back = False
    if back:
        state.rewound = None
        return
    names = sorted({*(notice["files"] if notice else []), *(f["path"] for f in result["files"])})
    state.rewound = {"base": base, "to": rewind_to, "files": names}


def notice_text(notice: Mapping[str, Any]) -> str:
    to = str(notice["to"])
    where = "before this session's changes" if to == "base" else f"after {to}"
    names: list[str] = list(notice["files"])
    undone = ", ".join(names[:10]) + (f" (and {len(names) - 10} more)" if len(names) > 10 else "")
    return (
        f'<boopis-rewound v="1" to="{to}">Files were put back to how they were {where}. Undone: {undone}. '
        "Read them again before editing.</boopis-rewound>"
    )
