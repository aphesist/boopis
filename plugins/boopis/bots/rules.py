from __future__ import annotations

import re
import threading
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, cast

from . import store

Tier = Literal["allow", "ask", "block"]
TIERS: tuple[Tier, ...] = ("allow", "ask", "block")
_CAP = re.compile(r"^\d{1,4}(\.\d{1,4})?$")


@dataclass(frozen=True, slots=True)
class BotRules:
    name: str
    cap_usd: float | None = None
    approvals: Mapping[str, Tier] = field(default_factory=dict)
    parallel: bool = False
    preset: str = ""
    problem: str = ""


_CACHE: dict[str, tuple[tuple[int, int] | None, BotRules]] = {}
_LOCK = threading.Lock()


def bot_name(home: Path, root: Path) -> str | None:
    try:
        here, base = home.resolve(), root.resolve()
    except OSError:
        return None
    if here == base or here.parent != base / "profiles":
        return None
    return here.name


def rules_for(home: Path, root: Path) -> BotRules | None:
    name = bot_name(home, root)
    if name is None:
        return None
    path = store.record_path(home)
    try:
        info = path.stat()
        stamp: tuple[int, int] | None = (info.st_mtime_ns, info.st_size)
    except FileNotFoundError:
        stamp = None
    except OSError as exc:
        return BotRules(name, problem=f"bot.json could not be read: {exc}")
    key = str(path)
    with _LOCK:
        hit = _CACHE.get(key)
        if hit is not None and hit[0] == stamp:
            return hit[1]
    record, problem = store.read(home)
    rules = from_record(name, record, problem)
    with _LOCK:
        _CACHE[key] = (stamp, rules)
    return rules


def tier_of(value: Any) -> Tier:
    if value is True:
        return "ask"
    if value is False:
        return "allow"
    return value if value in TIERS else "ask"


def from_record(name: str, record: Mapping[str, Any] | None, problem: str | None) -> BotRules:
    if problem:
        return BotRules(name, problem=problem)
    doc: Mapping[str, Any] = record or {}
    settings = doc.get("settings")
    settings = cast(Mapping[str, Any], settings) if isinstance(settings, Mapping) else {}
    cap: float | None = None
    raw_cap = settings.get("cap")
    if raw_cap is not None and raw_cap != "":
        if not isinstance(raw_cap, str) or not _CAP.match(raw_cap):
            return BotRules(name, problem=f"bot.json has a cap that is not dollars: {raw_cap!r}")
        cap = float(raw_cap)
    approvals = doc.get("approvals")
    tiers: dict[str, Tier] = (
        {str(k): tier_of(v) for k, v in cast(Mapping[str, Any], approvals).items()}
        if isinstance(approvals, Mapping)
        else {}
    )
    preset = settings.get("preset")
    return BotRules(
        name,
        cap_usd=cap,
        approvals=tiers,
        parallel=settings.get("parallel") == "on",
        preset=preset if isinstance(preset, str) else "",
    )


def forget_cache() -> None:
    with _LOCK:
        _CACHE.clear()
