from __future__ import annotations

import os
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ..config.trust import TrustStore
from ..util.globs import compile_glob
from ..util.log import get_logger
from .activation import HookEntry, all_hooks, classify_all
from .data import limit
from .scan import ScanEnv, find_git_root, scan
from .trust import KIND_HOOKS, Trust, TrustItem

_log = get_logger("compat.rearm")
EFFECT = "compat.retrust"


@dataclass(frozen=True, slots=True)
class Suspension:
    cwd: str
    hooks: tuple[Mapping[str, str], ...]
    touched: tuple[str, ...] = field(default_factory=tuple)


def hook_config_globs() -> tuple[str, ...]:
    return tuple(limit("hook_config_globs"))


def _command_hooks(entries: Sequence[HookEntry]) -> list[HookEntry]:
    return [
        e
        for e in entries
        if e.active and e.item is not None and not e.hook.source.plugin and e.hook.handler.type == "command"
    ]


def _relative(path: str, cwd: str, project_dir: Path) -> str | None:
    absolute = Path(os.path.realpath(path if os.path.isabs(path) else os.path.join(cwd, path)))
    try:
        return absolute.relative_to(os.path.realpath(project_dir)).as_posix()
    except ValueError:
        return None


def _touched(paths: Sequence[str], cwd: str, project_dir: Path, hooks: Sequence[HookEntry]) -> list[str]:
    globs = [compile_glob(g, True) for g in hook_config_globs()]
    scripts = {os.path.realpath(p) for e in hooks if e.item is not None for p in (e.item.detail.get("scripts") or {})}
    found: list[str] = []
    for path in paths:
        relative = _relative(path, cwd, project_dir)
        absolute = os.path.realpath(path if os.path.isabs(path) else os.path.join(cwd, path))
        if absolute in scripts or (relative is not None and any(g.match(relative) for g in globs)):
            found.append(relative if relative is not None else path)
    return found


def suspend(home: Path, cwd: str, paths: Sequence[str], env: ScanEnv | None = None) -> Suspension | None:
    store = TrustStore(home)
    trust = Trust(store, cwd)
    result = scan(env or ScanEnv(cwd=Path(cwd), home=home), trust)
    project_dir = find_git_root(Path(cwd)) or Path(cwd)
    hooks = _command_hooks(classify_all(all_hooks(result), project_dir, result.effective.env, trust, result))
    if not hooks:
        return None
    touched = _touched(paths, cwd, project_dir, hooks)
    if not touched:
        return None
    switched: list[Mapping[str, str]] = []
    for entry in hooks:
        assert entry.item is not None
        store.revoke(cwd, KIND_HOOKS, entry.item.item_id)
        switched.append(
            {"item_id": entry.item.item_id, "content_hash": entry.item.content_hash, "label": entry.item.label}
        )
    _log.warning("a ship touched %s: %d hook(s) need approval again", ", ".join(touched), len(switched))
    return Suspension(cwd, tuple(switched), tuple(touched))


def form_text(suspension: Suspension) -> tuple[str, str]:
    files = ", ".join(suspension.touched[:8]) + (" and more" if len(suspension.touched) > 8 else "")
    hooks = "\n".join(f"- {h['label']}" for h in suspension.hooks[:12])
    body = (
        f"A ship changed {files}. Your hooks run tools that load those files, outside any sandbox and with your "
        f"privileges, so they are switched off until you decide.\n\nHooks:\n{hooks}\n\n"
        "Trust them again only if you have read the change (see the diff)."
    )
    return "Trust your hooks again?", body


def effect(suspension: Suspension) -> dict[str, Any]:
    return {"name": EFFECT, "cwd": suspension.cwd, "hooks": [dict(h) for h in suspension.hooks]}


def leave_off(home: Path, data: Mapping[str, Any]) -> int:
    trust = Trust(TrustStore(home), str(data["cwd"]))
    for hook in data["hooks"]:
        trust.deny(TrustItem(KIND_HOOKS, str(hook["item_id"]), str(hook["content_hash"]), ""))
    return len(data["hooks"])


def retrust(home: Path, data: Mapping[str, Any], env: ScanEnv | None = None) -> int:
    cwd = str(data["cwd"])
    wanted = {str(h["item_id"]): str(h["content_hash"]) for h in data["hooks"]}
    trust = Trust(TrustStore(home), cwd)
    result = scan(env or ScanEnv(cwd=Path(cwd), home=home), trust)
    project_dir = find_git_root(Path(cwd)) or Path(cwd)
    approved = 0
    for entry in classify_all(all_hooks(result), project_dir, result.effective.env, trust, result):
        item = entry.item
        if item is not None and wanted.get(item.item_id) == item.content_hash and entry.state == "untrusted":
            trust.approve(item)
            approved += 1
    return approved
