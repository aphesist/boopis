from __future__ import annotations

import hashlib
import re
import shutil
import tempfile
import unicodedata
from collections.abc import Callable, Mapping, Sequence
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Final

from ..hx import HxClient
from ..hx.types import ApplyParams, ApplyResult, Edit, FileChange
from ..util.redact import WITHHELD

MAX_SHOWN: Final = 60_000
MAX_FILES: Final = 50
CONTEXT: Final = 3
APPLY_S: Final = 60.0
_LINES = re.compile(r"[^\n]*\n|[^\n]+")
_GAP = re.compile(r"[ \t]{60,}")
_HIDDEN = frozenset({"Cc", "Cf", "Zl", "Zp", "Cs", "Co", "Cn"})
_NAMED: Final[Mapping[str, str]] = {"\r": "\\r", "\n": "\\n", "\t": "\\t"}
NO_NEWLINE: Final = "\\ No newline at end of file"
Redactor = Callable[[str], str]
Row = tuple[str, int | None, str]


class TooLong(Exception): ...


class Unshowable(Exception): ...


def _escaped(char: str) -> str:
    if char in _NAMED:
        return _NAMED[char]
    odd = unicodedata.category(char) in _HIDDEN or (char.isspace() and char != " ")
    return f"\\u{{{ord(char):x}}}" if odd else char


def visible_name(text: str) -> str:
    return _GAP.sub(lambda m: f"[{len(m[0])} spaces]", "".join(map(_escaped, text)))


def visible_line(text: str) -> str:
    spaced = _GAP.sub(lambda m: f"[{len(m[0])} spaces]", text)
    return "".join(c if c == "\t" else _escaped(c) for c in spaced)


def _masked(before: str, after: str) -> int:
    start = 0
    while start < min(len(before), len(after)) and before[start] == after[start]:
        start += 1
    end = 0
    while end < min(len(before), len(after)) - start and before[-1 - end] == after[-1 - end]:
        end += 1
    return len(before) - start - end


def safe(redact: Redactor, lines: Sequence[str]) -> tuple[list[str], dict[str, int]]:
    text = "\n".join(lines)
    clean = redact(text)
    if text.strip() and (not isinstance(clean, str) or not clean.strip() or clean == WITHHELD):  # pyright: ignore[reportUnnecessaryIsInstance]
        raise Unshowable("the text could not be checked for secrets")
    out = clean.split("\n")
    if len(out) != len(lines):
        raise Unshowable("a secret runs over several lines")
    counts = [_masked(a, b) for a, b in zip(lines, out, strict=True) if a != b]
    return [visible_line(line) for line in out], {"lines": len(counts), "chars": sum(counts)}


def _rows(before: str, after: str) -> list[Row]:
    old, new = _LINES.findall(before), _LINES.findall(after)
    both = [*old, *new]
    ends_vary = any(x.endswith("\r\n") for x in both) and any(x.endswith("\n") and not x.endswith("\r\n") for x in both)
    rows: list[Row] = []

    def add(sign: str, number: int, raw: str) -> None:
        text = raw.removesuffix("\n")
        if not ends_vary and raw.endswith("\r\n"):
            text = text.removesuffix("\r")
        rows.append((sign, number, text))
        if sign != " " and not raw.endswith("\n"):
            rows.append((" ", None, NO_NEWLINE))

    for group in SequenceMatcher(None, old, new).get_grouped_opcodes(CONTEXT):
        for kind, a, b, c, d in group:
            if kind == "equal":
                for at in range(c, d):
                    add(" ", at + 1, new[at])
                continue
            for at in range(a, b):
                add("-", at + 1, old[at])
            for at in range(c, d):
                add("+", at + 1, new[at])
    return rows


def _text(path: Path, sha256: str | None) -> str | None:
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != sha256:
        raise Unshowable("a file is not what was checked")
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return None


def _applied(client: HxClient, root: Path, edits: Sequence[Edit], planned: Sequence[FileChange]) -> list[Any]:
    out: list[tuple[FileChange, str | None, str | None]] = []
    with tempfile.TemporaryDirectory(prefix="boopis-shown-") as made:
        copy = Path(made) / "files"
        copy.mkdir()
        for file in planned:
            target = copy / file.path
            target.parent.mkdir(parents=True, exist_ok=True)
            if file.sha256_before is not None:
                shutil.copy2(root / file.path, target, follow_symlinks=False)
        before = {
            f.path: "" if f.sha256_before is None else _text(copy / f.path, f.sha256_before)
            for f in planned
            if not (copy / f.path).is_symlink()
        }
        params = ApplyParams(root=str(copy), journal_dir=str(Path(made) / "journal"), edits=list(edits))
        done = ApplyResult.from_wire(client.request("txn.apply", params.to_wire(), timeout=APPLY_S))
        if {(f.path, f.sha256_after) for f in done.files} != {(f.path, f.sha256_after) for f in planned}:
            raise Unshowable("the change does not come out as it was checked")
        for file in planned:
            after = "" if file.deleted else _text(copy / file.path, file.sha256_after)
            out.append((file, before.get(file.path), after))
    return out


def change(
    redact: Redactor, client: HxClient, root: Path, edits: Sequence[Edit], planned: Sequence[FileChange]
) -> tuple[str, dict[str, Any]]:
    if len(planned) > MAX_FILES:
        raise TooLong(f"{len(planned)} files")
    room = MAX_SHOWN
    views: dict[str, dict[str, Any]] = {}
    for file, before, after in sorted(_applied(client, root, edits, planned), key=lambda x: x[0].deleted):
        view: dict[str, Any] = {
            "path": visible_name(file.path),
            "state": "deleted" if file.deleted else "added" if file.created else "changed",
            "rows": [],
        }
        views[file.path] = view
        if before is None or after is None:
            if not file.deleted:
                raise Unshowable("a file is not text")
            view["hidden"] = {"bytes": (root / file.path).lstat().st_size}
            continue
        rows = _rows(before, after)
        view["add"] = sum(1 for sign, _, _ in rows if sign == "+")
        view["del"] = sum(1 for sign, _, _ in rows if sign == "-")
        size = sum(len(text) + 1 for _, _, text in rows)
        if size > room:
            if not file.deleted:
                raise TooLong(f"{size} characters")
            view["hidden"] = {"lines": view["del"]}
            continue
        texts, masked = safe(redact, [text for _, _, text in rows])
        room -= max(size, sum(len(t) + 1 for t in texts))
        view["rows"] = [[sign, number, text] for (sign, number, _), text in zip(rows, texts, strict=True)]
        if masked["lines"]:
            view["masked"] = masked
    files = [views[f.path] for f in planned]
    first, rest = files[0]["path"], len(files) - 1
    more = f" and {rest} more file{'s' if rest > 1 else ''}" if rest else ""
    whole = not any("hidden" in v or "masked" in v for v in files)
    verb = "Delete" if all(f.deleted for f in planned) else "Change"
    return f"{verb} {first}{more}?", {"files": files, "whole": whole}


def code(redact: Redactor, text: object) -> tuple[str, dict[str, Any]]:
    if not isinstance(text, str):
        raise Unshowable("the code is not text")
    if len(text) > MAX_SHOWN:
        raise TooLong(f"{len(text)} characters")
    lines, masked = safe(redact, text.split("\n"))
    about: dict[str, Any] = {"code": "\n".join(lines), "whole": not masked["lines"]}
    return "Run this code?", about | ({"masked": masked} if masked["lines"] else {})
