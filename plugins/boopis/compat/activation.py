from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from .data import table
from .hooks import matcher
from .hooks.runner import SUPPORTED_TYPES
from .model.items import Hook, Plugin
from .scan import ScanResult
from .trust import Trust, TrustItem, UncheckableScript, hook_item, plugin_item

HookState = Literal["active", "untrusted", "denied", "unsupported", "disabled", "invalid"]


@dataclass(frozen=True, slots=True)
class HookEntry:
    hook: Hook
    hook_id: str
    state: HookState
    reason: str
    item: TrustItem | None

    @property
    def active(self) -> bool:
        return self.state == "active"


def _label_path(hook: Hook, project_dir: Path) -> str:
    if hook.source.plugin:
        return f"plugin:{hook.source.plugin}"
    path = Path(hook.source.path)
    try:
        return f"{hook.source.scope}:{path.relative_to(project_dir).as_posix()}"
    except ValueError:
        return f"{hook.source.scope}:{path.as_posix()}"


def classify(
    hook: Hook,
    project_dir: Path,
    env: Mapping[str, str],
    trust: Trust,
    *,
    plugin_ok: Mapping[str, bool] | None = None,
) -> HookEntry:
    events = table("hook_events")
    label = _label_path(hook, project_dir)
    ident = f"{label}#{hook.event}[{hook.matcher}]{hook.index}"
    if hook.event not in events["supported"]:
        reason = events["unsupported"].get(hook.event, "the engine has no hook for this event")
        return HookEntry(hook, ident, "unsupported", str(reason), None)
    if hook.handler.type not in SUPPORTED_TYPES:
        reason = f"{hook.handler.type} handlers are not supported"
        return HookEntry(hook, ident, "unsupported", reason, None)
    bad = matcher.problem(hook.matcher)
    if bad:
        return HookEntry(hook, ident, "invalid", bad, None)
    try:
        item = hook_item(hook, project_dir, env, label)
    except UncheckableScript as exc:
        return HookEntry(hook, ident, "invalid", str(exc), None)
    if hook.source.plugin and plugin_ok is not None and not plugin_ok.get(hook.source.plugin, False):
        return HookEntry(
            hook,
            item.item_id,
            "disabled",
            "its plugin is not enabled and approved, or this project turns plugin hooks off",
            item,
        )
    state = trust.state(item)
    if state == "trusted":
        return HookEntry(hook, item.item_id, "active", "approved", item)
    return HookEntry(
        hook, item.item_id, state, "declined by the user" if state == "denied" else "awaiting approval", item
    )


def plugin_flags(result: ScanResult, trust: Trust) -> dict[str, bool]:
    from ..store import policy, records

    blocked = policy.hooks_blocked(trust.store.home, trust.cwd)
    killed = records.killed_slugs(trust.store.home)
    ok: dict[str, bool] = {}
    for plugin in result.plugins:
        slug = plugin.slug or plugin.name
        ok[plugin.name] = (
            not blocked
            and slug not in killed
            and slug in result.plugins_enabled
            and trust.is_trusted(plugin_item(plugin, Path(plugin.root)))
        )
    return ok


def classify_all(
    hooks: Sequence[Hook], project_dir: Path, env: Mapping[str, str], trust: Trust, result: ScanResult
) -> tuple[HookEntry, ...]:
    flags = plugin_flags(result, trust)
    return tuple(classify(h, project_dir, env, trust, plugin_ok=flags) for h in hooks)


def all_hooks(result: ScanResult) -> tuple[Hook, ...]:
    plugin_hooks = tuple(h for p in result.plugins for h in _plugin_hooks(p))
    return (*result.effective.hooks, *plugin_hooks)


def _plugin_hooks(plugin: Plugin) -> tuple[Hook, ...]:
    return plugin.hooks
