from __future__ import annotations

from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any

from ...util.log import get_logger
from ..activation import HookEntry, Refusal
from ..data import limit
from .decision import blocks_unrun, interpret, refused
from .results import Outcome, Verdict, combine
from .runner import HookEnv, effective_timeout, run_hook

_log = get_logger("compat.hooks")


@dataclass(frozen=True, slots=True)
class Job:
    entry: HookEntry
    payload: dict[str, Any]
    call_index: int = 0


@dataclass(frozen=True, slots=True)
class JobResult:
    job: Job
    outcome: Outcome
    verdict: Verdict
    clamped: bool = False


Recheck = Callable[[HookEntry], HookEntry | Refusal]


def _run_one(job: Job, env: HookEnv, callback_limit_s: float, recheck: Recheck) -> JobResult:
    entry = job.entry
    judged = recheck(entry)
    if isinstance(judged, Refusal):
        refusal = judged
        line = f"{entry.hook_id} was not run: {refusal.reason}"
        _log.warning(line)
        outcome = Outcome(entry.hook_id, None, error=refusal.reason)
        if refusal.withdrawn or not blocks_unrun(entry.hook.event):
            return JobResult(job, outcome, Verdict(errors=(line,)))
        return JobResult(job, outcome, refused(entry.hook.event, outcome, entry.hook.handler, line))
    entry = judged
    timeout, clamped = effective_timeout(entry.hook, callback_limit_s)
    outcome = run_hook(entry.hook, entry.hook_id, job.payload, env, timeout)
    if clamped:
        _log.debug("%s: timeout clamped to %.0fs by plugins.hook_callback_timeout", entry.hook_id, timeout)
    return JobResult(job, outcome, interpret(entry.hook.event, outcome, entry.hook.handler), clamped)


def run_jobs(
    jobs: Sequence[Job], env: HookEnv, callback_limit_s: float, recheck: Recheck = lambda e: e
) -> list[JobResult]:
    if not jobs:
        return []
    if len(jobs) == 1:
        return [_run_one(jobs[0], env, callback_limit_s, recheck)]
    workers = min(len(jobs), int(limit("max_parallel_hooks")))
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="hx-hook") as pool:
        futures = [pool.submit(_run_one, j, env, callback_limit_s, recheck) for j in jobs]
        return [f.result() for f in futures]


def verdict_of(results: Sequence[JobResult]) -> Verdict:
    return combine([r.verdict for r in results])
