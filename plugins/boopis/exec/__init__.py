from __future__ import annotations

import sys

from .registry import registry
from .run import run_exec, to_json

__all__ = ["abandon", "available", "interrupt", "run_exec", "shutdown", "stop_session", "to_json"]


def available() -> bool:
    return sys.platform != "win32"


def stop_session(session_id: str, why: str) -> None:
    registry().stop_session(session_id, why)


def abandon(session_id: str) -> bool:
    return registry().abandon(session_id)


def interrupt(key: str) -> bool:
    return registry().interrupt(key)


def shutdown() -> None:
    registry().shutdown()
