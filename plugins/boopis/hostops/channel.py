from __future__ import annotations

import json
import os
import socket
import sys
import threading
import time
import types
from dataclasses import dataclass, field
from typing import Any

from ..errors import BoopisError
from ..hostsecrets.channel import read_line

PROTOCOL = "hx-host-ops-v1"
CAPABILITY = "host-ops-v1"
SOCKET_ENV = "BOOPIS_HOST_OPS_SOCKET"
TOKEN_ENV = "BOOPIS_HOST_OPS_TOKEN"  # noqa: S105 - the name of the variable, not a secret
TIMEOUT_S = 10.0
PROBE_TIMEOUT_S = 2.0
RETRY_AFTER_S = 3.0
SLOT = "_boopis_host_ops_channel"


class HostOpsError(BoopisError):
    def __init__(self, code: str, message: str) -> None:
        self.code = code
        super().__init__(message)


@dataclass(frozen=True, slots=True)
class Credentials:
    socket: str
    token: str = field(repr=False)


def _slot() -> types.ModuleType:
    found = sys.modules.get(SLOT)
    if found is None:
        made = types.ModuleType(SLOT, "boopis's host-ops channel, shared by every copy of the plugin (memory only)")
        made.held = None  # type: ignore[attr-defined]
        made.answered = False  # type: ignore[attr-defined]
        made.failed_at = None  # type: ignore[attr-defined]
        made.lock = threading.Lock()  # type: ignore[attr-defined]
        found = sys.modules.setdefault(SLOT, made)
    return found


def capture_environment() -> Credentials | None:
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
    return Credentials(*held)


class HostOps:
    def __init__(self, timeout: float = TIMEOUT_S) -> None:
        self._timeout = timeout

    def ask(self, op: str, params: dict[str, Any], *, key: str | None = None, dry_run: bool = False) -> dict[str, Any]:
        creds = capture_environment()
        if creds is None:
            raise HostOpsError("hx.host.unavailable", "this gateway was not started by the boopis desktop app")
        req: dict[str, Any] = {"v": 1, "token": creds.token, "op": op, "dry_run": dry_run, "params": params}
        if key is not None:
            req["id"] = key
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as conn:
                conn.settimeout(self._timeout)
                conn.connect(creds.socket)
                conn.sendall((json.dumps(req) + "\n").encode("utf-8"))
                raw = read_line(conn)
        except TimeoutError:
            raise HostOpsError("hx.host.unavailable", "the host did not answer in time") from None
        except OSError as exc:
            why = f"the host's socket is not answering ({type(exc).__name__})"
            raise HostOpsError("hx.host.unavailable", why) from None
        return _decode(raw)


def _decode(raw: bytes) -> dict[str, Any]:
    try:
        reply = json.loads(raw.decode("utf-8"))
    except ValueError:
        raise HostOpsError("hx.host.unavailable", "the host's answer is not JSON") from None
    if not isinstance(reply, dict) or reply.get("protocol") != PROTOCOL:  # pyright: ignore[reportUnknownMemberType]
        raise HostOpsError("hx.host.unavailable", "the host's answer is not hx-host-ops-v1")
    if reply.get("ok") is True:  # pyright: ignore[reportUnknownMemberType]
        result = reply.get("result")  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        return result if isinstance(result, dict) else {}  # pyright: ignore[reportUnknownVariableType]
    code = str(reply.get("code") or "hx.host.unavailable")  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
    message = str(reply.get("message") or code)  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
    raise HostOpsError(code, message)


def probe(timeout: float = PROBE_TIMEOUT_S) -> bool:
    slot = _slot()
    try:
        HostOps(timeout=timeout).ask("jobs.get", {})
    except HostOpsError:
        with slot.lock:  # pyright: ignore[reportAttributeAccessIssue]
            slot.failed_at = time.monotonic()  # pyright: ignore[reportAttributeAccessIssue]
        return False
    with slot.lock:  # pyright: ignore[reportAttributeAccessIssue]
        slot.answered = True  # pyright: ignore[reportAttributeAccessIssue]
        slot.failed_at = None  # pyright: ignore[reportAttributeAccessIssue]
    return True


def available() -> bool:
    return bool(getattr(_slot(), "answered", False))


def has_host() -> bool:
    return capture_environment() is not None


def ready(timeout: float = PROBE_TIMEOUT_S) -> bool:
    if available():
        return True
    if not has_host():
        return False
    slot = _slot()
    with slot.lock:  # pyright: ignore[reportAttributeAccessIssue]
        failed: float | None = slot.failed_at  # pyright: ignore[reportAttributeAccessIssue]
    if failed is not None and time.monotonic() - failed < RETRY_AFTER_S:
        return False
    return probe(timeout)


def require_owner_grant(params: Any, purpose: str) -> None:
    from ..errors import OwnerGrantRequiredError

    if capture_environment() is None:
        return
    grants = params.get("owner_grants") if isinstance(params, dict) else None
    grant = grants.get(purpose) if isinstance(grants, dict) else None  # pyright: ignore[reportUnknownMemberType]
    if not isinstance(grant, str) or not grant:
        raise OwnerGrantRequiredError("only the owner changes that, in boopis")
    try:
        HostOps().ask("grant.redeem", {"grant": grant, "purpose": purpose}, key=f"{purpose}/{grant[:16]}")
    except HostOpsError:
        raise OwnerGrantRequiredError("only the owner changes that, in boopis") from None
