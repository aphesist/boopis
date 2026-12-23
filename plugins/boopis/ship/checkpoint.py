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

GIT_CONFIG = (
    "-c", f"core.hooksPath={os.devnull}", "-c", "core.fsmonitor=false", "-c", "core.splitIndex=false",
    "-c", "core.quotePath=false",
)  # fmt: skip
REF_PREFIX = "refs/boopis/checkpoints/"
GIT_TIMEOUT_S = 30.0
ZERO = "0" * 40

_log = get_logger("ship.checkpoint")
_SHA = re.compile(r"^[0-9a-f]{40,64}$")


IDENTITY = {
    "GIT_AUTHOR_NAME": "boopis",
    "GIT_AUTHOR_EMAIL": "checkpoint@boopis.invalid",
    "GIT_COMMITTER_NAME": "boopis",
    "GIT_COMMITTER_EMAIL": "checkpoint@boopis.invalid",
}
WHY_FAILED = "git could not save a checkpoint."
WHY_NO_GIT = "git is not installed."
WHY_NO_REPOSITORY = "This folder is not a git repository."
WHY_NOT_TRUSTED = "git does not trust this folder, because another user owns it."
WHY_CHANGED = "A file changed while the checkpoint was made."


class CheckpointError(Exception):
    def __init__(self, message: str, why: str = WHY_FAILED) -> None:
        super().__init__(message)
        self.why = why


@dataclass(frozen=True, slots=True)
class Checkpoint:
    ref: str
    commit: str


@dataclass(frozen=True, slots=True)
class Original:
    sha256: str
    mode: str
    blob: str


@dataclass(frozen=True, slots=True)
class Originals:
    files: Mapping[str, Original]
    failed: CheckpointError | None = None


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
    config: Sequence[str] = (),
) -> str:
    env = safe_env(
        {
            "GIT_TERMINAL_PROMPT": "0",
            "GIT_OPTIONAL_LOCKS": "0",
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_LITERAL_PATHSPECS": "1",
            "LC_ALL": "C",
            **IDENTITY,
            **(env_extra or {}),
        }
    )
    cmd = ["git", *GIT_CONFIG, *config, *args]
    try:
        done = subprocess.run(  # noqa: S603 - a vector, no shell; the arguments are ours
            cmd, cwd=root, env=env, input=stdin, capture_output=True, timeout=GIT_TIMEOUT_S, check=False
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        why = WHY_NO_GIT if isinstance(exc, FileNotFoundError) and root.is_dir() else WHY_FAILED
        raise CheckpointError(f"git {args[0]} could not run: {exc}", why) from exc
    if done.returncode != 0:
        raise CheckpointError(f"git {args[0]} failed: {done.stderr.decode('utf-8', 'replace').strip()[:300]}")
    text = done.stdout.decode("utf-8", "replace")
    return text.rstrip("\r\n") if strip else text


def _rev(root: Path, name: str) -> str | None:
    try:
        out = _git(root, ["rev-parse", "--verify", "--quiet", f"{name}^{{commit}}"])
    except CheckpointError:
        return None
    return out if _SHA.match(out) else None


def _mode(path: Path) -> str:
    return "100755" if os.access(path, os.X_OK) and not path.is_dir() else "100644"


def work_tree(root: Path) -> Path:
    try:
        return Path(_git(root, ["rev-parse", "--show-toplevel"]))
    except CheckpointError as exc:
        said, why = str(exc), exc.why
        if "dubious ownership" in said:
            why = WHY_NOT_TRUSTED
        elif "not a git repository" in said or "must be run in a work tree" in said:
            why = WHY_NO_REPOSITORY
        raise CheckpointError(f"not a git work tree ({said})", why) from exc


def _store(root: Path, data: bytes) -> str:
    return _git(root, ["hash-object", "-w", "--stdin"], stdin=data)


def keep_originals(root: Path, files: Sequence[FileChange]) -> Originals:
    kept: dict[str, Original] = {}
    try:
        work_tree(root)
        for change in files:
            if change.sha256_before is None:
                continue
            full = root / change.path
            data = full.read_bytes()
            kept[change.path] = Original(hashlib.sha256(data).hexdigest(), _mode(full), _store(root, data))
    except CheckpointError as exc:
        return Originals(kept, exc)
    except OSError as exc:
        return Originals(kept, CheckpointError(f"a file could not be read before the change: {exc}"))
    return Originals(kept)


def _write_tree(root: Path, env: Mapping[str, str], lines: Sequence[str]) -> str:
    if lines:
        _git(
            root,
            ["update-index", "-z", "--add", "--remove", "--replace", "--index-info"],
            env_extra=env,
            stdin="".join(f"{line}\0" for line in lines).encode("utf-8", "surrogateescape"),
        )
    return _git(root, ["write-tree"], env_extra=env)


def _load_tree(root: Path, env: Mapping[str, str], tree: str | None) -> None:
    _git(root, ["read-tree", tree if tree is not None else "--empty"], env_extra=env)


def _commit(root: Path, tree: str, parent: str | None, message: str) -> str:
    commit = _git(root, ["commit-tree", tree, "-m", message, *(["-p", parent] if parent is not None else [])])
    if not _SHA.match(commit):
        raise CheckpointError(f"git commit-tree answered {commit!r}")
    return commit


def _before_lines(
    files: Sequence[FileChange], repo_paths: Mapping[str, str], originals: Originals, zero: str
) -> list[str]:
    lines: list[str] = []
    for change in files:
        was = originals.files.get(change.path)
        if change.sha256_before is None:
            lines.append(f"0 {zero}\t{repo_paths[change.path]}")
        elif was is None or was.sha256 != change.sha256_before:
            raise CheckpointError(f"{change.path} changed before the ship wrote it", WHY_CHANGED)
        else:
            lines.append(f"{was.mode} {was.blob}\t{repo_paths[change.path]}")
    return lines


def _after_lines(root: Path, files: Sequence[FileChange], repo_paths: Mapping[str, str], zero: str) -> list[str]:
    gone = [f"0 {zero}\t{repo_paths[f.path]}" for f in files if f.deleted]
    lines: list[str] = []
    for change in files:
        if change.deleted:
            continue
        full = root / change.path
        try:
            data = full.read_bytes()
        except OSError as exc:
            raise CheckpointError(f"{change.path} could not be read after the ship: {exc}", WHY_CHANGED) from exc
        if change.sha256_after is not None and hashlib.sha256(data).hexdigest() != change.sha256_after:
            raise CheckpointError(f"{change.path} changed after the ship wrote it", WHY_CHANGED)
        lines.append(f"{_mode(full)} {_store(root, data)}\t{repo_paths[change.path]}")
    return gone + lines


def commit_checkpoint(
    root: Path,
    session_id: str,
    files: Sequence[FileChange],
    message: str,
    base: str | None = None,
    originals: Originals | None = None,
) -> Checkpoint:
    if originals is not None and originals.failed is not None:
        raise originals.failed
    top = work_tree(root).resolve()
    repo_paths: dict[str, str] = {}
    for change in files:
        try:
            repo_paths[change.path] = (root / change.path).resolve().relative_to(top).as_posix()
        except ValueError as exc:
            raise CheckpointError(f"{change.path} is outside the repository") from exc
    ref = checkpoint_ref(session_id)
    old = _rev(root, ref)
    parent = old or (_rev(root, base) if base else None) or _rev(root, "HEAD")
    with tempfile.TemporaryDirectory(prefix="hx-index-") as tmp:
        env = {"GIT_INDEX_FILE": str(Path(tmp) / "index")}
        _load_tree(root, env, parent)
        parent_tree = _write_tree(root, env, [])
        zero = "0" * len(parent_tree)
        if originals is not None:
            before = _write_tree(root, env, _before_lines(files, repo_paths, originals, zero))
            if parent is None or before != parent_tree:
                parent = _commit(root, before, parent, f"before {message}")
        tree = _write_tree(root, env, _after_lines(root, files, repo_paths, zero))
    commit = _commit(root, tree, parent, message)
    _git(root, ["update-ref", ref, commit, old or "0" * len(commit)])
    return Checkpoint(ref, commit)


def tree_before(root: Path, commits: Sequence[str]) -> str:
    first: dict[str, str] = {}
    for commit in commits:
        parent = parent_of(root, commit)
        if parent is None:
            raise CheckpointError(
                "the checkpoint has no parent commit to compare", "This change has nothing before it."
            )
        raw = _git(root, ["diff-tree", "-r", "-z", "--no-renames", parent, commit], strip=False).split("\0")[:-1]
        for meta, path in zip(raw[::2], raw[1::2], strict=True):
            mode, _, sha = meta.lstrip(":").split(" ")[:3]
            first.setdefault(path, f"{'0' if mode == '000000' else mode} {sha}\t{path}")
    with tempfile.TemporaryDirectory(prefix="hx-index-") as tmp:
        env = {"GIT_INDEX_FILE": str(Path(tmp) / "index")}
        _load_tree(root, env, commits[-1])
        lines = sorted(first.values(), key=lambda line: not line.startswith("0 "))
        return _write_tree(root, env, lines)


def diff_between(root: Path, base: str, head: str) -> str:
    if not (_SHA.match(base) and _SHA.match(head)):
        raise CheckpointError("a commit id is not a full hex id")
    return _git(
        root,
        [
            "diff",
            "--no-color",
            "--no-ext-diff",
            "--no-renames",
            "--no-textconv",
            "-U3",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            base,
            head,
            "--",
        ],
        strip=False,
    )


def run_git(root: Path, args: Sequence[str], *, strip: bool = True, config: Sequence[str] = ()) -> str:
    return _git(root, args, strip=strip, config=config)


def rev_of(root: Path, name: str) -> str | None:
    return _rev(root, name)


def parent_of(root: Path, commit: str) -> str | None:
    if not _SHA.match(commit):
        raise CheckpointError("a commit id is not a full hex id")
    return _rev(root, f"{commit}^")
