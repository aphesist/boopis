from __future__ import annotations

import shlex
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .. import _vendor
from ..hx import HxClient
from .sandboxrun import NOT_RUN, CommandRun, run_gate_command

cp_gates: Any = _vendor.load("gates")
LaneContract: Any = _vendor.load("contracts").LaneContract
_interfaces: Any = _vendor.load("interfaces")
Submission: Any = _vendor.load("interfaces").Submission
GateResult: Any = _interfaces.GateResult

ENFORCEMENT = NOT_RUN
NO_GATE = "gate_missing"


def fnmatch_variants(globs: Sequence[str]) -> tuple[str, ...]:
    out: list[str] = []
    for glob in globs:
        pat = glob.removeprefix("./")
        pat = pat.replace("/**", "/*")
        if pat.startswith("**/"):
            rest = pat[3:]
            out += [rest, "*/" + rest]
        else:
            out.append(pat)
            if "/" not in pat:
                out.append("*/" + pat)
    return tuple(dict.fromkeys(out))


def parse_command(command: str, *, posix: bool = True) -> list[str]:
    argv = shlex.split(command, posix=posix)
    if not argv:
        raise ValueError("the gate command is empty")
    return argv


@dataclass(frozen=True, slots=True)
class GateRunner:
    client: HxClient | None
    allow_unsandboxed: bool = False
    git_metadata: bool = False


@dataclass(frozen=True, slots=True)
class GateRun:
    results: list[Any]
    payload: dict[str, Any]

    @property
    def passed(self) -> bool:
        return self.results[-1].verdict == "pass"

    @property
    def blocked_by(self) -> Any:
        last = self.results[-1]
        return last if last.verdict == "block" else None


def protected_hashes(workspace: Path, protected: Sequence[str], task_id: str) -> dict[str, str]:
    return cp_gates.hash_protected_files(workspace, _contract(task_id, None, protected))


def _contract(task_id: str, allowed: Sequence[str] | None, protected: Sequence[str]) -> Any:
    return LaneContract(
        lane_id="ship",
        task_id=task_id,
        allowed=tuple(allowed) if allowed else ("*",),
        protected=fnmatch_variants(protected),
    )


def _with_evidence(result: Any, extra: Mapping[str, Any]) -> Any:
    return GateResult(result.gate, result.verdict, result.reason, {**result.evidence, **extra})


def run_gate(
    *,
    task_id: str,
    workspace: Path,
    touched: Mapping[str, str],
    original: Mapping[str, str],
    before_hashes: Mapping[str, str],
    protected: Sequence[str],
    allowed: Sequence[str] | None,
    command: Sequence[str] | None,
    timeout: float,
    runner: GateRunner,
) -> GateRun:
    contract = _contract(task_id, allowed, protected)
    submission = Submission(task_id, dict(touched))
    current = cp_gates.hash_protected_files(workspace, contract)
    tiers = tuple(
        t
        for t in cp_gates.required_tiers(submission, contract, escalated=False, original=original)
        if t != cp_gates.T1_PRIVATE
    )
    common: dict[str, Any] = {
        "tests_sha256": cp_gates.protected_digest(before_hashes),
        "tiers": list(tiers),
        "blast_radius": {
            "manifests": cp_gates.touches_manifest(submission),
            "changed_lines": cp_gates.changed_lines(submission, original),
            "max_changed_lines": cp_gates.DEFAULT_MAX_CHANGED_LINES,
        },
        "enforcement": ENFORCEMENT,
    }
    results: list[Any] = []
    enforcement = NOT_RUN
    for tier in tiers:
        if tier == cp_gates.T0_SCOPE:
            res = cp_gates.scope_gate(submission, contract, test_hashes=before_hashes, current_hashes=current)
        elif tier == cp_gates.T0_VISIBLE:
            res, enforcement = _tests(workspace, command, timeout, runner)
        else:
            res = cp_gates.review_gate(submission, contract, None, missing_reviewer="skip")
        results.append(res)
        if res.verdict == "block":
            break
    common["enforcement"] = enforcement
    results = [_with_evidence(r, common) for r in results]
    payload = cp_gates.decision_payload(task_id, results)
    payload["enforcement"] = enforcement
    return GateRun(results, payload)


def _tests(workspace: Path, command: Sequence[str] | None, timeout: float, runner: GateRunner) -> tuple[Any, str]:
    if command is None:
        return GateResult(
            cp_gates.T0_VISIBLE, "pass", "", {"tests": {"status": "not_configured", "command": None}}
        ), NOT_RUN
    ran: CommandRun = run_gate_command(
        runner.client,
        command,
        workspace,
        timeout=timeout,
        allow_unsandboxed=runner.allow_unsandboxed,
        git_metadata=runner.git_metadata,
    )
    return _verdict(ran, timeout), ran.enforcement


def _verdict(ran: CommandRun, timeout: float) -> Any:
    result = ran.result
    evidence: dict[str, Any] = {"tests": result.summary()}
    if ran.detail:
        evidence["sandbox"] = dict(ran.detail)
    if ran.withheld:
        evidence["secret_files_left_out"] = ran.withheld
    if result.passed:
        return GateResult(cp_gates.T0_VISIBLE, "pass", "", evidence)
    if result.timed_out:
        reason = f"timed out after {timeout}s"
    elif result.returncode is None:
        reason = "test command could not start"
    else:
        counts = ", ".join(f"{k}={v}" for k, v in sorted(result.counts.items()))
        reason = f"exit code {result.returncode}" + (f" ({counts})" if counts else "")
    if ran.hint:
        reason += f"; {ran.hint}"
    return GateResult(cp_gates.T0_VISIBLE, "block", reason, evidence)


def blocked_payload(task_id: str, gate: str, reason: str, evidence: Mapping[str, Any] | None = None) -> dict[str, Any]:
    payload = cp_gates.decision_payload(task_id, [GateResult(gate, "block", reason, dict(evidence or {}))])
    payload["enforcement"] = ENFORCEMENT
    return payload  # type: ignore[no-any-return]


def scope_block_payload(task_id: str, paths: Sequence[str], protected: bool) -> dict[str, Any]:
    why = "protected" if protected else "out_of_scope"
    violations = [{"path": p, "reason": why} for p in paths]
    evidence = {
        "tests_sha256": cp_gates.protected_digest({}),
        "test_files": 0,
        "touched": sorted(paths),
        "violations": violations,
        "source": "hx txn.validate (nothing was written)",
    }
    return blocked_payload(task_id, cp_gates.T0_SCOPE, "; ".join(f"{p}: {why}" for p in paths), evidence)


def disabled_payload(task_id: str) -> dict[str, Any]:
    return {
        "task_id": task_id,
        "verdict": "pass",
        "gate": "disabled",
        "reason": "the gate is switched off for this session",
        "tests_sha256": None,
        "gates": [],
        "enforcement": "none",
    }
