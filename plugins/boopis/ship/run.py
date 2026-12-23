from __future__ import annotations

from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from ..errors import BoopisError, HxCallError, HxTimeoutError
from ..governance import consent
from ..governance.links import WorkerLink
from ..hx import HxClient
from ..hx.types import (
    ApplyParams,
    ApplyResult,
    Edit,
    PathsData,
    RecoverParams,
    ValidateParams,
    ValidateResult,
)
from ..session import Caller, Runtime, SessionState
from . import attempt as attempt_mod
from . import gate as gate_mod
from . import results as out
from .checkpoint import keep_originals
from .common import T_APPLY, T_VALIDATE, effective_protected, emit, log, read_text
from .edits import parse_edits
from .finish import after_apply
from .recover import journal_dir
from .sandboxrun import UNAVAILABLE_HINT, sandbox_problem

NOTHING = {"wrote_nothing": True}
MAX_ANNOUNCED = 20
WROTE_NOTHING = frozenset(
    {
        "hx.txn.apply_failed",
        "hx.txn.changed_since",
        "hx.txn.conflict",
        "hx.txn.invalid_root",
        "hx.txn.io_error",
        "hx.txn.limit_exceeded",
    }
)


IN_PROGRESS = (
    "your change from an earlier ship call is still being checked, and its result decides this attempt. Do not send "
    "it again: stop and say so in your short report."
)


def run_ship(
    rt: Runtime, state: SessionState, args: Mapping[str, Any], worker: WorkerLink | None = None
) -> dict[str, Any]:
    if worker is None:
        return _ship(rt, state, args, None)
    if not worker.shipping.acquire(blocking=False):
        return out.refused(IN_PROGRESS, "ship_in_progress")
    try:
        return _ship(rt, state, args, worker)
    finally:
        worker.shipping.release()


def _ship(rt: Runtime, state: SessionState, args: Mapping[str, Any], worker: WorkerLink | None) -> dict[str, Any]:
    try:
        result = _run(rt, state, args, worker)
        if result.get("wrote_nothing"):
            status = "refused" if result.get("status") in ("refused", "blocked") else "aborted_before_write"
            _announce(rt, state, args, status, result.get("code") or result["status"], result)
        elif "error" in result:
            _announce(rt, state, args, "unknown", result["code"], result)
        return result
    except HxTimeoutError as exc:
        _announce(rt, state, args, "unknown", exc.code, {})
        return out.error(exc) | {"note": "the outcome is unknown; recovery runs when the plugin next starts"}
    except BoopisError as exc:
        _announce(rt, state, args, "unknown", exc.code, {})
        return out.error(exc)
    except Exception as exc:  # noqa: BLE001 - a tool handler never raises into Hermes
        log.error("ship failed", exc_info=True)
        _announce(rt, state, args, "unknown", "hx.internal_error", {})
        return out.error(f"ship failed: {type(exc).__name__}: {exc}")


def _announce(
    rt: Runtime, state: SessionState, args: Mapping[str, Any], status: str, reason: str, result: Mapping[str, Any]
) -> None:
    raw = args.get("edits")
    items: list[Any] = raw if isinstance(raw, list) else []  # pyright: ignore[reportUnknownVariableType]
    asked = [e["path"] for e in items if isinstance(e, Mapping) and isinstance(e.get("path"), str)]
    failures = [{"path": f["path"], "kind": f["kind"]} for f in result.get("failures", ())]
    files = result.get("paths") or [f["path"] for f in failures if f["path"]] or asked
    emit(
        rt,
        state,
        {
            "ship_id": None,
            "status": status,
            "files": [{"path": p} for p in dict.fromkeys(files)][:MAX_ANNOUNCED],
            "reason": reason,
            "failures": failures[:MAX_ANNOUNCED],
        },
    )


def _run(rt: Runtime, state: SessionState, args: Mapping[str, Any], worker: WorkerLink | None) -> dict[str, Any]:
    client = rt.hx_client()
    if client is None:
        return out.error("the hx binary was not found, so nothing can be shipped", "hx.process.unavailable") | NOTHING
    edits, problems = parse_edits(args.get("edits"))
    if problems:
        return out.invalid(problems)
    root = Path(state.cwd)
    if not state.cwd or not root.is_dir():
        return out.error("the session's working directory is not known", "hx.config.invalid") | NOTHING
    project = state.project
    gate_on = state.gate_enabled is not False
    command_text = project.settings.gate_command if project else None
    if state.effective_mode == "governed" and gate_on and not command_text:
        return out.refused(
            "governed mode needs the project's gate command, and none is configured and trusted "
            "(gate.command in .hermes/boopis.yaml, approved by the user). Nothing was written.",
            gate_mod.NO_GATE,
        )
    try:
        argv = gate_mod.parse_command(command_text) if command_text else None
    except ValueError as exc:
        return out.refused(f"the gate command cannot be used: {exc}. Nothing was written.") | {"code": "gate_unusable"}
    if gate_on and argv is not None and not state.settings.gate.allow_unsandboxed:
        problem = sandbox_problem(client)
        if problem:
            return out.refused(f"the gate cannot run: {problem}. {UNAVAILABLE_HINT} Nothing was written.") | {
                "code": "gate_unavailable"
            }
    protected = effective_protected(state)
    scope = worker.scope if worker is not None else state.allowed
    allowed = list(scope) if scope else None
    journals = journal_dir(rt.home, _stem(rt, state))

    validate = ValidateParams(root=str(root), edits=edits, allowed=allowed, protected=protected)
    try:
        planned = ValidateResult.from_wire(client.request("txn.validate", validate.to_wire(), timeout=T_VALIDATE))
    except HxCallError as exc:
        return _before_write(rt, state, worker, exc, protected)
    if worker is not None:
        refused = _consent(rt, Caller(state, worker), args, root, edits, planned)
        if refused is not None:
            return refused
        try:
            again = ValidateResult.from_wire(client.request("txn.validate", validate.to_wire(), timeout=T_VALIDATE))
        except HxCallError as exc:
            return _before_write(rt, state, worker, exc, protected)
        if again != planned:
            return out.refused("the files changed in the meantime. Nothing was written.", "hx.txn.changed_since")
    original = {f.path: read_text(root / f.path) for f in planned.files if f.sha256_before is not None}
    kept = keep_originals(root, planned.files)
    before_hashes = gate_mod.protected_hashes(root, protected, "ship")

    apply = ApplyParams(root=str(root), journal_dir=str(journals), edits=edits, allowed=allowed, protected=protected)
    try:
        applied = ApplyResult.from_wire(client.request("txn.apply", apply.to_wire(), timeout=T_APPLY))
    except HxCallError as exc:
        return _before_write(rt, state, worker, exc, protected)
    except HxTimeoutError:
        _rollback_best_effort(client, journals, root)
        raise
    return after_apply(
        rt,
        state,
        client,
        root,
        applied,
        original,
        before_hashes,
        protected,
        allowed,
        argv,
        gate_on,
        journals,
        worker,
        kept,
    )


def _consent(
    rt: Runtime, caller: Caller, args: Mapping[str, Any], root: Path, edits: Sequence[Edit], planned: ValidateResult
) -> dict[str, Any] | None:
    decision = consent.decision_for(rt, caller, "ship", args)
    if decision.allowed:
        return None
    if decision.kind != "approve":
        return out.refused(decision.message, decision.reason)
    about = consent.about_change(rt, root, edits, planned.files)
    refusal = consent.ask(rt, caller, decision, consent.change_title(planned.files), about)
    if refusal is None:
        return None
    consent.record_refused(rt, caller, "ship", args, refusal)
    return consent.refuse(caller, refusal, over=True)


def _stem(rt: Runtime, state: SessionState) -> str:
    from ..ledger import ledger_filename

    return ledger_filename(state.session_id).removesuffix(".jsonl")


def _before_write(
    rt: Runtime, state: SessionState, worker: WorkerLink | None, exc: HxCallError, protected: Sequence[str]
) -> dict[str, Any]:
    if worker is not None:
        verdict = attempt_mod.reject_before_write(rt, state, worker, exc, protected)
        if verdict is not None:
            return verdict
    if exc.code == "hx.txn.aborted_before_write":
        return out.aborted(exc.data)
    if exc.code in ("hx.txn.scope_violation", "hx.txn.protected_path"):
        paths = PathsData.from_wire(exc.data).paths if "paths" in exc.data else []
        what = "protected" if exc.code.endswith("protected_path") else "outside the allowed scope"
        return out.blocked(exc.code, paths, f"Nothing was written: these paths are {what}.")
    if exc.code == "hx.txn.workspace_busy":
        return out.refused("another ship holds the workspace; try again in a moment") | {"code": exc.code}
    return out.error(exc.message, exc.code) | (NOTHING if exc.code in WROTE_NOTHING else {})


def _rollback_best_effort(client: HxClient, journals: Path, root: Path) -> None:
    try:
        client.request("txn.recover", RecoverParams(journal_dir=str(journals), root=str(root)).to_wire(), timeout=60)
    except BoopisError:
        log.error("rollback after an apply timeout failed", exc_info=True)
