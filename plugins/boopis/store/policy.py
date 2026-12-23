from __future__ import annotations

import os
import re
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..config.trust import project_id
from ..util.log import get_logger
from . import records
from .data import table

if TYPE_CHECKING:
    from ..session import Runtime

_log = get_logger("store.policy")
EngineEnabled = Callable[[str], bool | None]
_OWN = frozenset(("boopis",))
_PLUGIN_DIR_MARKERS = ("plugin.yaml", "plugin.yml", "__init__.py")


def engine_enabled(name: str) -> bool | None:
    try:
        from hermes_cli.config import load_config_readonly  # pyright: ignore[reportMissingImports]

        plugins = load_config_readonly().get("plugins", {})
        names = plugins.get("enabled", []) if isinstance(plugins, dict) else []
        return isinstance(names, list) and name in names
    except Exception:  # noqa: BLE001 - outside the engine, or an unreadable config
        return None


def engine_names() -> frozenset[str] | None:
    try:
        from hermes_cli.config import load_config_readonly  # pyright: ignore[reportMissingImports]

        plugins = load_config_readonly().get("plugins") or {}
        names = plugins.get("enabled") or []
        return frozenset(str(n) for n in names) if isinstance(names, list) else None
    except Exception:  # noqa: BLE001 - outside the engine, or an unreadable config
        return None


def mode_is_governed() -> bool | None:
    try:
        from ..hooks import runtime

        rt = runtime()
    except Exception:  # noqa: BLE001 - no bound plugin context
        return None
    return governed_by_default(rt)


def governed_by_default(rt: Runtime) -> bool:
    try:
        loaded = rt.load_settings()
    except Exception:  # noqa: BLE001 - settings that cannot be read are the stricter ones
        _log.warning("the settings cannot be read; plugin hooks count as turned off", exc_info=True)
        return True
    return bool(loaded.errors) or loaded.value.mode == "governed"


def effective(home: Path, cwd: str, *, governed: bool | None) -> dict[str, Any]:
    is_governed = bool(governed)
    explicit: bool | None = None
    unreadable = False
    switch = is_governed
    try:
        explicit = records.block_choice(home, project_id(cwd))
        switch = is_governed if explicit is None else explicit
    except records.Unreadable as exc:
        _log.warning("the project's switch counts as on: %s", exc)
        switch = unreadable = True
    return {
        "project": os.path.realpath(cwd),
        "governed": is_governed,
        "explicit": explicit,
        "effective": switch,
        **({"unreadable": True} if unreadable else {}),
    }


def get(rt: Runtime, cwd: str) -> dict[str, Any]:
    return effective(rt.home, cwd, governed=governed_by_default(rt))


def set_block(rt: Runtime, cwd: str, block: bool) -> dict[str, Any]:
    try:
        projects = records.check_policy(rt.home)
        lost = records.choices_lost(rt.home)
    except records.Unreadable:
        _log.warning("the project switches were damaged; each project's stays on until it is chosen again")
        records.set_aside(records.store_dir(rt.home) / "policy.json")
        projects, lost = {}, True
    projects[project_id(cwd)] = {
        "block": block,
        "cwd": os.path.realpath(cwd),
        "decided_at": datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    }
    records.save_policy(rt.home, projects, lost=lost)
    return get(rt, cwd)


def hooks_blocked(home: Path, cwd: str) -> bool:
    entry = effective(home, cwd, governed=mode_is_governed())
    return bool(entry["effective"])


def hooks_turned_off(home: Path, cwd: str) -> bool:
    return records.block_choice(home, project_id(cwd)) is True


def enabled_engine_plugins(home: Path, enabled: EngineEnabled | None = None) -> list[str]:
    check = enabled or engine_enabled
    gone = records.load_removed(home)
    names: dict[str, None] = {}
    for item_id, rec in records.load_items(home).items():
        if rec.get("kind") != "engine-plugin" or item_id in gone:
            continue
        receipt = rec.get("receipt") or {}
        name = str(rec.get("slug") or "")
        if name and receipt.get("enabled") and check(name) is not False:
            names[name] = None
    plugins = home / "plugins"
    if plugins.is_dir():
        for folder in sorted(p for p in plugins.iterdir() if p.is_dir()):
            if folder.name in _OWN or not any((folder / m).is_file() for m in _PLUGIN_DIR_MARKERS):
                continue
            if check(folder.name) is True:
                names[folder.name] = None
    return list(names)


def session_refusal(rt: Runtime, cwd: str, *, governed: bool, enabled: EngineEnabled | None = None) -> str | None:
    if not governed or not cwd:
        return None
    switch = effective(rt.home, cwd, governed=True)
    if not switch["effective"]:
        return None
    plugins = enabled_engine_plugins(rt.home, enabled)
    if records.items_rebuilt(rt.home):
        named = engine_names()
        if named is None and not plugins:
            return (
                "hx.store.governed_refused: this project is governed, and which engine plugins this bot has on cannot "
                "be read. Turn the project's switch off to allow them, then send the message again."
            )
        known = {str(r.get("slug")) for r in records.load_items(rt.home).values() if r.get("kind") != "engine-plugin"}
        plugins += sorted(
            (named or frozenset())
            - _OWN
            - set(table("limits")["carried_plugins"])
            - known
            - _placed(rt.home)
            - set(plugins)
        )
    if not plugins:
        return None
    if "unreadable" in switch:
        return (
            "hx.store.governed_refused: this project has no readable choice about engine plugins, and this bot has "
            f"{_names(plugins)} on. Choose in Settings, Sessions, This project, or switch the plugin off for "
            "this bot, then send the message again."
        )
    return (
        f"hx.store.governed_refused: this project is governed and has engine plugins and plugin hooks turned off, "
        f"but this bot has {_names(plugins)} on, and an engine plugin runs in every session of the bot outside the "
        "sandbox where permission rules do not see it. Switch the plugin off for this bot, or turn the project's "
        "switch off, then send the message again."
    )


def _placed(home: Path) -> set[str]:
    plugins = home / "plugins"
    return {p.parent.name for p in plugins.glob("*/.boopis-store")} if plugins.is_dir() else set()


def _names(names: list[str]) -> str:
    safe = [re.sub(r"[^A-Za-z0-9._-]", "?", n) for n in names]
    return "the engine plugin " + safe[0] if len(safe) == 1 else "the engine plugins " + ", ".join(safe)
