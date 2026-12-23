from __future__ import annotations

import hashlib
import os
import stat
from pathlib import Path

from ..util import gitfilters
from .checkpoint import ZERO, CheckpointError, rev_of, run_git

MAX_ENTRIES = 200

Entry = tuple[str, str, str]


def _filters_off(root: Path) -> list[str]:
    try:
        listed = run_git(root, gitfilters.QUERY)
    except CheckpointError:
        return []
    try:
        return gitfilters.switched_off(listed)
    except ValueError as exc:
        raise CheckpointError(str(exc)) from exc


def _status_paths(root: Path) -> list[str]:
    prefix = run_git(root, ["rev-parse", "--show-prefix"])
    raw = run_git(
        root,
        ["status", "--porcelain=v2", "-z", "--untracked-files=all", "--no-renames", "--", "."],
        strip=False,
        config=_filters_off(root),
    )
    found: list[str] = []
    for item in raw.split("\0"):
        if not item:
            continue
        kind = item[0]
        if kind == "?":
            found.append(item[2:])
        elif kind in "1u":
            parts = item.split(" ", 8 if kind == "1" else 10)
            found.append(parts[-1])
    return [p[len(prefix) :] for p in found if p.startswith(prefix)]


def _entry(root: Path, rel: str) -> Entry:
    full = root / rel
    try:
        st = os.lstat(full)
    except FileNotFoundError:
        return (rel, "000000", "absent")
    if stat.S_ISLNK(st.st_mode):
        return (rel, "120000", hashlib.sha256(os.readlink(full).encode()).hexdigest())
    if stat.S_ISDIR(st.st_mode):
        return (rel, "040000", "dir")
    mode = "100755" if st.st_mode & 0o100 else "100644"
    digest = hashlib.sha256()
    with full.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return (rel, mode, digest.hexdigest())


def entries(root: Path) -> list[Entry]:
    return sorted({_entry(root, p) for p in _status_paths(root)})


def digest_of(head: str, items: list[Entry]) -> str:
    text = head + "\n" + "\n".join(f"{p}\0{m}\0{h}" for p, m, h in items)
    return hashlib.sha256(text.encode("utf-8", "surrogateescape")).hexdigest()


def folder_state(root: Path) -> tuple[str, list[Entry]]:
    head = rev_of(root, "HEAD") or ZERO
    items = entries(root)
    return digest_of(head, items), items


def record_fields(root: Path) -> dict[str, object]:
    try:
        digest, items = folder_state(root)
    except (CheckpointError, OSError):
        return {}
    out: dict[str, object] = {"folder_digest": digest}
    if len(items) <= MAX_ENTRIES:
        out["folder_entries"] = [list(e) for e in items]
    return out


def changed_since(recorded: list[list[str]] | None, now: list[Entry]) -> list[str] | None:
    if recorded is None:
        return None
    was = {e[0]: tuple(e) for e in recorded if len(e) == 3}
    cur = {e[0]: e for e in now}
    return sorted(p for p in set(was) | set(cur) if was.get(p) != cur.get(p))
