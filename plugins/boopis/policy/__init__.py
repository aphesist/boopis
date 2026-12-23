from __future__ import annotations

from dataclasses import replace
from functools import lru_cache

from ..util.log import get_logger
from . import careful
from .data import Defaults, load_defaults
from .denied import denied_read
from .governed import governed_decision, outside_workspace
from .rules import Match, Rule, match_rule, parse_rule, parse_rules, paths_of, protected_match
from .types import ALLOW, Decision, SessionPolicy, ToolCall, block

__all__ = [
    "ALLOW",
    "Decision",
    "SessionPolicy",
    "ToolCall",
    "check",
    "parse_rule",
    "validate_rule",
]

_log = get_logger("policy")
WORKER_ASKS = frozenset({"ship", "exec"})


def validate_rule(text: str) -> str | None:
    try:
        parse_rule(text)
    except ValueError as exc:
        return str(exc)
    return None


@lru_cache(maxsize=64)
def _parsed(texts: tuple[str, ...]) -> tuple[Rule, ...]:
    return parse_rules(texts)


def check(call: ToolCall, session: SessionPolicy) -> Decision:
    try:
        decision = careful.lift(_check(call, session, load_defaults()), session)
        if decision.kind == "approve" and session.bot is not None and session.approvals_problem:
            from .protections import approvals_off_block

            return approvals_off_block(session.approvals_problem)
        if decision.kind == "allow" and call.tool == "kanban_create":
            from .kanban import decide as decide_card

            return decide_card(call, session) or decision
        if (
            decision.kind == "approve"
            and session.role == "worker"
            and call.tool in WORKER_ASKS
            and call.source == "hook"
        ):
            return replace(decision, asked_by_tool=True)
        return decision
    except Exception:  # noqa: BLE001 - a policy that errors denies
        _log.error("policy failed closed for tool=%s session=%s", call.tool, call.session_id, exc_info=True)
        return block("boopis policy could not judge this call, so it was blocked.", "fail_closed")


def _check(call: ToolCall, session: SessionPolicy, defaults: Defaults) -> Decision:
    denied = denied_read(call, defaults, session)
    if denied is not None:
        return denied
    if call.tool in defaults.blank_tools:
        refused = _blank_refusal(call, session)
        if refused is not None:
            return refused
    if session.bot is not None:
        from .protections import decide as protect

        protected_by_host = protect(call, session, defaults)
        if protected_by_host is not None:
            return protected_by_host
    if session.config_error:
        confined = session.mode == "governed" and call.tool in defaults.workspace_confined_tools
        if call.tool in defaults.read_only_tools and call.tool not in defaults.network_tools:
            if confined and outside_workspace(call, defaults, session.cwd):
                return block(
                    "boopis configuration is invalid, so only read-only tools inside the project run.",
                    "config_invalid",
                )
            return ALLOW
        return block(
            f"boopis configuration is invalid, so only read-only tools run: {session.config_error}",
            "config_invalid",
        )
    root = session.cwd
    for rule in _parsed(session.deny):
        if match_rule(rule, call, root, defaults, deny_like=True) is not Match.NO:
            return block(f"Blocked by the permission rule {rule.text}.", "deny_rule", rule.text)
    if call.source != "hook" and call.tool in defaults.kernel_denied_tools:
        return block(
            f"{call.tool} cannot be called from inside exec: it would wait on its own kernel.", "kernel_denied"
        )
    if call.principal.startswith("mod:"):
        from .mods import decide as decide_mod

        return decide_mod(call, session, defaults)
    if call.source == "kernel" and call.tool in defaults.network_tools and session.exec_network != "on":
        return block(
            f"{call.tool} reaches the network, and exec's network is off (exec.network), so a cell cannot call it: "
            "the sandbox exists to keep code off the network. Call it directly, outside exec.",
            "network",
        )
    protected = _protected(call, session, defaults)
    if protected is not None:
        return protected
    if session.mode == "governed":
        verdict = governed_decision(call, defaults, session.role, session.ship_closed, root)
        if verdict.kind == "block":
            return verdict
    elif call.tool in defaults.governed_only_tools:
        return block(
            f"`{call.tool}` runs the governed model cascade and is available in governed mode only.", "ungoverned"
        )
    step = careful.step_decision(call, session, defaults)
    if step is not None:
        return step
    if session.bot is not None:
        from .tiers import decide as decide_tier

        tier = decide_tier(call, session, defaults)
        if tier is not None and tier.kind == "block":
            return tier
        if session.rules is not None:
            from ..rules.gate import decide as decide_rules

            ruled = decide_rules(
                call,
                session,
                defaults,
                tier,
                llm=session.reviewer,
                redact=session.redact or (lambda s: s),
                park=session.park,
            )
            if ruled is not None:
                return ruled
        elif tier is not None:
            return tier
    allowed = any(match_rule(r, call, root, defaults, deny_like=False) is Match.YES for r in _parsed(session.allow))
    for rule in _parsed(session.ask):
        asks = match_rule(rule, call, root, defaults, deny_like=True)
        if asks is Match.NO or (asks is Match.BY_NAME and session.default == "deny" and not allowed):
            continue
        return _ask(rule.text, call, session)
    if allowed:
        return ALLOW
    if session.mode == "governed" and call.tool in defaults.network_tools and not careful.skips_network_ask(session):
        return _ask("network", call, session)
    if session.default == "deny":
        return block(f"{call.tool} is not covered by an allow rule.", "default_deny")
    if session.default == "ask":
        return _ask("default", call, session)
    return ALLOW


def _blank_refusal(call: ToolCall, session: SessionPolicy) -> Decision | None:
    from ..blanks.text import BOT_REFUSAL, WORKER_REFUSAL

    if session.bot is not None:
        return block(BOT_REFUSAL, "bot_no_blanks")
    if session.role == "worker":
        return block(WORKER_REFUSAL, "worker_no_blanks")
    if call.source != "hook" or call.principal:
        return block(f"{call.tool} is called by the agent itself, not from exec or a mod.", "kernel_denied")
    return None


def _ask(rule_text: str, call: ToolCall, session: SessionPolicy) -> Decision:
    if session.hook_allow and call.tool_call_id:
        from ..compat.hooks.grants import consume_allow

        if consume_allow(call.session_id, call.tool_call_id):
            return ALLOW
    who = f"{session.bot.name} asks: " if session.bot is not None else ""
    asked = f" {session.asked_by}" if session.bot is not None and session.asked_by else ""
    return Decision(
        "approve",
        message=f"{who}The permission rule {rule_text} asks for confirmation before {call.tool} runs.{asked}",
        rule_key=f"boopis:{rule_text}",
        reason="ask_rule",
        rule=rule_text,
    )


def _protected(call: ToolCall, session: SessionPolicy, defaults: Defaults) -> Decision | None:
    if call.tool not in defaults.write_tools:
        return None
    paths = paths_of(call, defaults)
    if paths is None:
        return block(f"{call.tool} was blocked: its target path could not be determined.", "protected_path")
    globs = (*defaults.protected_defaults, *session.protected)
    for path in paths:
        hit = protected_match(globs, path, session.cwd, session.mounts)
        if hit is not None:
            return block(f"{path} is protected ({hit}); it cannot be changed by the agent.", "protected_path", hit)
    return None
