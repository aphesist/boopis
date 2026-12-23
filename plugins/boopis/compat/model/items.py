from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any, ClassVar, Literal

from .jsonval import JsonObject

Scope = Literal["managed", "cli", "local", "project", "user", "plugin", "ancestor", "nested"]
Level = Literal["error", "warning", "info"]
RuleMode = Literal["always", "glob", "model_decision", "manual"]
Effect = Literal["allow", "ask", "deny"]
Transport = Literal["stdio", "http", "sse", "ws", "sdk", "unknown"]

SCOPE_RANK: Mapping[str, int] = {
    "managed": 0,
    "cli": 1,
    "local": 2,
    "project": 3,
    "ancestor": 3,
    "nested": 3,
    "user": 4,
    "plugin": 5,
}


@dataclass(frozen=True, slots=True)
class Source:
    tool: str
    scope: Scope
    path: str = ""
    plugin: str | None = None

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"tool": self.tool, "scope": self.scope, "path": self.path}
        if self.plugin is not None:
            out["plugin"] = self.plugin
        return out


@dataclass(frozen=True, slots=True, kw_only=True)
class Item:
    kind: ClassVar[str] = "item"
    source: Source
    precedence: tuple[int, ...] = ()
    raw: JsonObject = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class Diagnostic:
    level: Level
    code: str
    message: str
    path: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {"level": self.level, "code": self.code, "message": self.message, "path": self.path}


@dataclass(frozen=True, slots=True)
class ImportRef:
    spec: str
    path: str
    status: Literal["loaded", "missing", "depth", "cycle", "outside", "unreadable", "too_large"]
    text: str = ""
    children: tuple[ImportRef, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {"spec": self.spec, "path": self.path, "status": self.status}


@dataclass(frozen=True, slots=True, kw_only=True)
class MemoryDoc(Item):
    kind: ClassVar[str] = "memory"
    body: str = ""
    imports: tuple[ImportRef, ...] = ()
    activation: Literal["always", "lazy"] = "always"
    file_kind: str = "CLAUDE.md"


@dataclass(frozen=True, slots=True, kw_only=True)
class Rule(Item):
    kind: ClassVar[str] = "rule"
    name: str = ""
    mode: RuleMode = "always"
    globs: tuple[str, ...] = ()
    description: str = ""
    body: str = ""


@dataclass(frozen=True, slots=True, kw_only=True)
class Skill(Item):
    kind: ClassVar[str] = "skill"
    name: str
    description: str = ""
    body: str = ""
    dir: str = ""
    allowed_tools: tuple[str, ...] = ()
    disallowed_tools: tuple[str, ...] = ()
    disable_model_invocation: bool = False
    user_invocable: bool = True
    context: str = ""
    agent: str = ""
    model: str = ""
    effort: str = ""
    paths: tuple[str, ...] = ()
    hooks: JsonObject = field(default_factory=dict)
    metadata: JsonObject = field(default_factory=dict)
    shell_injection: bool = False
    ext: JsonObject = field(default_factory=dict)


@dataclass(frozen=True, slots=True, kw_only=True)
class Command(Item):
    kind: ClassVar[str] = "command"
    name: str
    body: str = ""
    description: str = ""
    argument_hint: str = ""
    arguments: tuple[str, ...] = ()
    allowed_tools: tuple[str, ...] = ()
    disallowed_tools: tuple[str, ...] = ()
    disable_model_invocation: bool = False
    model: str = ""
    effort: str = ""
    context: str = ""
    agent: str = ""
    shell_injection: bool = False
    file_injection: bool = False
    ext: JsonObject = field(default_factory=dict)


@dataclass(frozen=True, slots=True, kw_only=True)
class Subagent(Item):
    kind: ClassVar[str] = "agent"
    name: str
    description: str = ""
    prompt: str = ""
    tools: tuple[str, ...] = ()
    disallowed_tools: tuple[str, ...] = ()
    model: str = ""
    effort: str = ""
    permission_mode: str = ""
    max_turns: int | None = None
    skills: tuple[str, ...] = ()
    mcp_servers: tuple[Any, ...] = ()
    hooks: JsonObject = field(default_factory=dict)
    memory: str = ""
    isolation: str = ""
    background: bool | None = None
    ext: JsonObject = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class HookHandler:
    type: str
    command: str = ""
    args: tuple[str, ...] | None = None
    url: str = ""
    timeout: float | None = None
    shell: str = ""
    asynchronous: bool = False
    if_: str = ""
    on_failure: str = ""
    status_message: str = ""
    raw: JsonObject = field(default_factory=dict)


@dataclass(frozen=True, slots=True, kw_only=True)
class Hook(Item):
    kind: ClassVar[str] = "hook"
    event: str
    matcher: str = ""
    handler: HookHandler
    index: int = 0
    project_dir_relative: str = ""
    plugin_root: str = ""


@dataclass(frozen=True, slots=True, kw_only=True)
class PermissionRule(Item):
    kind: ClassVar[str] = "permission"
    text: str
    effect: Effect
    tool: str = ""
    specifier: str | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class McpServer(Item):
    kind: ClassVar[str] = "mcp"
    name: str
    transport: Transport = "stdio"
    command: str = ""
    args: tuple[str, ...] = ()
    env: Mapping[str, str] = field(default_factory=dict)
    cwd: str = ""
    url: str = ""
    headers: Mapping[str, str] = field(default_factory=dict)
    headers_helper: str = ""
    oauth: JsonObject = field(default_factory=dict)
    timeout_ms: float | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class Settings(Item):
    kind: ClassVar[str] = "settings"
    permissions: tuple[PermissionRule, ...] = ()
    default_mode: str = ""
    hooks: tuple[Hook, ...] = ()
    env: Mapping[str, str] = field(default_factory=dict)
    model: str = ""
    enabled_plugins: Mapping[str, Any] = field(default_factory=dict)
    enable_all_project_mcp_servers: bool | None = None
    enabled_mcpjson_servers: tuple[str, ...] = ()
    disabled_mcpjson_servers: tuple[str, ...] = ()
    claude_md_excludes: tuple[str, ...] = ()
    disable_skill_shell_execution: bool | None = None
    additional_directories: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True, kw_only=True)
class Plugin(Item):
    kind: ClassVar[str] = "plugin"
    name: str
    root: str
    version: str = ""
    description: str = ""
    manifest_path: str = ""
    skills: tuple[Skill, ...] = ()
    commands: tuple[Command, ...] = ()
    agents: tuple[Subagent, ...] = ()
    hooks: tuple[Hook, ...] = ()
    mcp_servers: tuple[McpServer, ...] = ()
    user_config: JsonObject = field(default_factory=dict)
    unsupported_components: tuple[str, ...] = ()
    slug: str = ""


@dataclass(frozen=True, slots=True)
class MarketplaceEntry:
    name: str
    source: Any
    source_type: str
    strict: bool = True
    version: str = ""
    description: str = ""
    raw: JsonObject = field(default_factory=dict)


@dataclass(frozen=True, slots=True, kw_only=True)
class Marketplace(Item):
    kind: ClassVar[str] = "marketplace"
    name: str
    owner: JsonObject = field(default_factory=dict)
    plugins: tuple[MarketplaceEntry, ...] = ()
    plugin_root: str = ""
    description: str = ""
