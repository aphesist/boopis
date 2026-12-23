from __future__ import annotations

import re
from dataclasses import dataclass

from .._vendor.contraprova.contracts import parse_brief as cp_parse_brief


@dataclass(frozen=True, slots=True)
class Brief:
    text: str
    scope: tuple[str, ...]
    goal: str
    ignored_test: str | None

    @property
    def title(self) -> str:
        first = self.goal or next((ln.strip() for ln in self.text.splitlines() if ln.strip()), "")
        return first[:200]


def _normalise(entry: str) -> str:
    entry = entry.strip().strip("`")
    while entry.startswith("./"):
        entry = entry[2:]
    return entry + "**" if entry.endswith("/") else entry


def scope_problems(entries: list[str]) -> list[str]:
    out: list[str] = []
    for entry in entries:
        parts = entry.replace("\\", "/").split("/")
        if entry.startswith(("/", "~")) or re.match(r"^[A-Za-z]:", entry) or ".." in parts:
            out.append(f"scope entry {entry!r} is not a project-relative path")
    return out


def parse_brief(text: str, max_chars: int) -> tuple[Brief | None, list[str]]:
    if not text.strip():
        return None, ["the brief is empty"]
    if len(text) > max_chars:
        return None, [f"the brief is {len(text)} characters; the limit is {max_chars}. Shorten it."]
    parsed = cp_parse_brief(text)
    scope = [e for e in (_normalise(p) for p in parsed.scope or []) if e]
    problems: list[str] = []
    if not scope:
        problems.append("the brief has no 'scope:' line, so what the worker may change is unknown")
    problems += scope_problems(scope)
    if problems:
        return None, problems
    goal = parsed.goal or ""
    shown = "\n".join(
        part for part in (f"scope: {', '.join(scope)}", f"goal: {goal}" if goal else "", parsed.body) if part
    )
    return Brief(shown, tuple(scope), goal, parsed.test), []
