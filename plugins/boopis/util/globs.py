from __future__ import annotations

import os
import re
from functools import lru_cache
from pathlib import PurePosixPath


@lru_cache(maxsize=512)
def compile_glob(pattern: str, ignore_case: bool = False) -> re.Pattern[str]:
    pat = pattern.replace("\\", "/").rstrip("/")
    anchored = "/" in pat
    pat = pat.removeprefix("./").lstrip("/")
    segments = pat.split("/")
    parts: list[str] = []
    for i, seg in enumerate(segments):
        last = i == len(segments) - 1
        if seg == "**":
            parts.append("(?:.*/)?" if not last else ".*")
            continue
        parts.append(_segment_regex(seg) + ("" if last else "/"))
    body = "".join(parts)
    prefix = "" if anchored else "(?:.*/)?"
    return re.compile(f"^{prefix}{body}(?:/.*)?$", re.DOTALL | (re.IGNORECASE if ignore_case else 0))


def _segment_regex(seg: str) -> str:
    out: list[str] = []
    i = 0
    while i < len(seg):
        c = seg[i]
        if c == "*":
            out.append("[^/]*")
        elif c == "?":
            out.append("[^/]")
        elif c == "[":
            end = seg.find("]", i + 2)
            if end == -1:
                out.append(re.escape(c))
            else:
                cls = seg[i + 1 : end]
                if cls.startswith("!"):
                    cls = "^" + cls[1:]
                out.append(f"[{cls}]")
                i = end
        else:
            out.append(re.escape(c))
        i += 1
    return "".join(out)


def glob_match(pattern: str, path: str, *, ignore_case: bool = False) -> bool:
    return compile_glob(pattern, ignore_case).match(path.lstrip("/")) is not None


def normalise_path(raw: str, root: str) -> str:
    expanded = os.path.expanduser(raw)
    absolute = expanded if os.path.isabs(expanded) else os.path.join(root, expanded)
    real = os.path.realpath(absolute)
    real_root = os.path.realpath(root) if root else ""
    if real_root:
        try:
            rel = os.path.relpath(real, real_root)
        except ValueError:
            return PurePosixPath(real.replace("\\", "/")).as_posix()
        if rel != ".." and not rel.startswith(".." + os.sep):
            return PurePosixPath(rel.replace("\\", "/")).as_posix()
    return PurePosixPath(real.replace("\\", "/")).as_posix()
