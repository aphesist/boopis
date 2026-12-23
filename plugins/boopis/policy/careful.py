from __future__ import annotations

from typing import Final, Literal

from .data import Defaults
from .types import ALLOW, Decision, SessionPolicy, ToolCall, block

Careful = Literal["supervised", "auto_edits", "auto", "full"]
Surface = Literal["session", "bot", "cli"]
STEPS: Final[tuple[Careful, ...]] = ("supervised", "auto_edits", "auto", "full")
GOVERNED_STEPS: Final[frozenset[str]] = frozenset({"supervised", "auto_edits", "auto"})
SURFACES: Final[tuple[Surface, ...]] = ("session", "bot", "cli")
NAMES: Final[dict[str, str]] = {
    "supervised": "Supervised",
    "auto_edits": "Auto-accept edits",
    "auto": "Auto",
    "full": "Full access",
}
_WHAT = {"ship": "change", "exec": "command"}


def mode_of(careful: str) -> str:
    return "ungoverned" if careful == "full" else "governed"


def step_decision(call: ToolCall, session: SessionPolicy, defaults: Defaults) -> Decision | None:
    if session.surface != "session":
        return _ask_of_step(call, session)
    if call.source == "kernel_sh":
        return None
    read_only = call.tool in defaults.read_only_tools
    if session.careful not in STEPS:
        if read_only and call.tool not in defaults.network_tools:
            return None
        return block(
            "This session's permission step is not known, so only read-only tools run until it is set.",
            "careful_unset",
        )
    if call.tool not in defaults.own_tools and not read_only and call.tool not in defaults.network_tools:
        return block(
            f"In the Session tab every change goes through ship, so `{call.tool}` is not available here.",
            "session_surface",
        )
    return _ask_of_step(call, session)


def _ask_of_step(call: ToolCall, session: SessionPolicy) -> Decision | None:
    careful = session.careful
    if careful == "supervised" and call.tool in ("ship", "exec"):
        return _ask(careful, call)
    if careful == "auto_edits" and call.tool == "exec":
        return _ask(careful, call)
    return None


def _ask(careful: str, call: ToolCall) -> Decision:
    rule = f"careful.{careful}"
    what = _WHAT.get(call.tool, call.tool)
    every = "every change and every command" if careful == "supervised" else "every command"
    return Decision(
        "approve",
        message=f"{NAMES[careful]} asks before {every}: allow this {what}?",
        rule_key=f"boopis:{rule}.{call.tool}",
        reason="careful",
        rule=rule,
    )


def skips_network_ask(session: SessionPolicy) -> bool:
    return session.careful in ("auto", "full")


def lift(decision: Decision, session: SessionPolicy) -> Decision:
    if session.careful == "full" and decision.kind == "approve":
        return ALLOW
    return decision
