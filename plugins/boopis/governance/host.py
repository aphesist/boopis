from __future__ import annotations

from collections.abc import Mapping
from typing import Any, cast

from ..util.log import get_logger

_log = get_logger("governance.host")
BACKEND = "boopis"


def _config() -> Mapping[str, Any]:
    from hermes_cli.config import load_config_readonly  # pyright: ignore[reportMissingImports]  # public plugin API

    return cast(Mapping[str, Any], load_config_readonly() or {})


def provider_known(name: str) -> bool:
    try:
        cfg = _config()
        providers = cfg.get("providers")
        if isinstance(providers, Mapping) and name in cast(Mapping[str, Any], providers):
            return True
        custom = cfg.get("custom_providers")
        if isinstance(custom, list) and any(
            isinstance(c, Mapping) and cast(Mapping[str, Any], c).get("name") == name for c in cast("list[Any]", custom)
        ):
            return True
        from providers import get_provider_profile  # pyright: ignore[reportMissingImports]  # public plugin API

        return get_provider_profile(name) is not None
    except Exception:  # noqa: BLE001
        _log.warning("could not check provider %s against Hermes's configuration", name, exc_info=True)
        return False


def delegation_backend() -> str | None:
    try:
        section = _config().get("delegation")
        backend = cast(Mapping[str, Any], section).get("backend") if isinstance(section, Mapping) else None
        return str(backend).strip().lower() or "default" if backend is not None else "default"
    except Exception:  # noqa: BLE001
        _log.warning("could not read delegation.backend", exc_info=True)
        return None


def active_parent() -> Any:
    try:
        from agent.subagent_lifecycle import get_active_subagent_parent  # pyright: ignore[reportMissingImports]

        return get_active_subagent_parent()
    except Exception:  # noqa: BLE001
        _log.warning("no active parent agent could be found", exc_info=True)
        return None


def model_in_use(agent: Any, session_id: str) -> tuple[str, str] | None:
    if agent is None or str(getattr(agent, "session_id", None) or "") != session_id:
        return None
    provider, model = str(getattr(agent, "provider", None) or ""), str(getattr(agent, "model", None) or "")
    return (provider, model) if provider and model else None


def approvals_mode() -> str | None:
    try:
        section = _config().get("approvals")
        mode = cast(Mapping[str, Any], section).get("mode") if isinstance(section, Mapping) else None
        if mode is False:
            return "off"
        return str(mode).strip().lower() or "manual" if mode is not None else "manual"
    except Exception:  # noqa: BLE001
        _log.warning("could not read approvals.mode", exc_info=True)
        return None
