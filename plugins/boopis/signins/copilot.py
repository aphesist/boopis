from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Any

from . import pool
from .pool import Grant, Outcome, Row

PROVIDER = "copilot"
SOURCE = "manual:boopis_copilot"
LABEL = "boopis GitHub Copilot sign-in"
REF = "secret://copilot/github_token"
EVERY_S = 300.0
WAITING_S = 30.0

_lock = threading.Lock()


def _read_grant() -> Grant | None:
    token = pool.read_ref(REF)
    return None if token is None else Grant(token)


ROW = Row(PROVIDER, SOURCE, LABEL, None, _read_grant)


def sync(read_grant: Callable[[], Grant | None] | None = None, pool_api: Callable[[], Any] = pool.pool_api) -> Outcome:
    row = ROW if read_grant is None else Row(PROVIDER, SOURCE, LABEL, None, read_grant)
    return pool.sync(row, pool_api, _lock, "Copilot")


def next_wait(outcome: Outcome | None, every_s: float = EVERY_S, waiting_s: float = WAITING_S) -> float:
    return pool.next_wait(outcome, every_s, waiting_s)


def start(every_s: float = EVERY_S, waiting_s: float = WAITING_S) -> threading.Event:
    return pool.start(pool.Watch("Copilot", "signins.copilot"), sync, "boopis-copilot-signin", every_s, waiting_s)
