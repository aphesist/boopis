"""The part of Hermes's ``PluginContext`` this plugin uses, as a typed protocol.

Only ``ctx`` and the documented public plugin API are used (hermes_cli/data/plugin_api.json). Tests
pass a recording implementation of this protocol; Hermes passes its real context.
"""

from __future__ import annotations

import contextlib
from collections.abc import Callable, Generator, Mapping
from typing import Any, Protocol


class PluginCtx(Protocol):
    @property
    def plugin_id(self) -> str: ...

    def get_config(self, key: str, default: Any = None) -> Any: ...

    def session_cwd(self) -> str: ...

    def emit_to_session(self, session_id: str, event: str, payload: dict[str, Any] | None = None) -> bool: ...

    def call_mcp(
        self, server: str, tool: str, arguments: dict[str, Any] | None = ..., timeout: float = ...
    ) -> dict[str, Any]: ...

    def register_hook(self, hook_name: str, callback: Callable[..., Any]) -> Any: ...

    def dispatch_tool(self, tool_name: str, args: dict[str, Any], **kwargs: Any) -> str: ...

    def register_rpc(self, name: str, handler: Callable[..., Any]) -> Any: ...

    def register_system_prompt_section(
        self, id: str, content: str | Callable[[Mapping[str, Any]], str], *, position: str = ...
    ) -> Any: ...


_bound: PluginCtx | None = None


def bind(ctx: PluginCtx) -> None:
    """Remember the plugin context ``register`` was given (the runtime is built from it on first use)."""
    global _bound
    _bound = ctx


def bound() -> PluginCtx:
    if _bound is None:
        raise RuntimeError("the boopis plugin is not registered (register(ctx) did not run)")
    return _bound


def hermes_version() -> str:
    """The running Hermes release, ``"unknown"`` when it cannot be read.

    Read from the installed distribution's metadata. A source checkout reports ``0.0.0``, which is
    not a release and is reported as unknown (docs/STANDARDS.md rule 4).
    """
    from importlib import metadata

    try:
        found = metadata.version("hermes-agent")
    except metadata.PackageNotFoundError:
        return "unknown"
    return "unknown" if found in ("", "0.0.0") else found


def hermes_home() -> str:
    """The active profile's home. ``hermes_constants`` is on the public plugin API list."""
    from hermes_constants import get_hermes_home  # pyright: ignore[reportMissingImports]

    return str(get_hermes_home())


@contextlib.contextmanager
def home_secret_scope() -> Generator[None]:
    """The active profile's secret scope, bound around work done outside every turn (a sign-in's pool sync, a plugin
    RPC's side call of the model): on the multiplexed gateway the engine refuses to read a profile's secret outside a
    scope, and its auxiliary client finds no credential for the profile's provider. Only the engine's public API
    (``agent.secret_scope``, on its plugin API list): the mapping it builds for the home
    (``build_profile_secret_scope``: its ``.env`` and secret sources), stamped with the home, and reset afterwards.
    Elsewhere nothing is bound and the engine reads as it always has."""
    try:
        from agent import secret_scope  # pyright: ignore[reportMissingImports]  # the engine's public plugin API
    except ImportError:  # outside the engine (a test without one): there is no scope to bind
        yield
        return
    if not secret_scope.is_multiplex_active():
        yield
        return
    from pathlib import Path

    home = Path(hermes_home())
    token = secret_scope.set_secret_scope(secret_scope.build_profile_secret_scope(home), profile_home=str(home))
    try:
        yield
    finally:
        secret_scope.reset_secret_scope(token)
