from __future__ import annotations

import os
import tempfile
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .. import _vendor
from ..errors import BoopisError, HxCallError, SandboxUnavailableError
from ..hx import HxClient
from ..hx.types import (
    ExitedExitOutcome,
    RunResult,
    SandboxRunParams,
    SignaledExitOutcome,
    SpawnFailedExitOutcome,
    TimedOutExitOutcome,
)
from ..util.log import get_logger
from ..util.proc import ProcResult, run_captured, safe_env
from ..util.redact import redact_or_withhold
from .gatecopy import GateTree, build_copy, gate_data
from .toolchain import toolchain_for

_log = get_logger("ship.sandbox")
cp_sandbox: Any = _vendor.load("sandbox")

SANDBOXED = "sandboxed"
UNSANDBOXED = "unsandboxed:user_choice"
NOT_RUN = "none"
REQUIRED_CAPABILITIES = ("sandbox.run", "sandbox.fs", "sandbox.net.off")
UNAVAILABLE_HINT = (
    "The gate runs the project's tests inside the hx sandbox and will not run them outside it. To run the gate "
    "unsandboxed anyway, set gate.allow_unsandboxed to true in the boopis plugin settings; that is your choice "
    "alone, it is logged on every run, and the tests then run as you with your files."
)
DEPENDENCIES_HINT = (
    "dependencies aren't installed; install them, then ship again. (The gate runs with the network off, so it cannot "
    "fetch them; it sees the dependency directories the project already has.)"
)
KILL_GRACE_MS = 2000
SPAWN_SLACK_S = 30.0


@dataclass(frozen=True, slots=True)
class CommandRun:
    result: Any
    enforcement: str
    detail: Mapping[str, str] = field(default_factory=dict)
    hint: str = ""
    withheld: int = 0


def sandbox_problem(client: HxClient | None) -> str:
    if client is None:
        return "the hx binary was not found"
    try:
        client.request("sandbox.capabilities", None, timeout=15)
    except BoopisError as exc:
        return f"hx could not report its sandbox ({exc.code})"
    missing = [c for c in REQUIRED_CAPABILITIES if c not in client.capabilities]
    if missing:
        return f"this hx cannot enforce {', '.join(missing)} on this machine"
    return ""


def gate_env(scratch: str, extra: Mapping[str, str] | None = None) -> dict[str, str]:
    env = safe_env(
        {"HOME": scratch, "TMPDIR": scratch, "TEMP": scratch, "TMP": scratch, "PYTHONDONTWRITEBYTECODE": "1"}
    )
    env.update(extra or {})
    return env


def project_env(tree: GateTree, path: str) -> dict[str, str]:
    bins = [
        str(tree.root / name / sub)
        for name, sub in ((".venv", "bin"), ("venv", "bin"), ("node_modules", ".bin"))
        if name in tree.linked
    ]
    env = {"PATH": os.pathsep.join([*bins, path]) if bins else path}
    for name in (".venv", "venv"):
        if name in tree.linked:
            env["VIRTUAL_ENV"] = str(tree.root / name)
            break
    return env


def dependency_hint(text: str, tree: GateTree) -> str:
    data = gate_data()
    if any(sig in text for sig in data["offline_failures"]):
        return DEPENDENCIES_HINT
    if any(sig in text for sig in data["missing_dependencies"]):
        for marker, dirs in data["declares_dependencies"].items():
            if (tree.root / marker).is_file() and not tree.has_dependencies(dirs):
                return DEPENDENCIES_HINT
    return ""


def _summary(enforcement: Any) -> tuple[str, dict[str, str]]:
    status = {
        "fs": enforcement.fs.status,
        "network": enforcement.network.status,
        "env": enforcement.env.status,
        "process": enforcement.process.status,
    }
    weak = sorted(name for name, value in status.items() if value != "enforced")
    return (SANDBOXED if not weak else "degraded:" + ",".join(weak)), status


Redact = Callable[[str], str]


def _clean(text: str, redact: Redact, *paths: Path) -> str:
    for path in paths:
        for spelling in {str(path), str(path.resolve())}:
            text = text.replace(spelling, cp_sandbox.WORKSPACE_PLACEHOLDER)
    return str(cp_sandbox.truncate(redact(text)))


def _result(
    command: Sequence[str],
    code: int | None,
    timed_out: bool,
    text: str,
    tree: GateTree,
    scratch: Path,
    redact: Redact,
    *,
    label: str,
    status: Mapping[str, str] | None = None,
) -> CommandRun:
    counts = {} if code is None else cp_sandbox.parse_counts(text)
    hint = dependency_hint(text, tree) if code != 0 else ""
    shown = text + (f"\n[boopis] {hint}" if hint else "")
    cleaned = _clean(shown, redact, tree.root, scratch)
    shown_command = tuple(redact(word) for word in command)
    result = cp_sandbox.RunResult(shown_command, code, timed_out, cleaned, counts)
    return CommandRun(result, label, dict(status or {}), hint, tree.withheld)


def _link_caches(links: Sequence[tuple[str, str]], scratch: Path) -> None:
    base = os.path.abspath(scratch)
    for raw, target in links:
        dest = os.path.abspath(raw)
        if not dest.startswith(base + os.sep):
            continue
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        if not os.path.lexists(dest):
            os.symlink(target, dest)


def run_sandboxed(
    client: HxClient, command: Sequence[str], tree: GateTree, scratch: Path, timeout: float
) -> CommandRun:
    problem = sandbox_problem(client)
    if problem:
        raise SandboxUnavailableError(problem, data={"reason": problem})
    copy = tree.root
    env = gate_env(str(scratch))
    env.update(project_env(tree, env.get("PATH", "")))
    tool = toolchain_for(command, env, str(copy), str(scratch))
    env.update(tool.env)
    _link_caches(tool.links, scratch)
    mounted = [os.path.realpath(m) for m in tree.mounts]
    runtime = [r for r in tool.roots if not any(os.path.realpath(r).startswith(m + os.sep) for m in mounted)]
    params = SandboxRunParams(
        argv=list(command),
        cwd=str(copy),
        env=env,
        env_allowlist=[],
        net=False,
        ro=[*tree.mounts, *tool.caches],
        rw=[str(copy), str(scratch)],
        runtime_ro=runtime,
        system_read=True,
        timeout_ms=int(timeout * 1000),
        kill_grace_ms=KILL_GRACE_MS,
    )
    try:
        wire = client.request("sandbox.run", params.to_wire(), timeout=timeout + SPAWN_SLACK_S)
    except HxCallError as exc:
        if exc.code.startswith("hx.sandbox."):
            raise SandboxUnavailableError(
                f"the sandbox refused the gate: {exc.message}", data={"reason": exc.message}
            ) from exc
        raise
    run = RunResult.from_wire(wire)
    label, status = _summary(run.enforcement)
    text = run.stdout.text + ("\n" if run.stdout.text and run.stderr.text else "") + run.stderr.text
    exit_ = run.exit

    def redact(raw: str) -> str:
        return redact_or_withhold(client, raw)

    def done(code: int | None, timed_out: bool, shown: str) -> CommandRun:
        return _result(command, code, timed_out, shown, tree, scratch, redact, label=label, status=status)

    if isinstance(exit_, SpawnFailedExitOutcome):
        if tool.program is None:
            return done(None, False, f"[could not start: {exit_.reason}]")
        raise SandboxUnavailableError(
            f"the gate's command could not start inside the sandbox: {exit_.reason}", data={"reason": exit_.reason}
        )
    if isinstance(exit_, TimedOutExitOutcome):
        return done(None, True, text + f"\n[timed out after {timeout}s]")
    if isinstance(exit_, SignaledExitOutcome):
        return done(-int(exit_.signal), False, text)
    assert isinstance(exit_, ExitedExitOutcome)
    return done(exit_.code, False, text)


def run_unsandboxed(
    command: Sequence[str], tree: GateTree, scratch: Path, timeout: float, client: HxClient | None = None
) -> CommandRun:
    _log.warning("the ship gate runs unsandboxed by the user's choice (gate.allow_unsandboxed): %s", command[0])
    env = gate_env(str(scratch))
    env.update(project_env(tree, env.get("PATH", "")))

    def redact(raw: str) -> str:
        return redact_or_withhold(client, raw)

    def done(code: int | None, timed_out: bool, shown: str) -> CommandRun:
        return _result(command, code, timed_out, shown, tree, scratch, redact, label=UNSANDBOXED)

    ran: ProcResult = run_captured(list(command), cwd=tree.root, env=env, timeout_s=timeout)
    if ran.error:
        return done(None, False, f"[could not start: {ran.error}]")
    text = ran.stdout + ("\n" if ran.stdout and ran.stderr else "") + ran.stderr
    if ran.timed_out:
        return done(None, True, text + f"\n[timed out after {timeout}s]")
    return done(ran.returncode, False, text)


def run_gate_command(
    client: HxClient | None,
    command: Sequence[str],
    workspace: Path,
    *,
    timeout: float,
    allow_unsandboxed: bool,
    git_metadata: bool = False,
) -> CommandRun:
    with tempfile.TemporaryDirectory(prefix="hx-gate-") as tmp:
        root = Path(tmp)
        copy, scratch = root / "ws", root / "scratch"
        scratch.mkdir()
        tree = build_copy(workspace, copy, git=git_metadata)
        try:
            if client is None:
                raise SandboxUnavailableError("the hx binary was not found", data={"reason": "no hx"})
            return run_sandboxed(client, command, tree, scratch, timeout)
        except SandboxUnavailableError as exc:
            if not allow_unsandboxed:
                raise SandboxUnavailableError(f"{exc.message}. {UNAVAILABLE_HINT}", data=exc.data) from exc
            _log.warning("no sandbox for the gate (%s)", exc.message)
            return run_unsandboxed(command, tree, scratch, timeout, client)
