from __future__ import annotations

import re
from collections.abc import Collection, Mapping
from typing import Any


def _is_assignment(word: str) -> bool:
    return re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", word) is not None


def _skip_wrapper(name: str, rest: list[str]) -> list[str]:
    i = 0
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
    return rest[i:]


def strip_wrappers(
    words: tuple[str, ...],
    wrappers: Collection[str],
    safe_env: Collection[str],
    *,
    strip_all_env: bool = False,
    extra: Collection[str] = (),
) -> tuple[str, ...]:
    out = list(words)
    names = {*wrappers, *extra}
    while out:
        head = out[0]
        if _is_assignment(head) and (strip_all_env or head.split("=", 1)[0] in safe_env):
            out.pop(0)
        elif head in names:
            out = _skip_wrapper(head, out[1:])
        elif head == "xargs" and len(out) > 1 and not out[1].startswith("-"):
            out.pop(0)
        else:
            break
    return tuple(out)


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
