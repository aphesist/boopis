from __future__ import annotations

import json
import re
import threading
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, cast

from . import frontier

DATA_FILE = Path(__file__).resolve().parent.parent / "data" / "model-names.json"
CLAUDE_MODELS = DATA_FILE.with_name("claude-models.json")
MAX_MODELS = 64
_DATE = re.compile(r"[-_.]?(20\d\d-\d\d-\d\d|20\d{6}|\d{4})$")


@dataclass(frozen=True)
class Entry:
    alias: str
    provider: str
    model: str


@lru_cache(maxsize=1)
def _names() -> Mapping[str, Any]:
    with DATA_FILE.open(encoding="utf-8") as fh:
        return cast("Mapping[str, Any]", json.load(fh))


def slug_of(model: str) -> str:
    last = model.strip().rsplit("/", 1)[-1].lower()
    last = re.sub(r"\[[^\]]*\]$", "", last)
    stamped = _DATE.sub("", last)
    return stamped if re.search(r"[a-z]", stamped) else last


def same_model(a: str, b: str) -> bool:
    aliases = cast("Mapping[str, Any]", _names().get("aliases", {}))

    def canon(model: str) -> str:
        slug = slug_of(model)
        info = aliases.get(slug) if slug != "about" else None
        return str(cast("Mapping[str, Any]", info).get("pinned") or slug) if isinstance(info, Mapping) else slug

    x, y = canon(a), canon(b)
    return bool(x) and x == y


def answered_by(provider: str, model: str, got_provider: str, got_model: str) -> bool:
    if got_provider.strip().lower() != provider.strip().lower():
        return False
    return same_model(got_model, model) or _older_model_of_alias(provider, model, got_model)


@lru_cache(maxsize=1)
def _lowest() -> Mapping[str, str]:
    rows = json.loads(CLAUDE_MODELS.read_text(encoding="utf-8"))["aliases"]
    return {str(r["alias"]): str(r["lowest"]) for r in rows}


def _older_model_of_alias(provider: str, alias: str, got: str) -> bool:
    newest = frontier.line_of(frontier.resolve_alias(provider, alias))
    lowest = frontier.line_of(_lowest().get(slug_of(alias), ""))
    found = frontier.line_of(got)
    if newest is None or lowest is None or found is None or slug_of(alias) not in _lowest():
        return False
    return newest[0] == lowest[0] == found[0] and lowest[1] <= found[1] < newest[1]


def _words(provider: str, slug: str) -> list[str]:
    names = _names()
    out: list[str] = []
    table = cast("Mapping[str, Any]", names.get("aliases", {}))
    for alias, info in table.items():
        if alias == "about" or not isinstance(info, Mapping):
            continue
        pinned = str(cast("Mapping[str, Any]", info).get("pinned", ""))
        if re.search(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", slug) or (pinned and slug.startswith(pinned)):
            out.append(alias)
    dispatch = cast("Mapping[str, Any]", names.get("dispatch", {}))
    by_provider = cast("Mapping[str, Any]", dispatch.get("providers", {}))
    out.extend(str(w) for w in cast("list[Any]", by_provider.get(provider, [])))
    generic = {str(w) for w in cast("list[Any]", dispatch.get("generic", []))}
    family = re.match(r"[a-z]+", slug)
    if family and len(family.group(0)) >= 3 and family.group(0) not in generic:
        out.append(family.group(0))
    out.extend(w for w in name_words(slug) if w not in out)
    return out


def _segments(slug: str) -> list[str]:
    return [p for p in re.split(r"[-_.]+", slug) if p]


def name_words(slug: str) -> list[str]:
    dispatch = cast("Mapping[str, Any]", _names().get("dispatch", {}))
    skip = {str(w) for w in cast("list[Any]", dispatch.get("generic", []))} | _modifiers()
    return [p for p in _segments(slug)[1:] if p.isalpha() and len(p) >= 3 and p not in skip]


def _modifiers() -> set[str]:
    dispatch = cast("Mapping[str, Any]", _names().get("dispatch", {}))
    return {str(w) for w in cast("list[Any]", dispatch.get("modifiers", []))}


def is_variant(slug: str) -> bool:
    return any(p in _modifiers() for p in _segments(slug)[1:])


def build(models: Iterable[Mapping[str, Any]]) -> tuple[Entry, ...]:
    claimed: dict[str, Entry] = {}
    seen: set[tuple[str, str]] = set()
    listed: list[tuple[str, str, str]] = []
    for item in models:
        provider, model = str(item.get("provider") or ""), str(item.get("model") or "")
        slug = slug_of(model)
        if not model or not slug or (provider, slug) in seen:
            continue
        seen.add((provider, slug))
        listed.append((provider, model, slug))
        if len(seen) >= MAX_MODELS:
            break
    for variant in (False, True):
        for provider, model, slug in listed:
            if is_variant(slug) is variant:
                for word in [*_words(provider, slug), slug]:
                    claimed.setdefault(word, Entry(word, provider, model))
    return tuple(claimed.values())


def named_in(message: str, alias: str) -> bool:
    parts = [re.escape(p) for p in re.split(r"[\s\-_.]+", alias.lower()) if p]
    if not parts:
        return False
    pattern = r"(?<![a-z0-9])" + r"[\s\-_.]*".join(parts) + r"(?![a-z0-9])"
    return re.search(pattern, message.lower()) is not None


class Roster:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._entries: tuple[Entry, ...] = ()
        self._messages: dict[str, str] = {}

    def set_models(self, models: Iterable[Mapping[str, Any]]) -> tuple[Entry, ...]:
        entries = build(models)
        with self._lock:
            self._entries = entries
        return entries

    @property
    def entries(self) -> tuple[Entry, ...]:
        with self._lock:
            return self._entries

    def find(self, alias: str) -> Entry | None:
        return next((e for e in self.entries if e.alias == alias), None)

    def note_message(self, session_id: str, text: str) -> None:
        with self._lock:
            self._messages[session_id] = text

    def message(self, session_id: str) -> str:
        with self._lock:
            return self._messages.get(session_id, "")

    def named(self, session_id: str, alias: str) -> bool:
        return named_in(self.message(session_id), alias)

    def forget(self, session_id: str) -> None:
        with self._lock:
            self._messages.pop(session_id, None)
