"""``boopis.policy``: the one permission function.

``check(call, session)`` is used by the ``pre_tool_call`` hook now and by the exec kernel later
(ADR-0005: ``ctx.dispatch_tool`` bypasses hooks, so the kernel calls this same function).

Order, first to last:

0. a call that would read a ``denied_read_paths`` path blocks, in both modes, before anything can allow it (a hard deny,
   never an ask: ``policy/denied.py``); then, for a session that runs for a bot, the host protections (B47,
   ``policy/protections.py``): a call that would answer for the owner or change a governance file blocks;
1. an invalid configuration allows read-only tools only;
2. a ``deny`` rule blocks (any source; deny beats ask beats allow);
3. a write to a protected path blocks;
4. governed mode blocks everything but the boopis tools and read-only Hermes tools, and gives each
   role (orchestrator, worker) only its own boopis tools. It has no shell (``terminal``) at all, and its
   ``read_file`` and ``search_files`` reach only the workspace. No ``allow`` rule can widen it. Outside
   governed mode the cascade tool ``dispatch`` is refused: it has no cascade to run;
4a. the permission scale (``policy/careful.py``, ADR-0057): on the Session tab's surface the engine's direct-write
   tools are refused at every step and an unknown step runs read-only tools only; Supervised asks before every
   ``ship`` and ``exec``, Auto-accept edits before every ``exec``; Auto and Full access skip step 7's network ask, and
   Full access turns every ask into allow (blocks stay blocks);
4b. for a session that runs for a bot, the bot's capability tier (``policy/tiers.py``): Block refuses; then the rules
   engine (``rules/gate.py``, ADR-0060): this bot's exceptions remove what they except, a global rule that applies is a
   card naming it (a reviewer failure holds the call at a card), and the bot's Ask row left is its own card; Allow goes
   on (it never widens anything below and never switches a global rule off);
5. an ``ask`` rule asks a human;
6. an ``allow`` rule allows;
7. in governed mode a network tool (``web_search``, ``web_extract``, ``vision_analyze``, ...) that no rule allowed asks
   human: it sends data out. From an exec cell a network tool is refused unless ``exec.network`` is ``on``
   (step 2's neighbour: the sandbox keeps the cell off the network, so the plugin must not lend it one);
8. otherwise the configured default (``allow`` unless set) applies;
9. a bot's ``kanban_create`` that would be allowed is filed as one card per job, ordered by ``parents``, in the
   project's folder (``policy/kanban.py``): a ``modify``, or a refusal when its text waits for work it does not name.

A bot whose engine settings approve cards without a person (B47 H7, ``protections.approvals_problem``) has every ask
refused instead.

Any exception blocks (fail closed).
"""

from __future__ import annotations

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


def validate_rule(text: str) -> str | None:
    """None when ``text`` is a well-formed rule, else why not."""
    try:
        parse_rule(text)
    except ValueError as exc:
        return str(exc)
    return None


@lru_cache(maxsize=64)
def _parsed(texts: tuple[str, ...]) -> tuple[Rule, ...]:
    return parse_rules(texts)


def check(call: ToolCall, session: SessionPolicy) -> Decision:
    """Allow, block, ask a human, or modify. Never raises."""
    try:
        decision = careful.lift(_check(call, session, load_defaults()), session)
        if decision.kind == "approve" and session.bot is not None and session.approvals_problem:
            from .protections import approvals_off_block

            return approvals_off_block(session.approvals_problem)
        if decision.kind == "allow" and call.tool == "kanban_create":
            from .kanban import decide as decide_card

            return decide_card(call, session) or decision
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
            # the rules engine (ADR-0060): an exception for this bot, then a global rule's card, then the bot's Ask row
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
    for rule in _parsed(session.ask):
        if match_rule(rule, call, root, defaults, deny_like=True) is not Match.NO:
            return _ask(rule.text, call, session)
    for rule in _parsed(session.allow):
        if match_rule(rule, call, root, defaults, deny_like=False) is Match.YES:
            return ALLOW
    if session.mode == "governed" and call.tool in defaults.network_tools and not careful.skips_network_ask(session):
        return _ask(
            "network", call, session
        )  # a read-only tool that sends data out: a human, or an allow rule, decides
    if session.default == "deny":
        return block(f"{call.tool} is not covered by an allow rule.", "default_deny")
    if session.default == "ask":
        return _ask("default", call, session)
    return ALLOW


def _blank_refusal(call: ToolCall, session: SessionPolicy) -> Decision | None:
    """A session's orchestrator may leave a blank; a bot, a worker and an exec cell may not (ADR-0065, fail closed)."""
    from ..blanks.text import BOT_REFUSAL, WORKER_REFUSAL

    if session.bot is not None:
        return block(BOT_REFUSAL, "bot_no_blanks")
    if session.role == "worker":
        return block(WORKER_REFUSAL, "worker_no_blanks")
    if call.source != "hook" or call.principal:
        return block(f"{call.tool} is called by the agent itself, not from exec or a mod.", "kernel_denied")
    return None


def _ask(rule_text: str, call: ToolCall, session: SessionPolicy) -> Decision:
    """Ask a human, unless a Claude Code hook already allowed this call. That skips only this policy's own prompts:
    a deny, a protected path and governed mode were decided before this step, and Hermes's own approvals and hardline
    blocks still apply, because ``allow`` is not a Hermes directive."""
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
