from __future__ import annotations

import os
import re
import stat
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from .data import limit, table
from .errors import StoreError
from .home_deletes import DELETES, home_deletes

SCANNER = "boopis component scan (patterns, not a proof)"
_CODE_SUFFIXES = frozenset(
    (".sh", ".bash", ".zsh", ".py", ".js", ".mjs", ".cjs", ".ts", ".rb", ".pl", ".ps1", ".bat", ".cmd", ".fish")
)
_CODE_DIRS = frozenset(("hooks", "scripts", "bin"))
_SHEBANG = b"#!"


def _rules(level: str) -> list[tuple[str, re.Pattern[str], str]]:
    return [(r["id"], re.compile(r["pattern"]), r["text"]) for r in table("scan_rules")[level]]


def match_text(text: str, where: str, item: str = "", cut: bool = False) -> list[dict[str, str]]:
    found: list[dict[str, str]] = []
    for level in ("dangerous", "caution"):
        for _ident, pattern, message in _rules(level):
            if pattern.search(text):
                found.append({"level": level, "text": f"{where}: {message}", "path": where})
    for refused, words in home_deletes(text, item, cut).said:
        found.append({"level": "dangerous" if refused else "caution", "text": f"{where}: {words}", "path": where})
    return found


def _is_code(rel: Path, mode: int) -> bool:
    return rel.suffix.lower() in _CODE_SUFFIXES or bool(_CODE_DIRS & set(rel.parts[:-1])) or bool(mode & stat.S_IXUSR)


def _unchecked(where: str, why: str) -> dict[str, str]:
    return {"level": "caution", "text": f"{where}: {why}", "path": where}


def _files(root: Path, unread: list[str]) -> Iterable[tuple[Path, Path, int]]:
    def closed(exc: OSError) -> None:
        unread.append(Path(exc.filename or root).relative_to(root).as_posix())

    for current, dirs, names in os.walk(root, onerror=closed, followlinks=False):
        dirs[:] = [d for d in dirs if d != ".git"]
        for name in sorted(names):
            path = Path(current) / name
            if any("\udc80" <= c <= "\udcff" for c in name):
                raise StoreError("hx.store.unsafe_archive", "a file's name is not text")
            try:
                info = path.stat()
            except OSError:
                unread.append(path.relative_to(root).as_posix())
                continue
            if stat.S_ISREG(info.st_mode):
                yield path, path.relative_to(root), info.st_mode


def _shown(unique: list[dict[str, str]], unread: int) -> list[dict[str, str]]:
    kept = [f for f in unique if DELETES in f["text"]]
    if unread:
        files = "1 file was" if unread == 1 else f"{unread} files were"
        kept.append({"level": "caution", "text": f"{files} not checked to the end"})
    rest = [f for f in unique if DELETES not in f["text"]]
    most = limit("findings_shown")
    if len(rest) > most:
        count = len(rest) - most
        kept.append({"level": "info", "text": f"{count} more finding{'s are' if count != 1 else ' is'} not shown"})
    return kept + rest[:most]


def scan_tree(root: Path, commands: Iterable[tuple[str, str]] = (), item: str = "") -> dict[str, Any]:
    findings: list[dict[str, str]] = []
    for where, command in commands:
        findings.extend(match_text(command, where, item))
    magics = [bytes.fromhex(m) for m in table("scan_rules")["binary_magic"]]
    unread: list[str] = []
    partly = 0
    for path, rel, mode in sorted(_files(root, unread), key=lambda t: t[1].as_posix()):
        try:
            with path.open("rb") as f:
                head = f.read(limit("max_script_bytes") + 1)
        except OSError:
            unread.append(rel.as_posix())
            continue
        if any(head.startswith(m) for m in magics):
            partly += 1
            findings.append(
                {"level": "caution", "text": f"{rel.as_posix()}: is a compiled program", "path": rel.as_posix()}
            )
            continue
        cut = len(head) > limit("max_script_bytes")
        if cut:
            partly += 1
            findings.append(_unchecked(rel.as_posix(), "is too big to check in full"))
        if _is_code(rel, mode) or head.startswith(_SHEBANG):
            findings.extend(match_text(head.decode("utf-8", errors="replace"), rel.as_posix(), item, cut))
    findings.extend(_unchecked(where, "cannot be read") for where in unread)
    unique = list({(f["level"], f["text"]): f for f in findings}.values())
    unique.sort(key=lambda f: (f["level"] != "dangerous", f["text"]))
    verdict = "dangerous" if any(f["level"] == "dangerous" for f in unique) else "caution" if unique else "safe"
    return {"verdict": verdict, "scanner": SCANNER, "findings": _shown(unique, partly + len(unread))}
