from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Literal

from ..config.model import Fallback, Mode

if TYPE_CHECKING:
    from ..bots.origin import TurnOrigin
    from ..bots.rules import BotRules
    from ..rules.store import RulesDoc

DecisionKind = Literal["allow", "block", "approve", "modify"]
Role = Literal["orchestrator", "worker"]
CallSource = Literal["hook", "kernel", "kernel_sh", "mod"]


@dataclass(frozen=True, slots=True)
class ToolCall:
    tool: str
    args: Mapping[str, Any] = field(default_factory=dict)
    session_id: str = ""
    tool_call_id: str = ""
    source: CallSource = "hook"
    principal: str = ""
    capability: str = ""
    subject: str = ""
    turn_id: str = ""


@dataclass(frozen=True, slots=True)
class Decision:
    kind: DecisionKind
    message: str = ""
    rule_key: str = ""
    args: Mapping[str, Any] | None = None
    reason: str = ""
    rule: str = ""
    asked_by_tool: bool = False

    @property
    def allowed(self) -> bool:
        return self.kind in ("allow", "modify")

    def directive(self) -> dict[str, Any] | None:
        if self.kind == "block":
            return {"action": "block", "message": self.message}
        if self.kind == "approve" and self.asked_by_tool:
            return None
        if self.kind == "approve":
            return {"action": "approve", "message": self.message, "rule_key": self.rule_key}
        if self.kind == "modify":
            return {"action": "modify", "args": dict(self.args or {})}
        return None


ALLOW = Decision("allow")


def block(message: str, reason: str, rule: str = "") -> Decision:
    return Decision("block", message=message, reason=reason, rule=rule)


@dataclass(frozen=True, slots=True)
class SessionPolicy:
    mode: Mode
    cwd: str = ""
    deny: tuple[str, ...] = ()
    ask: tuple[str, ...] = ()
    allow: tuple[str, ...] = ()
    default: Fallback = "allow"
    protected: tuple[str, ...] = ()
    denied_read: tuple[str, ...] = ()
    config_error: str = ""
    hook_allow: bool = True
    role: Role = "orchestrator"
    exec_network: Literal["off", "loopback", "on"] = "off"
    hermes_home: str = ""
    hermes_root: str = ""
    ship_closed: str = ""
    bot: BotRules | None = None
    asked_by: str = ""
    origin: TurnOrigin | None = None
    board_folder: Callable[[str | None], str | None] | None = None
    rules: RulesDoc | None = None
    reviewer: Callable[..., Any] | None = None
    redact: Callable[[str], str] | None = None
    park: Callable[..., None] | None = None
    approvals_problem: str = ""
    careful: str = ""
    mounts: tuple[str, ...] = ()
    own_computer: bool = False
    shell_elsewhere: Callable[[], bool] | None = None
    surface: str = "cli"
