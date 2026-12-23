from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Any

from . import pool
from .pool import Grant, Outcome, Row

PROVIDER = "openai-codex"
SOURCE = "manual:boopis_chatgpt"
LABEL = "boopis ChatGPT sign-in"
REF = "secret://chatgpt/access_token"
BASE_URL_REF = "secret://chatgpt/base_url"
BASE_URL = "https://api.openai.com/v1"
EVERY_S = 300.0
WAITING_S = 30.0

_lock = threading.Lock()


def _read_grant() -> Grant | None:
    token = pool.read_ref(REF)
    if token is None:
        return None
    base_url = pool.read_ref(BASE_URL_REF)
    if base_url is None:
        return None
    return Grant(token, base_url)


ROW = Row(PROVIDER, SOURCE, LABEL, BASE_URL, _read_grant)


def sync(read_grant: Callable[[], Grant | None] | None = None, pool_api: Callable[[], Any] = pool.pool_api) -> Outcome:
    row = ROW if read_grant is None else Row(PROVIDER, SOURCE, LABEL, BASE_URL, read_grant)
    return pool.sync(row, pool_api, _lock, "ChatGPT")


def next_wait(outcome: Outcome | None, every_s: float = EVERY_S, waiting_s: float = WAITING_S) -> float:
    return pool.next_wait(outcome, every_s, waiting_s)


def start(every_s: float = EVERY_S, waiting_s: float = WAITING_S) -> threading.Event:
    return pool.start(pool.Watch("ChatGPT", "signins.chatgpt"), sync, "boopis-chatgpt-signin", every_s, waiting_s)
