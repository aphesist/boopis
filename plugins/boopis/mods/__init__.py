from __future__ import annotations

import threading
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .service import ModService

_service: ModService | None = None
_lock = threading.Lock()


def current() -> ModService:
    global _service
    with _lock:
        if _service is None:
            from ..hooks import runtime
            from .service import ModService

            _service = ModService(runtime())
        return _service


def use(value: ModService | None) -> None:
    global _service
    with _lock:
        _service = value
