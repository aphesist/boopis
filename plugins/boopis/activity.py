from __future__ import annotations

import json
import os
import socket
import stat
import sys
import threading
import time
from collections.abc import Mapping
from pathlib import Path
from typing import Any, cast

VERSION = 1
POINTER = ("boopis", "activity.json")
RESOLVE_EVERY_S = 5.0
MAX_DATAGRAM = 2048
MAX_POINTER_BYTES = 4096
SUN_PATH_MAX = 103 if sys.platform == "darwin" else 107
OBSERVED = frozenset({"pre_tool_call", "post_tool_call", "on_session_end"})
_ARGS_FILE = Path(__file__).resolve().parent / "data" / "tool-args.json"

_lock = threading.Lock()
_target: str | None = None
_resolved_at = 0.0
_sock: socket.socket | None = None
_profiles: dict[str, str | None] = {}
_keys: dict[str, Any] | None = None


def observe(hook: str, kwargs: Mapping[str, Any], result: Any = None) -> None:
    try:
        event = _event(hook, kwargs, result)
        if event is not None:
            _send(_encode(event))
    except Exception:  # noqa: BLE001 - the host not hearing an event is never the turn's problem
        return


def rule_refused(session_id: str, rule_ids: list[str], what: str, parked_id: str) -> None:
    try:
        profile = _profile()
        if profile is None or not session_id:
            return
        event: dict[str, Any] = {
            "v": VERSION,
            "kind": "rule.refused",
            "profile": profile,
            "session_id": session_id[:128],
            "tool": what[:128] or "a step",
            "rules": [r[:64] for r in rule_ids[:8]],
            "parked": parked_id[:64],
        }
        job = _cron_job()
        if job:
            event["cron"] = job[:128]
        _send(_encode(event))
    except Exception:  # noqa: BLE001 - the host not hearing it is never the run's problem; the parked file stays
        return


def _event(hook: str, kw: Mapping[str, Any], result: Any) -> dict[str, Any] | None:
    session_id = str(kw.get("session_id") or "")
    if hook not in OBSERVED or not session_id:
        return None
    event: dict[str, Any] = {"v": VERSION, "session_id": session_id[:128]}
    if hook == "pre_tool_call":
        if isinstance(result, Mapping) and cast("Mapping[str, Any]", result).get("action") == "block":
            return None
        event |= {"kind": "tool.start", "tool": str(kw.get("tool_name") or "")[:128]}
        event["call"] = str(kw.get("tool_call_id") or "")[:128]
        args = kw.get("args")
        if isinstance(args, Mapping):
            event["args"] = touched(cast("Mapping[str, Any]", args))
    elif hook == "post_tool_call":
        status = str(kw.get("status") or "")
        if status == "blocked":
            return None
        event |= {"kind": "tool.end", "tool": str(kw.get("tool_name") or "")[:128], "failed": status != "ok"}
        event["call"] = str(kw.get("tool_call_id") or "")[:128]
    else:
        event |= {"kind": "turn.end", "failed": bool(kw.get("failed")), "interrupted": bool(kw.get("interrupted"))}
    profile = _profile()
    if profile is None:
        return None
    event["profile"] = profile
    job = _cron_job()
    if job:
        event["cron"] = job[:128]
    return event


def _encode(event: dict[str, Any]) -> bytes:
    data = json.dumps(event, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    if len(data) > MAX_DATAGRAM and "args" in event:
        data = json.dumps({k: v for k, v in event.items() if k != "args"}, separators=(",", ":")).encode("utf-8")
    return data


def _arg_keys() -> dict[str, Any]:
    global _keys
    if _keys is None:
        _keys = cast("dict[str, Any]", json.loads(_ARGS_FILE.read_text(encoding="utf-8")))
    return _keys


def touched(args: Mapping[str, Any]) -> dict[str, Any]:
    keys = _arg_keys()
    most, items = int(keys["max_chars"]), int(keys["max_items"])
    out: dict[str, Any] = {}

    def end(v: str) -> str:
        return v[-most:]

    def start(v: str) -> str:
        return v.splitlines()[0][:most] if v.strip() else ""

    for kind, cut in (("path", end), ("paths", end), ("command", start), ("url", start)):
        for key in cast("list[str]", keys[kind]):
            value = args.get(key)
            if isinstance(value, str) and value.strip():
                out[key] = cut(value)
            elif isinstance(value, list) and kind in ("paths", "command"):
                strings = [cut(x) for x in cast("list[Any]", value)[:items] if isinstance(x, str)]
                if strings:
                    out[key] = strings
                    out[f"{key}_total"] = len(cast("list[Any]", value))
    return out


def _profile() -> str | None:
    from .hermes_api import hermes_home

    home = hermes_home()
    if home in _profiles:
        return _profiles[home]
    from .bots.homes import default_root

    root, here = default_root().resolve(), Path(home).resolve()
    name = "default" if here == root else here.name if here.parent == root / "profiles" else None
    if len(_profiles) < 256:
        _profiles[home] = name
    return name


def _cron_job() -> str:
    from .hermes_api import bound

    current = getattr(bound(), "current_cron_execution", None)
    run = current() if callable(current) else None
    return str(getattr(run, "job_id", "") or "")


def _pointer_path() -> Path:
    from .bots.homes import default_root

    return default_root().joinpath(*POINTER)


def _read_pointer(path: Path) -> str | None:
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0)
    try:
        fd = os.open(path, flags)
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if (
            not stat.S_ISREG(st.st_mode)
            or st.st_uid != os.getuid()
            or st.st_mode & 0o022
            or st.st_size > MAX_POINTER_BYTES
        ):
            return None
        raw = os.read(fd, MAX_POINTER_BYTES)
    finally:
        os.close(fd)
    try:
        doc = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(doc, dict):
        return None
    doc = cast("dict[str, Any]", doc)
    found = doc.get("socket")
    if doc.get("v") != VERSION or not isinstance(found, str) or not os.path.isabs(found):
        return None
    return found if len(os.fsencode(found)) <= SUN_PATH_MAX else None


def _resolve(failed: bool) -> str | None:
    global _target, _resolved_at
    now = time.monotonic()
    with _lock:
        stale = _resolved_at == 0.0 or ((failed or _target is None) and now - _resolved_at >= RESOLVE_EVERY_S)
        if stale:
            _target, _resolved_at = _read_pointer(_pointer_path()), now
        return _target


def _socket() -> socket.socket:
    global _sock
    with _lock:
        if _sock is None:
            made = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
            made.setblocking(False)
            _sock = made
        return _sock


def _send(data: bytes) -> None:
    target = _resolve(False)
    if target is None or sys.platform == "win32":
        return
    try:
        _socket().sendto(data, target)
    except (FileNotFoundError, ConnectionError, NotADirectoryError):
        _resolve(True)
    except OSError:
        return


def reset() -> None:
    global _target, _resolved_at, _sock
    with _lock:
        _target, _resolved_at = None, 0.0
        if _sock is not None:
            _sock.close()
            _sock = None
        _profiles.clear()
