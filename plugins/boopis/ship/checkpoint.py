from __future__ import annotations

import hashlib
import os
import re
import subprocess
import tempfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from ..hx.types import FileChange
from ..ledger.store import ledger_filename
from ..util.log import get_logger
from ..util.proc import safe_env

REF_PREFIX = "refs/boopis/checkpoints/"
GIT_TIMEOUT_S = 30.0
ZERO = "0" * 40

_log = get_logger("ship.checkpoint")
_SHA = re.compile(r"^[0-9a-f]{40,64}$")


class CheckpointError(Exception): ...


@dataclass(frozen=True, slots=True)
class Checkpoint:
    ref: str
    commit: str


def checkpoint_ref(session_id: str) -> str:
    stem = ledger_filename(session_id).removesuffix(".jsonl")
    safe = re.sub(r"[^A-Za-z0-9_-]", "_", stem)
    if safe != stem:
        safe = f"{safe[:80]}-{hashlib.sha256(session_id.encode()).hexdigest()[:12]}"
    return REF_PREFIX + safe


def _git(
    root: Path,
    args: Sequence[str],
    *,
    env_extra: Mapping[str, str] | None = None,
    stdin: bytes | None = None,
    strip: bool = True,
) -> str:
    env = safe_env(
        {
            "GIT_TERMINAL_PROMPT": "0",
            "GIT_OPTIONAL_LOCKS": "0",
            "GIT_CONFIG_NOSYSTEM": "1",
            "LC_ALL": "C",
            **(env_extra or {}),
        }
    )
    cmd = ["git", "-c", f"core.hooksPath={os.devnull}", "-c", "core.fsmonitor=false", *args]
    try:
        done = subprocess.run(  # noqa: S603 - a vector, no shell; the arguments are ours
            cmd, cwd=root, env=env, input=stdin, capture_output=True, timeout=GIT_TIMEOUT_S, check=False
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise CheckpointError(f"git {args[0]} could not run: {exc}") from exc
    if done.returncode != 0:
        raise CheckpointError(f"git {args[0]} failed: {done.stderr.decode('utf-8', 'replace').strip()[:300]}")
    text = done.stdout.decode("utf-8", "replace")
    return text.strip() if strip else text


def _rev(root: Path, name: str) -> str | None:
    try:
        out = _git(root, ["rev-parse", "--verify", "--quiet", f"{name}^{{commit}}"])
    except CheckpointError:
        return None
    return out if _SHA.match(out) else None


def _mode(path: Path) -> str:
    return "100755" if os.access(path, os.X_OK) and not path.is_dir() else "100644"


def commit_checkpoint(
    root: Path, session_id: str, files: Sequence[FileChange], message: str, base: str | None = None
) -> Checkpoint:
    try:
        _git(root, ["rev-parse", "--is-inside-work-tree"])
        top = Path(_git(root, ["rev-parse", "--show-toplevel"]))
    except CheckpointError as exc:
        raise CheckpointError(f"not a git work tree ({exc})") from exc
    ref = checkpoint_ref(session_id)
    parent = _rev(root, ref) or (_rev(root, base) if base else None) or _rev(root, "HEAD")
    with tempfile.TemporaryDirectory(prefix="hx-index-") as tmp:
        env = {"GIT_INDEX_FILE": str(Path(tmp) / "index")}
        if parent is not None:
            _git(root, ["read-tree", parent], env_extra=env)
        else:
            _git(root, ["read-tree", "--empty"], env_extra=env)
        lines: list[str] = []
        for change in files:
            full = (root / change.path).resolve()
            try:
                repo_path = full.relative_to(top.resolve()).as_posix()
            except ValueError as exc:
                raise CheckpointError(f"{change.path} is outside the repository") from exc
            if change.deleted:
                lines.append(f"0 {ZERO}\t{repo_path}")
            else:
                sha = _git(root, ["hash-object", "-w", "--no-filters", "--", str(full)])
                lines.append(f"{_mode(full)} {sha}\t{repo_path}")
        if lines:
            _git(
                root,
                ["update-index", "--add", "--remove", "--index-info"],
                env_extra=env,
                stdin=("\n".join(lines) + "\n").encode(),
            )
        tree = _git(root, ["write-tree"], env_extra=env)
    args = ["commit-tree", tree, "-m", message]
    if parent is not None:
        args += ["-p", parent]
    commit = _git(root, args)
    if not _SHA.match(commit):
        raise CheckpointError(f"git commit-tree answered {commit!r}")
    old = _rev(root, ref)
    _git(root, ["update-ref", ref, commit, old or ZERO])
    return Checkpoint(ref, commit)


def diff_between(root: Path, base: str, head: str) -> str:
    if not (_SHA.match(base) and _SHA.match(head)):
        raise CheckpointError("a commit id is not a full hex id")
    return _git(
        root,
        ["diff", "--no-color", "--no-ext-diff", "--no-renames", "--no-textconv", "-U3", base, head, "--"],
        strip=False,
    )


def run_git(root: Path, args: Sequence[str], *, strip: bool = True) -> str:
    return _git(root, args, strip=strip)


def rev_of(root: Path, name: str) -> str | None:
    return _rev(root, name)


def parent_of(root: Path, commit: str) -> str | None:
    if not _SHA.match(commit):
        raise CheckpointError("a commit id is not a full hex id")
    return _rev(root, f"{commit}^")
