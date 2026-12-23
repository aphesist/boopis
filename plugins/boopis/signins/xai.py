from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Any

from . import pool
from .pool import Grant, Outcome, Row

PROVIDER = "xai-oauth"
SOURCE = "manual:boopis_xai"
LABEL = "boopis SuperGrok sign-in"
REF = "secret://xai/access_token"
BASE_URL = "https://api.x.ai/v1"
EVERY_S = 60.0
WAITING_S = 30.0

_lock = threading.Lock()


def _read_token() -> str | None:
    return pool.read_ref(REF)


def sync(read_token: Callable[[], str | None] = _read_token, pool_api: Callable[[], Any] = pool.pool_api) -> Outcome:
    def read() -> Grant | None:
        token = read_token()
        return None if token is None else Grant(token)

    return pool.sync(Row(PROVIDER, SOURCE, LABEL, BASE_URL, read), pool_api, _lock, "SuperGrok")


def next_wait(outcome: Outcome | None, every_s: float = EVERY_S, waiting_s: float = WAITING_S) -> float:
    return pool.next_wait(outcome, every_s, waiting_s)


def start(every_s: float = EVERY_S, waiting_s: float = WAITING_S) -> threading.Event:
    return pool.start(pool.Watch("SuperGrok", "signins.xai"), sync, "boopis-xai-signin", every_s, waiting_s)
