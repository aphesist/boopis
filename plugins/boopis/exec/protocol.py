from __future__ import annotations

import contextlib
import json
import socket
import threading
from typing import Any

PROTOCOL = "hx-kernel-v1"
MAX_FRAME = 64 << 20


class ChannelClosedError(Exception): ...


class Channel:
    def __init__(self, sock: socket.socket) -> None:
        self._sock = sock
        self._reader = sock.makefile("rb", buffering=1 << 16)
        self._write_lock = threading.Lock()

    def send(self, frame: dict[str, Any]) -> None:
        data = (json.dumps({"jsonrpc": "2.0", **frame}, separators=(",", ":")) + "\n").encode("utf-8")
        try:
            with self._write_lock:
                self._sock.sendall(data)
        except OSError as exc:
            raise ChannelClosedError(str(exc)) from exc

    def read(self) -> dict[str, Any] | None:
        while True:
            try:
                line = self._reader.readline(MAX_FRAME + 1)
            except (OSError, ValueError):
                return None
            if not line:
                return None
            if len(line) > MAX_FRAME and not line.endswith(b"\n"):
                return None
            try:
                frame = json.loads(line)
            except ValueError:
                continue
            if isinstance(frame, dict):
                return frame

    def close(self) -> None:
        for closer in (lambda: self._sock.shutdown(socket.SHUT_RDWR), self._reader.close, self._sock.close):
            with contextlib.suppress(OSError, ValueError, AttributeError):
                closer()
