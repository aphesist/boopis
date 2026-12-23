from __future__ import annotations

import re
from typing import Any

MAX_FILES = 200
MAX_LINES_PER_FILE = 2000
MAX_LINE_CHARS = 2000
_HEADER = "diff --git "
_ESCAPE = re.compile(rb"\\([0-7]{3}|.)")
_LETTERS = {b"a": 7, b"b": 8, b"t": 9, b"n": 10, b"v": 11, b"f": 12, b"r": 13, b'"': 34, b"\\": 92}


def _unquoted(quoted: str) -> str:
    def byte(found: re.Match[bytes]) -> bytes:
        code = found[1]
        return bytes([int(code, 8) if len(code) == 3 else _LETTERS.get(code, code[0])])

    return _ESCAPE.sub(byte, quoted.encode()).decode("utf-8", "replace")


def _header_path(raw: str) -> str | None:
    if not raw.startswith(_HEADER):
        return None
    names = raw[len(_HEADER) :]
    name = names[len(names) // 2 + 1 :]
    if name.startswith('"') and name.endswith('"'):
        name = _unquoted(name[1:-1])
    return name.removeprefix("b/")


def parse_unified(text: str) -> dict[str, Any]:
    files: list[dict[str, Any]] = []
    current: dict[str, Any] | None = None
    hunk: dict[str, Any] | None = None
    truncated = False
    for line in text.split("\n"):
        raw = line.removesuffix("\r")
        path = _header_path(raw)
        if path is not None:
            if len(files) >= MAX_FILES:
                truncated = True
                current = hunk = None
                break
            current = {
                "path": path,
                "status": "modified",
                "add": 0,
                "del": 0,
                "binary": False,
                "truncated": False,
                "hunks": [],
            }
            files.append(current)
            hunk = None
            continue
        if current is None:
            continue
        if hunk is None and raw.startswith("new file mode"):
            current["status"] = "added"
        elif hunk is None and raw.startswith("deleted file mode"):
            current["status"] = "deleted"
        elif hunk is None and raw.startswith("Binary files "):
            current["binary"] = True
        elif raw.startswith("@@"):
            hunk = {"header": raw, "lines": []}
            current["hunks"].append(hunk)
        elif hunk is not None and raw[:1] in (" ", "+", "-"):
            _add_line(current, hunk, raw)
    return {"files": files, "truncated": truncated or any(f["truncated"] for f in files)}


def _add_line(file: dict[str, Any], hunk: dict[str, Any], raw: str) -> None:
    if raw[0] == "+":
        file["add"] += 1
    elif raw[0] == "-":
        file["del"] += 1
    shown = sum(len(h["lines"]) for h in file["hunks"])
    if shown >= MAX_LINES_PER_FILE:
        file["truncated"] = True
        return
    hunk["lines"].append(raw if len(raw) <= MAX_LINE_CHARS else raw[:MAX_LINE_CHARS])
