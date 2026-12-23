from __future__ import annotations

import threading
from collections import OrderedDict

_MAX = 512


class Grants:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._calls: OrderedDict[tuple[str, str], None] = OrderedDict()

    def add(self, session_id: str, tool_call_id: str) -> None:
        if not tool_call_id:
            return
        with self._lock:
            self._calls[(session_id, tool_call_id)] = None
            while len(self._calls) > _MAX:
                self._calls.popitem(last=False)

    def consume(self, session_id: str, tool_call_id: str) -> bool:
        with self._lock:
            return self._calls.pop((session_id, tool_call_id), 0) is None

    def clear(self) -> None:
        with self._lock:
            self._calls.clear()


_grants = Grants()


def add_allow(session_id: str, tool_call_id: str) -> None:
    _grants.add(session_id, tool_call_id)


def consume_allow(session_id: str, tool_call_id: str) -> bool:
    return _grants.consume(session_id, tool_call_id)


def reset() -> None:
    _grants.clear()
