from __future__ import annotations

import re
from collections.abc import Collection, Mapping, Sequence
from typing import Any


def _is_assignment(word: str) -> bool:
    return re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", word) is not None


def _after_wrapper(name: str, rest: Sequence[str], i: int) -> int:
    if name == "timeout":
        while i < len(rest) and rest[i].startswith("-"):
            i += 2 if rest[i] in ("-s", "-k", "--signal", "--kill-after") else 1
        i += 1
    elif name == "nice":
        while i < len(rest) and rest[i].startswith("-"):
            i += 2 if rest[i] in ("-n", "--adjustment") else 1
    elif name == "stdbuf":
        while i < len(rest) and rest[i].startswith("-"):
            i += 2 if len(rest[i]) == 2 else 1
    elif name in ("command", "builtin"):
        while i < len(rest) and rest[i].startswith("-"):
            i += 1
    return i


def strip_wrappers(
    words: tuple[str, ...],
    wrappers: Collection[str],
    safe_env: Collection[str],
    *,
    strip_all_env: bool = False,
    extra: Collection[str] = (),
) -> tuple[str, ...]:
    i, n = 0, len(words)
    names = {*wrappers, *extra}
    while i < n:
        head = words[i]
        if _is_assignment(head) and (strip_all_env or head.split("=", 1)[0] in safe_env):
            i += 1
        elif head in names:
            i = _after_wrapper(head, words, i + 1)
        elif head == "xargs" and i + 1 < n and not words[i + 1].startswith("-"):
            i += 1
        else:
            break
    return tuple(words[i:])


def violates_flags(words: tuple[str, ...], spec: Mapping[str, Any]) -> bool:
    for flag in spec.get("deny_flags", ()):
        short = len(flag) == 2 and flag[0] == "-" and flag[1] != "-"
        for word in words[1:]:
            name = word.split("=", 1)[0]
            if word == flag or word.startswith(flag + "="):
                return True
            if flag.startswith("--") and name.startswith("--") and len(name) >= 3 and flag.startswith(name):
                return True
            if short and word.startswith("-") and not word.startswith("--") and flag[1] in name[1:]:
                return True
    return False


def has_dynamic_text(words: tuple[str, ...]) -> bool:
    return any("$" in word or "`" in word for word in words)
