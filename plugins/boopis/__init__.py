from __future__ import annotations

import contextlib
import threading
from collections.abc import Callable
from importlib import import_module
from pathlib import Path
from typing import Any

HOOKS = (
    "pre_tool_call",
    "post_tool_call",
    "post_api_request",
    "post_auxiliary_call",
    "pre_llm_call",
    "on_session_start",
    "on_session_end",
    "on_session_finalize",
    "subagent_start",
    "subagent_stop",
    "post_approval_response",
    "kanban_task_completed",
    "kanban_task_blocked",
)
RPC_METHODS = (
    "describe",
    "mode.set",
    "mode.once",
    "turns.bind",
    "turns.models",
    "budget.state",
    "budget.get",
    "budget.set",
    "ledger.tail",
    "ledger.verify",
    "ledger.stats",
    "cascade.state",
    "cascade.start_tier",
    "dispatch.roster",
    "prices.refresh",
    "blank.fill",
    "blank.list",
    "checkpoint.list",
    "checkpoint.diff",
    "checkpoint.rewind",
    "careful.set",
    "continue.arm",
    "continue.chain",
    "form.submit",
    "form.cancel",
    "form.list",
    "worker.stop",
    "mod.press",
    "mod.input",
    "mod.select",
    "mod.props",
    "mod.list",
    "mod.unload",
    "mod.install.prepare",
    "mod.install.confirm",
    "bots.read",
    "bots.write",
    "bots.guide",
    "bots.toolsets",
    "bots.project",
    "bots.inspect",
    "bots.archive",
    "bots.restore",
    "bots.delete",
    "bots.main",
    "bots.interview",
    "control.set",
    "control.state",
    "rules.draft",
    "rules.explain",
    "rules.reviewer.rank",
    "rules.grant",
    "rules.kinds",
    "feedforward.read",
    "feedforward.commit",
    "store.prepare",
    "store.confirm",
    "store.uninstall",
    "store.diff",
    "store.rollback",
    "store.set_enabled",
    "store.list",
    "store.repair",
    "store.removed.set",
    "store.policy.get",
    "store.policy.set",
)


def _lazy(module: str, name: str) -> Callable[..., Any]:
    def call(*args: Any, **kwargs: Any) -> Any:
        return getattr(import_module(f"{__name__}.{module}"), name)(*args, **kwargs)

    call.__name__ = name
    return call


def _observed(hook: str) -> Callable[..., Any]:
    real = _lazy("hooks", hook)
    if hook not in ("pre_tool_call", "post_tool_call", "on_session_end"):
        return real

    def call(*args: Any, **kwargs: Any) -> Any:
        result = real(*args, **kwargs)
        with contextlib.suppress(Exception):
            import_module(f"{__name__}.activity").observe(hook, kwargs, result)
        return result

    call.__name__ = hook
    return call


def _rpc(method: str) -> Callable[..., Any]:
    def call(params: dict[str, Any], **kwargs: Any) -> Any:
        handlers = import_module(f"{__name__}.rpc").handlers()
        return handlers[method](params, **kwargs)

    call.__name__ = "rpc_" + method.replace(".", "_")
    return call


def register(ctx: Any) -> None:
    from .hostsecrets.channel import capture_environment

    capture_environment()
    from .hostops import channel as hostops

    if hostops.capture_environment() is not None:
        threading.Thread(target=hostops.probe, name="boopis-host-ops-probe", daemon=True).start()
    from .blanks.tool import TOOLSET as BLANKS_TOOLSET
    from .blanks.tool import leave_blank_handler
    from .forms.tools import ask_handler, request_credential_handler, request_input_handler
    from .hermes_api import bind
    from .tools import (
        TOOLSET,
        dispatch_handler,
        exec_handler,
        exec_ready,
        hx_ready,
        pack_handler,
        ship_handler,
        tool_schemas,
    )
    from .tools.house import house_ready, propose_team_handler, replay_onboarding_handler

    bind(ctx)
    from .compat import register as register_compat

    register_compat(ctx)
    handlers = {
        "pack": pack_handler,
        "exec": exec_handler,
        "ship": ship_handler,
        "dispatch": dispatch_handler,
        "request_input": request_input_handler,
        "request_credential": request_credential_handler,
        "ask": ask_handler,
        "house_propose_team": propose_team_handler,
        "house_replay_onboarding": replay_onboarding_handler,
        "leave_blank": leave_blank_handler,
    }
    toolsets = {"leave_blank": BLANKS_TOOLSET}
    needs_hx = {"pack", "ship", "dispatch"}
    house_tools = dict.fromkeys(("house_propose_team", "house_replay_onboarding"), house_ready)
    checks = {"exec": exec_ready} | house_tools | dict.fromkeys(needs_hx, hx_ready)
    for name, schema in tool_schemas().items():
        ctx.register_tool(
            name=name,
            toolset=toolsets.get(name, TOOLSET),
            schema=schema,
            handler=handlers[name],
            check_fn=checks.get(name),
            description=schema["description"],
        )

    for hook in HOOKS:
        ctx.register_hook(hook, _observed(hook))
    for method in RPC_METHODS:
        ctx.register_rpc(method, _rpc(method))
    ctx.register_system_prompt_section("boopis", _lazy("hooks", "system_prompt_section"))
    _register_delegation(ctx)
    _register_secret_source(ctx)
    _register_reviewer(ctx)
    _start_recovery()
    _start_signins()
    on_unload = getattr(ctx, "on_unload", None)
    if callable(on_unload):
        on_unload(_lazy("hx", "shutdown"))
        on_unload(_lazy("exec", "shutdown"))


def _register_reviewer(ctx: Any) -> None:
    register = getattr(ctx, "register_auxiliary_task", None)
    if not callable(register):
        return
    try:
        register(
            "boopis_reviewer",
            display_name="boopis rules reviewer",
            description=(
                "Checks a bot's action against the owner's rules (boopis). Chosen in boopis, Settings, Approvals."
            ),
            defaults={"timeout": 8},
        )
    except Exception:  # noqa: BLE001 - an engine that refuses the task leaves the reviewer unset (calls are held)
        from .util.log import get_logger

        get_logger("rules").warning("the reviewer's auxiliary task could not be registered", exc_info=True)
    try:
        register(
            "boopis_interview",
            display_name="boopis new-bot interview",
            description="Writes a new bot's questions, description and instructions from your answers (boopis).",
            defaults={"timeout": 8},
        )
    except Exception:  # noqa: BLE001 - without it the interview uses its fixed cards and a template
        from .util.log import get_logger

        get_logger("bots").warning("the interview's auxiliary task could not be registered", exc_info=True)


def _register_delegation(ctx: Any) -> None:
    register = getattr(ctx, "register_delegation_provider", None)
    if not callable(register):
        return
    from .governance.delegation import make_provider

    register(make_provider())


def _register_secret_source(ctx: Any) -> None:
    register = getattr(ctx, "register_secret_source", None)
    if not callable(register):
        return
    from .hostsecrets.source import make_source

    register(make_source())


def _start_signins() -> None:
    from .hostsecrets.channel import capture_environment

    if capture_environment() is None or not _in_root_home():
        return
    from .signins import chatgpt, copilot, xai

    chatgpt.start()
    copilot.start()
    xai.start()


def _in_root_home() -> bool:
    try:
        from .bots.homes import default_root
        from .hermes_api import hermes_home

        return Path(hermes_home()).resolve() == default_root().resolve()
    except Exception:  # noqa: BLE001 - an engine that cannot name its homes keeps the old behaviour
        return True


def _start_recovery() -> None:
    import contextvars
    import threading

    context = contextvars.copy_context()
    threading.Thread(
        target=context.run, args=(_lazy("hooks", "recover_on_start"),), daemon=True, name="boopis-recover"
    ).start()
