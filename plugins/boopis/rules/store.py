from __future__ import annotations

import json
import threading
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, cast

from .data import Tables, load

SCHEMA_VERSION = 1
FILE = ("boopis", "rules.json")


@dataclass(frozen=True, slots=True)
class Rule:
    id: str
    type: str
    text: str
    enabled: bool = True
    source: str = "owner"
    edited: bool = False
    bots: tuple[str, ...] | None = None
    kinds: tuple[str, ...] = ()
    state: str = "active"
    excepts: tuple[str, ...] = ()
    match: tuple[str, ...] = ()
    match_cwd: str = ""

    def for_bot(self, bot: str) -> bool:
        return self.bots is None or bot in self.bots

    @property
    def is_default(self) -> bool:
        return self.source == "default" and self.id.startswith("default.")


@dataclass(frozen=True, slots=True)
class Reviewer:
    mode: str = "auto"
    provider: str = ""
    model: str = ""

    @property
    def configured(self) -> bool:
        return bool(self.provider and self.model)


@dataclass(frozen=True, slots=True)
class RulesDoc:
    revision: int = 0
    rules: tuple[Rule, ...] = ()
    reviewer: Reviewer = field(default_factory=Reviewer)
    problem: str = ""

    def asks(self, bot: str) -> tuple[Rule, ...]:
        return tuple(r for r in self.rules if r.type == "ask" and r.enabled and r.for_bot(bot))

    def exceptions(self, bot: str) -> tuple[Rule, ...]:
        return tuple(
            r for r in self.rules if r.type == "exception" and r.enabled and r.state == "active" and r.for_bot(bot)
        )

    def by_id(self, rule_id: str) -> Rule | None:
        return next((r for r in self.rules if r.id == rule_id), None)


def shipped(tables: Tables | None = None) -> RulesDoc:
    t = tables or load()
    return RulesDoc(
        revision=0,
        rules=tuple(Rule(d.id, "ask", d.text, source="default", kinds=d.kinds) for d in t.defaults),
    )


def _strings(value: Any) -> tuple[str, ...]:
    if not isinstance(value, Sequence) or isinstance(value, str):
        raise ValueError("not a list of strings")
    out = tuple(str(v) for v in cast("Sequence[Any]", value))
    if any(not isinstance(v, str) for v in cast("Sequence[Any]", value)):
        raise ValueError("not a list of strings")
    return out


def parse(doc: Any, tables: Tables | None = None) -> RulesDoc:
    t = tables or load()
    try:
        if not isinstance(doc, Mapping):
            raise ValueError("not an object")
        d = cast("Mapping[str, Any]", doc)
        version = d.get("schema_version")
        if not isinstance(version, int) or version < 1:
            raise ValueError("no schema_version")
        if version > SCHEMA_VERSION:
            return RulesDoc(problem=f"rules.json was written by a newer boopis (schema {version})")
        rules: list[Rule] = []
        for raw in cast("Sequence[Any]", d.get("rules") or ()):
            if not isinstance(raw, Mapping):
                raise ValueError("a rule that is not an object")
            r = cast("Mapping[str, Any]", raw)
            kind = r.get("type")
            text = r.get("text")
            rid = r.get("id")
            if kind not in ("ask", "exception") or not isinstance(text, str) or not isinstance(rid, str) or not rid:
                raise ValueError(f"a rule without an id, a type or a text: {rid!r}")
            bots = r.get("bots")
            default = t.default(rid)
            kinds = r.get("kinds")
            rules.append(
                Rule(
                    id=rid,
                    type=kind,
                    text=text,
                    enabled=r.get("enabled", True) is not False,
                    source=str(r.get("source") or "owner"),
                    edited=bool(r.get("edited")) or (default is not None and text != default.text),
                    bots=None if bots is None else _strings(bots),
                    kinds=_strings(kinds) if kinds is not None else (default.kinds if default else t.all_kinds),
                    state=str(r.get("state") or "active"),
                    excepts=_strings(r.get("excepts") or ()),
                    match=_strings(r.get("match") or ()),
                    match_cwd=str(r.get("match_cwd") or ""),
                )
            )
        raw_reviewer = d.get("reviewer")
        reviewer = Reviewer()
        if isinstance(raw_reviewer, Mapping):
            rv = cast("Mapping[str, Any]", raw_reviewer)
            reviewer = Reviewer(
                str(rv.get("mode") or "auto"), str(rv.get("provider") or ""), str(rv.get("model") or "")
            )
        revision = d.get("revision", 0)
        return RulesDoc(revision=revision if isinstance(revision, int) else 0, rules=tuple(rules), reviewer=reviewer)
    except (ValueError, TypeError) as exc:
        return RulesDoc(problem=f"rules.json is not a rules file: {exc}")


_CACHE: dict[str, tuple[tuple[int, int] | None, RulesDoc]] = {}
_LOCK = threading.Lock()


def path_of(root: Path) -> Path:
    return root.joinpath(*FILE)


def read(root: Path) -> RulesDoc:
    path = path_of(root)
    try:
        info = path.stat()
        stamp: tuple[int, int] | None = (info.st_mtime_ns, info.st_size)
    except FileNotFoundError:
        stamp = None
    except OSError as exc:
        return RulesDoc(problem=f"rules.json cannot be read: {exc.strerror or exc}")
    key = str(path)
    with _LOCK:
        hit = _CACHE.get(key)
        if hit is not None and hit[0] == stamp:
            return hit[1]
    if stamp is None:
        doc = shipped()
    else:
        try:
            doc = parse(json.loads(path.read_text(encoding="utf-8")))
        except (OSError, ValueError) as exc:
            doc = RulesDoc(problem=f"rules.json cannot be read: {exc}")
    with _LOCK:
        _CACHE[key] = (stamp, doc)
    return doc
