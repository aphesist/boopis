from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, cast

from ..util.globs import glob_match

DATA_FILE = Path(__file__).resolve().parent.parent / "data" / "never_pack.json"
SCHEMA_VERSION = 1


def _globs(raw: object) -> tuple[str, ...]:
    entries: Sequence[Any] = cast("Sequence[Any]", raw) if isinstance(raw, list) else ()
    out: list[str] = []
    for entry in entries:
        glob = cast("Mapping[str, Any]", entry).get("glob") if isinstance(entry, Mapping) else None
        if isinstance(glob, str) and glob:
            out.append(glob)
    return tuple(out)


@dataclass(frozen=True, slots=True)
class SecretRules:
    allow: tuple[str, ...]
    names: tuple[str, ...]
    paths: tuple[str, ...]

    @classmethod
    def from_document(cls, doc: Mapping[str, Any]) -> SecretRules:
        if doc.get("schema_version") != SCHEMA_VERSION:
            raise ValueError(f"never_pack.json: unsupported schema_version {doc.get('schema_version')!r}")
        rules = cls(_globs(doc.get("allow")), _globs(doc.get("names")), _globs(doc.get("paths")))
        if not rules.names or not rules.paths:
            raise ValueError("never_pack.json: no names or paths: refusing to run a gate that would hide nothing")
        return rules

    def withheld_file(self, rel: str) -> bool:
        name = rel.rsplit("/", 1)[-1]
        if any(glob_match(g, rel, ignore_case=True) for g in self.paths):
            return True
        if any(glob_match(g, name, ignore_case=True) for g in self.allow):
            return False
        return any(glob_match(g, name, ignore_case=True) for g in self.names)

    def withheld_dir(self, rel: str) -> bool:
        probe = rel + "/x"
        return any(glob_match(g, probe, ignore_case=True) for g in self.paths)


@lru_cache(maxsize=1)
def load_rules() -> SecretRules:
    return SecretRules.from_document(json.loads(DATA_FILE.read_text(encoding="utf-8")))
