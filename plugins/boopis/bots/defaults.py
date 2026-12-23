from __future__ import annotations

import json
import os
import tempfile
import threading
from collections.abc import Mapping
from pathlib import Path
from typing import Any, cast

from ..util.log import get_logger
from . import homes, store

_log = get_logger("bots.defaults")
SCHEMA_VERSION = 3
FIRST_APPROVALS: Mapping[str, bool] = dict.fromkeys(("deploys", "push", "network", "spend", "people", "outside"), True)
OLD_DEFAULT_TIERS: Mapping[str, str] = {
    "deploys": "ask",
    "push": "ask",
    "network": "allow",
    "spend": "ask",
    "people": "ask",
    "outside": "ask",
    "delete": "ask",
    "commands": "allow",
}
FIRST_CAP = "0.60"
EARLIER_CAP = "5.00"
KEYS = ("tiers", "caps", "cap", "asks")
MOVES = ("tiers", "caps", "asks")
_LOCK = threading.Lock()


def given_path(root: Path) -> Path:
    return root / "boopis" / "bot-defaults.json"


def _load(root: Path) -> dict[str, set[str]]:
    try:
        doc = json.loads(given_path(root).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        doc = {}
    data = cast("dict[str, Any]", doc) if isinstance(doc, dict) else {}
    out: dict[str, set[str]] = {}
    for key in KEYS:
        names = data.get(key)
        out[key] = {n for n in cast("list[Any]", names) if isinstance(n, str)} if isinstance(names, list) else set()
    return out


def _save(root: Path, given: Mapping[str, set[str]]) -> None:
    path = given_path(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    doc = {"schema_version": SCHEMA_VERSION, **{k: sorted(given[k]) for k in KEYS}}
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".bot-defaults-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(doc, handle, separators=(",", ":"))
            handle.flush()
            os.fsync(handle.fileno())
        Path(tmp).replace(path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def default_tiers() -> dict[str, str]:
    from ..policy.tiers import load

    return dict(load().default)


def _default_cap(cap: Any, earlier: bool) -> bool:
    return cap == FIRST_CAP or (earlier and cap == EARLIER_CAP)


def give(root: Path, name: str, home: Path) -> dict[str, bool]:
    moved = {"tiers": False, "cap": False, "asks": False}
    if homes.is_archived_name(name):
        return moved
    try:
        with _LOCK:
            given = _load(root)
            due = [k for k in MOVES if name not in given[k]]
            if not due:
                return moved
            record, problem = store.read(home)
            if problem is not None:
                return moved
            doc: Mapping[str, Any] = record or {}
            approvals = doc.get("approvals")
            if "tiers" in due and approvals == dict(FIRST_APPROVALS):
                store.update(home, approvals=default_tiers())
                moved["tiers"] = True
            elif "asks" in due and approvals == dict(OLD_DEFAULT_TIERS):
                store.update(home, approvals=default_tiers())
                moved["asks"] = True
            settings = doc.get("settings")
            cap = settings.get("cap") if isinstance(settings, Mapping) else None
            if "caps" in due and _default_cap(cap, name in given["cap"]):
                store.update(home, settings={"cap": ""})
                moved["cap"] = True
            for key in due:
                given[key].add(name)
            _save(root, given)
    except Exception:  # noqa: BLE001 - a default not given now is given at the next look
        _log.error("the defaults were not given to %s", name, exc_info=True)
    return moved
