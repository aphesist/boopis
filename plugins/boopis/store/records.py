from __future__ import annotations

import json
import os
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

from ..util.log import get_logger

SCHEMA = 1
_log = get_logger("store.records")


class Unreadable(Exception):
    pass


def store_dir(home: Path) -> Path:
    return home / "boopis" / "store"


def _read_strict(path: Path, key: str) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as exc:
        raise Unreadable(f"{path} cannot be read") from exc
    if not isinstance(data, dict) or data.get("schema") != SCHEMA:
        raise Unreadable(f"{path} has an unknown schema")
    value = cast("dict[str, Any]", data).get(key)
    if not isinstance(value, dict):
        raise Unreadable(f"{path} has no {key}")
    return cast("dict[str, Any]", value)


def _read(path: Path, key: str) -> dict[str, Any]:
    try:
        return _read_strict(path, key)
    except Unreadable as exc:
        _log.warning("store file treated as empty: %s", exc)
        return {}


def set_aside(path: Path) -> None:
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%f")
    path.replace(path.with_name(f"{path.stem}.damaged-{stamp}{path.suffix}"))


def _write(path: Path, key: str, value: dict[str, Any], **more: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".store-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"schema": SCHEMA, key: value, **more}, f, indent=2, sort_keys=True)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def load_items(home: Path) -> dict[str, dict[str, Any]]:
    return cast("dict[str, dict[str, Any]]", _read(store_dir(home) / "records.json", "items"))


def check_items(home: Path) -> dict[str, dict[str, Any]]:
    return cast("dict[str, dict[str, Any]]", _read_strict(store_dir(home) / "records.json", "items"))


def save_items(home: Path, items: dict[str, dict[str, Any]], *, rebuilt: bool = False) -> None:
    more = {"rebuilt": True} if rebuilt or items_rebuilt(home) else {}
    _write(store_dir(home) / "records.json", "items", items, **more)


def items_rebuilt(home: Path) -> bool:
    try:
        data = json.loads((store_dir(home) / "records.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return False
    except (OSError, ValueError):
        return True
    return not isinstance(data, dict) or cast("dict[str, Any]", data).get("rebuilt") is True


def load_removed(home: Path) -> dict[str, dict[str, str]]:
    return cast("dict[str, dict[str, str]]", _read(store_dir(home) / "removed.json", "removed"))


def check_removed(home: Path) -> dict[str, dict[str, str]]:
    return cast("dict[str, dict[str, str]]", _read_strict(store_dir(home) / "removed.json", "removed"))


def save_removed(home: Path, removed: dict[str, dict[str, str]]) -> None:
    _write(store_dir(home) / "removed.json", "removed", removed)


def killed_slugs(home: Path) -> frozenset[str]:
    gone = check_removed(home)
    if not gone:
        return frozenset()
    slugs: set[str] = set()
    items: dict[str, Any] = {**check_items(home)}
    for item_id, rec in items.items():
        if item_id in gone:
            slug = cast("Any", rec).get("slug") if isinstance(rec, dict) else None
            if not isinstance(slug, str) or not slug:
                raise Unreadable(f"records.json does not name the plugin of {item_id}")
            slugs.add(slug)
    return frozenset(slugs)


def block_choice(home: Path, project: str) -> bool | None:
    projects: dict[str, Any] = {**check_policy(home)}
    if project not in projects:
        if choices_lost(home):
            raise Unreadable("policy.json was damaged and this project was not chosen for again")
        return None
    entry = projects[project]
    choice = cast("dict[str, Any]", entry).get("block") if isinstance(entry, dict) else None
    if not isinstance(choice, bool):
        raise Unreadable("policy.json has no answer for a project it lists")
    return choice


def check_policy(home: Path) -> dict[str, dict[str, Any]]:
    return cast("dict[str, dict[str, Any]]", _read_strict(store_dir(home) / "policy.json", "projects"))


def choices_lost(home: Path) -> bool:
    try:
        data = json.loads((store_dir(home) / "policy.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return False
    except (OSError, ValueError):
        return True
    return not isinstance(data, dict) or cast("dict[str, Any]", data).get("lost") is True


def save_policy(home: Path, projects: dict[str, dict[str, Any]], *, lost: bool = False) -> None:
    _write(store_dir(home) / "policy.json", "projects", projects, **({"lost": True} if lost else {}))
