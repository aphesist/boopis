from __future__ import annotations

import json
import os
import socket
import sys
import threading
import types
from dataclasses import dataclass, field
from typing import Any, Literal

from ..errors import BoopisError
from ..util.log import get_logger
from .refs import SecretRef, parse_ref

PROTOCOL = "hx-host-secrets-v1"
SOCKET_ENV = "BOOPIS_HOST_SECRETS_SOCKET"
TOKEN_ENV = "BOOPIS_HOST_SECRETS_TOKEN"  # noqa: S105 - the name of the variable, not a secret
TIMEOUT_S = 2.0
MAX_REPLY_BYTES = 64 * 1024

_log = get_logger("hostsecrets")
Kind = Literal["no_host", "unauthorized", "not_found", "unavailable", "invalid", "timeout", "protocol"]
_KIND_OF_CODE: dict[str, Kind] = {
    "hx.secrets.not_found": "not_found",
    "hx.host.unauthorized": "unauthorized",
    "hx.secrets.unavailable": "unavailable",
    "hx.secrets.failed": "unavailable",
    "hx.invalid_params": "invalid",
    "hx.invalid_request": "invalid",
    "hx.method_not_found": "invalid",
}


class ChannelError(BoopisError):
    def __init__(self, kind: Kind, code: str, message: str) -> None:
        self.kind: Kind = kind
        self.code = code
        super().__init__(message)


@dataclass(frozen=True, slots=True)
class Credentials:
    socket: str
    token: str = field(repr=False)


_lock = threading.Lock()
_captured: Credentials | None = None
_answered: set[Credentials] = set()
SLOT = "_boopis_host_channel"


def _slot() -> types.ModuleType:
    found = sys.modules.get(SLOT)
    if found is None:
        made = types.ModuleType(SLOT, "boopis's host channel, shared by every copy of the plugin (memory only)")
        made.held = None  # type: ignore[attr-defined]
        made.lock = threading.Lock()  # type: ignore[attr-defined]
        found = sys.modules.setdefault(SLOT, made)
    return found


def capture_environment() -> Credentials | None:
    global _captured
    with _lock:
        if _captured is not None:
            return _captured
        slot = _slot()
        with slot.lock:  # pyright: ignore[reportAttributeAccessIssue]
            held: tuple[str, str] | None = slot.held  # pyright: ignore[reportAttributeAccessIssue]
            if held is None:
                token = os.environ.pop(TOKEN_ENV, None)
                path = os.environ.get(SOCKET_ENV)
                if sys.platform == "win32" or not token or not path:
                    return None
                held = (path, token)
                slot.held = held  # pyright: ignore[reportAttributeAccessIssue]
        _captured = Credentials(*held)
        return _captured


def read_credentials() -> Credentials:
    if sys.platform == "win32":
        raise ChannelError(
            "no_host", "hx.secrets.unavailable", "the host's secret channel needs a Unix socket, which this OS has not"
        )
    found = capture_environment()
    if found is None:
        raise ChannelError(
            "no_host",
            "hx.secrets.unavailable",
            "this gateway was not started by the boopis desktop app (no secret channel was handed to it)",
        )
    return found


class HostChannel:
    def __init__(self, home: object = None, timeout: float = TIMEOUT_S) -> None:
        del home
        self._timeout = timeout

    def _ask(self, op: str, service: str = "", account: str = "") -> dict[str, Any]:
        rv = read_credentials()
        line = json.dumps({"v": 1, "token": rv.token, "op": op, "service": service, "account": account}) + "\n"
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
                conn.settimeout(self._timeout)
                conn.connect(rv.socket)
                conn.sendall(line.encode("utf-8"))
                raw = read_line(conn)
        except TimeoutError:
            raise ChannelError("timeout", "hx.secrets.unavailable", "the host did not answer in time") from None
        except OSError as exc:
            raise ChannelError(
                "no_host", "hx.secrets.unavailable", f"the host's socket is not answering ({type(exc).__name__})"
            ) from None
        return _decode(raw)

    def get(self, ref: SecretRef | str) -> str:
        reply = self._ask("get", *_named(ref))
        value = reply.get("value")
        if not isinstance(value, str):
            raise ChannelError("protocol", "hx.secrets.failed", "the host answered without a value")
        return value

    def has(self, ref: SecretRef | str) -> bool:
        reply = self._ask("has", *_named(ref))
        return reply.get("found") is True

    def app_gone(self) -> bool:
        held = capture_environment()
        if held is None:
            return False
        try:
            self._ask("ping")
        except ChannelError as exc:
            return held in _answered and exc.kind in ("no_host", "unauthorized")
        _answered.add(held)
        return False


def _named(ref: SecretRef | str) -> tuple[str, str]:
    found = parse_ref(ref) if isinstance(ref, str) else ref
    return found.service, found.account


def read_line(conn: socket.socket) -> bytes:
    buf = b""
    while b"\n" not in buf and len(buf) < MAX_REPLY_BYTES:
        chunk = conn.recv(4096)
        if not chunk:
            break
        buf += chunk
    return buf.split(b"\n", 1)[0]


def _decode(raw: bytes) -> dict[str, Any]:
    try:
        reply: dict[str, Any] = json.loads(raw.decode("utf-8"))
    except ValueError:
        raise ChannelError("protocol", "hx.secrets.failed", "the host's answer is not JSON") from None
    if not isinstance(reply, dict) or reply.get("protocol") != PROTOCOL:  # pyright: ignore[reportUnnecessaryIsInstance]
        raise ChannelError("protocol", "hx.secrets.failed", "the host's answer is not hx-host-secrets-v1")
    if reply.get("ok") is True:
        return reply
    code = str(reply.get("code") or "hx.secrets.failed")
    kind = _KIND_OF_CODE.get(code, "unavailable")
    raise ChannelError(kind, code, f"the host refused: {code}")
