from __future__ import annotations

import threading
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from functools import partial
from pathlib import Path
from typing import Any

from ..bots.engine_config import shell_elsewhere
from ..config.trust import TrustStore
from ..policy import SessionPolicy
from .activation import HookEntry, all_hooks, classify_all
from .hooks.alias import McpServerName
from .hooks.transcript import transcript_path
from .merge import merge_permissions
from .model.items import PermissionRule
from .scan import ScanEnv, ScanResult, find_git_root, scan
from .trust import Trust, permission_item


def rule_label(rule: PermissionRule, project_dir: Path) -> str:
    path = Path(rule.source.path)
    try:
        return f"{rule.source.scope}:{path.relative_to(project_dir).as_posix()}"
    except ValueError:
        return f"{rule.source.scope}:{path.as_posix()}"


@dataclass(slots=True)
class Snapshot:
    session_id: str
    cwd: str
    project_dir: Path
    home: Path
    scan: ScanResult
    trust: Trust
    entries: tuple[HookEntry, ...]
    policy: SessionPolicy | None
    mcp: Mapping[str, McpServerName]
    env: Mapping[str, str]
    transcript: Path
    current: Callable[[], Sequence[HookEntry]] = tuple
    model: str = ""
    started: bool = False
    pending_sources: list[str] = field(default_factory=list)
    pending_context: list[str] = field(default_factory=list)
    last_assistant: str = ""
    history: Sequence[Mapping[str, Any]] = ()
    transcript_written: bool = False
    change_notified: bool = False
    stop_continuations: int = 0
    stop_active: bool = False
    expected_continuation: str = ""
    modifications: dict[str, Mapping[str, Any]] = field(default_factory=dict)
    agents: dict[str, tuple[str, str]] = field(default_factory=dict)
    lock: threading.RLock = field(default_factory=threading.RLock)

    def active(self, event: str) -> list[HookEntry]:
        return [e for e in self.entries if e.active and e.hook.event == event]


def mcp_names(result: ScanResult) -> dict[str, McpServerName]:
    names: dict[str, McpServerName] = {}
    for server in result.mcp_servers:
        names[server.name] = McpServerName(server.name)
    for plugin in result.plugins:
        for server in plugin.mcp_servers:
            names[f"plugin_{plugin.name}_{server.name}"] = McpServerName(server.name, plugin.name)
    return names


def _entries(env: ScanEnv, trust: Trust, project_dir: Path) -> Sequence[HookEntry]:
    result = scan(env, trust)
    return classify_all(all_hooks(result), project_dir, result.effective.env, trust, result)


def build(session_id: str, cwd: str, home: Path, env: ScanEnv | None = None) -> Snapshot:
    scan_env = env or ScanEnv(cwd=Path(cwd), home=home)
    trust = Trust(TrustStore(home), cwd)
    result = scan(scan_env, trust)
    project_dir = find_git_root(Path(cwd)) or Path(cwd)
    effective = result.effective
    entries = classify_all(all_hooks(result), project_dir, effective.env, trust, result)
    perms = merge_permissions(
        result.settings, is_trusted=lambda r: trust.is_trusted(permission_item(r, rule_label(r, project_dir)))
    )
    has_rules = any((perms.deny, perms.ask, perms.allow))
    policy = (
        SessionPolicy(
            mode="ungoverned",
            cwd=cwd,
            deny=perms.texts("deny"),
            ask=perms.texts("ask"),
            allow=perms.texts("allow"),
            default="allow",
            hook_allow=False,
            shell_elsewhere=partial(shell_elsewhere, home),
        )
        if has_rules
        else None
    )
    return Snapshot(
        session_id=session_id,
        cwd=cwd,
        project_dir=project_dir,
        home=home,
        scan=result,
        trust=trust,
        entries=entries,
        policy=policy,
        mcp=mcp_names(result),
        env=effective.env,
        transcript=transcript_path(home, session_id),
        current=lambda: _entries(scan_env, trust, project_dir),
    )
