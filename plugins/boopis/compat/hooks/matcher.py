from __future__ import annotations

import re
from functools import lru_cache

_PLAIN = re.compile(r"^[A-Za-z0-9_\- ,|]*$")


def _js_to_python(pattern: str) -> str:
    out = re.sub(r"\(\?<([A-Za-z_]\w*)>", r"(?P<\1>", pattern)
    out = re.sub(r"\\k<([A-Za-z_]\w*)>", r"(?P=\1)", out)
    out = out.replace("[^]", r"[\s\S]").replace("\\/", "/")
    return out


@lru_cache(maxsize=512)
def _compile(pattern: str) -> re.Pattern[str] | None:
    try:
        return re.compile(_js_to_python(pattern))
    except re.error:
        return None


def is_plain(matcher: str) -> bool:
    return bool(_PLAIN.match(matcher))


def problem(matcher: str) -> str:
    if matcher.strip() in ("", "*") or is_plain(matcher):
        return ""
    return "" if _compile(matcher) is not None else "the matcher is not a valid regular expression"


def matches(matcher: str, value: str) -> bool:
    text = matcher.strip()
    if text in ("", "*"):
        return True
    if is_plain(text):
        return value in {part.strip() for part in re.split(r"[|,]", text) if part.strip()}
    compiled = _compile(text)
    return compiled is not None and compiled.search(value) is not None
