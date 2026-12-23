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
    global _bound
    _bound = ctx


def bound() -> PluginCtx:
    if _bound is None:
        raise RuntimeError("the boopis plugin is not registered (register(ctx) did not run)")
    return _bound


def hermes_version() -> str:
    from importlib import metadata

    try:
        found = metadata.version("hermes-agent")
    except metadata.PackageNotFoundError:
        return "unknown"
    return "unknown" if found in ("", "0.0.0") else found


def hermes_home() -> str:
    from hermes_constants import get_hermes_home  # pyright: ignore[reportMissingImports]

    return str(get_hermes_home())


@contextlib.contextmanager
def home_secret_scope() -> Generator[None]:
    try:
        from agent import secret_scope  # pyright: ignore[reportMissingImports]  # the engine's public plugin API
    except ImportError:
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
