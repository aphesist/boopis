from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from ..util.log import get_logger
from .data import table
from .hooks import matcher
from .hooks.runner import SUPPORTED_TYPES
from .model.items import Hook, Plugin
from .scan import ScanResult
from .trust import Trust, TrustItem, UncheckableScript, hook_item, plugin_item

_log = get_logger("compat.activation")
HookState = Literal["active", "untrusted", "denied", "unsupported", "disabled", "invalid"]


@dataclass(frozen=True, slots=True)
class HookEntry:
    hook: Hook
    hook_id: str
    state: HookState
    reason: str
    item: TrustItem | None
    plugin: TrustItem | None = None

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
    plugins: Mapping[str, TrustItem],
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
    plugin = plugins.get(hook.plugin_root) if hook.source.plugin else None
    if hook.source.plugin and plugin is None:
        return HookEntry(
            hook,
            item.item_id,
            "disabled",
            "its plugin is not enabled and approved, or this project turns plugin hooks off",
            item,
        )
    state = trust.state(item)
    if state == "trusted":
        return HookEntry(hook, item.item_id, "active", "approved", item, plugin)
    return HookEntry(
        hook, item.item_id, state, "declined by the user" if state == "denied" else "awaiting approval", item
    )


@dataclass(frozen=True, slots=True)
class Refusal:
    reason: str
    withdrawn: bool = False


def plugin_refusal(plugin: TrustItem, trust: Trust) -> Refusal | None:
    from ..store import policy, records

    home = trust.store.home
    try:
        if policy.hooks_turned_off(home, trust.cwd):
            return Refusal("this project turns plugin hooks off", withdrawn=True)
        if plugin.item_id in records.killed_slugs(home):
            return Refusal("its plugin was taken down", withdrawn=True)
    except records.Unreadable as exc:
        _log.warning("a plugin's hooks stay off: %s", exc)
        return Refusal("boopis cannot read whether its plugin is still allowed")
    if not trust.is_trusted(plugin):
        return Refusal("its plugin is no longer approved", withdrawn=True)
    return None


def allowed_plugins(result: ScanResult, trust: Trust) -> dict[str, TrustItem]:
    from ..store import policy

    allowed: dict[str, TrustItem] = {}
    if policy.hooks_blocked(trust.store.home, trust.cwd):
        return allowed
    for plugin in result.plugins:
        if (plugin.slug or plugin.name) in result.plugins_enabled:
            item = plugin_item(plugin, Path(plugin.root))
            if plugin_refusal(item, trust) is None:
                allowed[plugin.root] = item
    return allowed


def classify_all(
    hooks: Sequence[Hook], project_dir: Path, env: Mapping[str, str], trust: Trust, result: ScanResult
) -> tuple[HookEntry, ...]:
    plugins = allowed_plugins(result, trust)
    return tuple(classify(h, project_dir, env, trust, plugins) for h in hooks)


def all_hooks(result: ScanResult) -> tuple[Hook, ...]:
    plugin_hooks = tuple(h for p in result.plugins for h in _plugin_hooks(p))
    return (*result.effective.hooks, *plugin_hooks)


def _plugin_hooks(plugin: Plugin) -> tuple[Hook, ...]:
    return plugin.hooks
