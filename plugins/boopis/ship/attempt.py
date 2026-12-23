from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from ..errors import HxCallError
from ..governance.handover import Failure
from ..governance.links import WorkerLink
from ..governance.state import SCOPE_GATE
from ..hx.types import PathsData
from ..session import Runtime, SessionState
from . import gate as gate_mod
from . import results as out

SCOPE_CODES = ("hx.txn.scope_violation", "hx.txn.protected_path")


def gate_tags(worker: WorkerLink) -> dict[str, Any]:
    return {"attempt": worker.attempt, "tier": worker.tier}


def conclude(worker: WorkerLink, run: gate_mod.GateRun | None) -> None:
    if run is None:
        worker.verdict, worker.gate = "pass", "disabled"
        return
    worker.verdict, worker.gate = run.results[-1].verdict, run.results[-1].gate


def failure_of(
    worker: WorkerLink, gate: str, reason: str, output: str, diff: str, evidence: Mapping[str, Any]
) -> Failure:
    violations = evidence.get("violations") or ()
    paths = tuple(str(v["path"]) for v in violations if isinstance(v, Mapping))  # pyright: ignore[reportUnknownVariableType]
    return Failure(
        tier=worker.tier,
        attempt=worker.attempt,
        gate=gate,
        reason=reason,
        output=output,
        diff=diff,
        paths=paths,
        scope_only=gate == SCOPE_GATE,
    )


def reject_before_write(
    rt: Runtime, state: SessionState, worker: WorkerLink, exc: HxCallError, protected: Sequence[str]
) -> dict[str, Any] | None:
    if exc.code not in SCOPE_CODES:
        return None
    paths = list(PathsData.from_wire(exc.data).paths) if "paths" in exc.data else []
    ledger = rt.ledger(state)
    ledger.append(
        "task.submitted",
        worker.actor,
        {"task_id": worker.task_id, "attempt": worker.attempt, "tier": worker.tier, "files": sorted(paths)},
    )
    payload = gate_mod.scope_block_payload(worker.task_id, paths, exc.code.endswith("protected_path"))
    ledger.append("gate.decided", "gate", payload | gate_tags(worker))
    worker.verdict, worker.gate = "block", SCOPE_GATE
    worker.failure = failure_of(worker, SCOPE_GATE, payload["reason"], "", "", payload["gates"][0]["evidence"])
    what = "protected" if exc.code.endswith("protected_path") else "outside the allowed scope"
    result = out.blocked(exc.code, paths, f"Nothing was written: these paths are {what}.")
    result["attempt_over"] = worker.closed_reason()
    return result
