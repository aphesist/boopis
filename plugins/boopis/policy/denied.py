from __future__ import annotations

import contextlib
import os
import re
from collections.abc import Mapping, Sequence
from typing import Any
from urllib.parse import unquote

from ..util.globs import compile_glob
from . import shellcmd
from .data import Defaults
from .rules import ResolvedPath, path_spec_matches, paths_of, resolve_path
from .types import Decision, SessionPolicy, ToolCall, block

__all__ = ["MAX_STRING", "RULE", "TOKENS", "PathScan", "denied_locations", "denied_read"]

RULE = "denied_read_paths"
SOCKET_ENV = "BOOPIS_HOST_SECRETS_SOCKET"
_REASON = "denied_read"
_MESSAGE = (
    "Blocked: this call would read a path that the agent is never allowed to read (boopis's own host channel, the "
    "engine's control socket or the journal key). Nothing was read. Do not retry it another way; work on the project's "
    "files instead."
)
_GLOB_CHARS = re.compile(r"[*?\[]")
_ESCAPE = re.compile(r"([*?\[])")
TOKENS = re.compile(r"[\s;|&<>()'\"`=,{}]+")
MAX_STRING = 1024
_MAX_SCRIPT = 100_000
_MAX_DEPTH = 4
_JOURNAL_KEY = ("boopis", "journals", ".hx-journal-key")
_RENDEZVOUS = ("boopis", "host-channel.json")
_CLIENT_ENDPOINT = "client-endpoint"
_CONTROL_SOCKET = "gateway.sock"
_CONTROL_POINTER = "gateway.sock.path"
_ACTIVITY_POINTER = ("boopis", "activity.json")
_PLACE_KEYS = ("boopis", "places", "keys")
_HOST_SOCKETS = ("host-ops.sock", "team-ops.sock", "activity.sock")
_MAX_POINTER = 4096
_CLIENT_TOKEN = "client-token"  # noqa: S105 - a file name, not a secret: the local API's token, in the app's data folder, beside the engine's root (ADR-0045)


def denied_locations(home: str, root: str, env: Mapping[str, str]) -> tuple[str, ...]:
    found: list[str] = []
    homes = [h for h in (home, root) if h]
    profiles = os.path.join(root, "profiles") if root else ""
    if profiles:
        found.append(profiles)
        with contextlib.suppress(OSError):
            homes.extend(os.path.join(profiles, name) for name in sorted(os.listdir(profiles)))
    for base in homes:
        found.append(os.path.join(base, *_JOURNAL_KEY))
        found.append(os.path.join(base, *_RENDEZVOUS))
        found.append(os.path.join(base, _CONTROL_SOCKET))
        found.append(os.path.join(base, _CONTROL_POINTER))
        found.extend(_pointer_target(os.path.join(base, _CONTROL_POINTER)))
    if root:
        app_data = os.path.dirname(os.path.abspath(root))
        found.append(os.path.join(app_data, _CLIENT_TOKEN))
        found.append(os.path.join(app_data, _CLIENT_ENDPOINT))
        found.append(os.path.join(root, *_ACTIVITY_POINTER))
        found.append(os.path.join(root, *_PLACE_KEYS))
    socket = env.get(SOCKET_ENV, "").strip()
    if socket:
        found.append(socket)
        found.extend(os.path.join(os.path.dirname(socket), name) for name in _HOST_SOCKETS)
    out: dict[str, None] = {}
    for loc in found:
        for form in (os.path.abspath(os.path.expanduser(loc)), os.path.realpath(os.path.expanduser(loc))):
            out[form.replace(os.sep, "/")] = None
    return tuple(out)


def _pointer_target(pointer: str) -> list[str]:
    try:
        with open(pointer, encoding="utf-8") as f:
            text = f.read(_MAX_POINTER).strip()
    except (OSError, UnicodeDecodeError):
        return []
    return [text] if text.startswith("/") and "\0" not in text and "\n" not in text else []


def denied_read(call: ToolCall, defaults: Defaults, session: SessionPolicy) -> Decision | None:
    scan = PathScan((*defaults.denied_read_defaults, *session.denied_read), session, defaults)
    return block(_MESSAGE, _REASON, RULE) if scan.call(call) else None


class PathScan:
    def __init__(self, globs: tuple[str, ...], session: SessionPolicy, defaults: Defaults) -> None:
        self._globs = globs
        self._root = session.cwd
        self._session = session
        self._defaults = defaults
        self._seen: set[tuple[str, str]] = set()
        self._places: tuple[str, ...] | None = None

    def _locations(self) -> tuple[str, ...]:
        if self._places is None:
            s = self._session
            self._places = tuple(p.lower() for p in denied_locations(s.hermes_home, s.hermes_root, os.environ))
        return self._places

    def call(self, call: ToolCall) -> bool:
        d = self._defaults
        mod_read = call.principal.startswith("mod:") and call.capability == "fs.read" and call.subject
        if mod_read and self._path(call.subject, folder=True):
            return True
        if call.tool in d.path_arguments:
            for raw in paths_of(call, d) or ():
                if self._path(raw, folder=True):
                    return True
        return self._value(call.args, "", 0)

    def _value(self, value: Any, key: str, depth: int) -> bool:
        if depth > _MAX_DEPTH:
            return False
        if isinstance(value, str):
            return self._string(value, key)
        if isinstance(value, Mapping):
            return any(self._value(v, str(k), depth + 1) for k, v in value.items())
        if isinstance(value, Sequence):
            return any(self._value(v, key, depth + 1) for v in value)
        return False

    def _string(self, text: str, key: str) -> bool:
        d = self._defaults
        if key in d.denied_read_script_keys:
            return len(text) <= _MAX_SCRIPT and self._script(text)
        if key in d.denied_read_text_keys:
            return False
        if key in d.denied_read_keys:
            return "\0" not in text and self._path(text, folder=True)
        if len(text) > MAX_STRING or "\n" in text or "\0" in text or not _pathlike(text):
            return False
        return self._path(text, folder=False)

    def _path(self, raw: str, *, folder: bool, base: str = "") -> bool:
        text = raw.strip()
        if not text:
            return False
        if (base, text) in self._seen:
            return False
        self._seen.add((base, text))
        if text.lower().startswith("file://"):
            text = unquote(text[7:].removeprefix("localhost"))
        return any(self._variant(v, folder=folder, base=base) for v in dict.fromkeys((text, os.path.expandvars(text))))

    def _variant(self, text: str, *, folder: bool, base: str) -> bool:
        root = base or self._root
        text = os.path.expanduser(text)
        if _GLOB_CHARS.search(text):
            return self._glob(text, root, folder=folder)
        real = resolve_path(text, root).absolute
        return self._hit(real) or (folder and self._ancestor(real))

    def _glob(self, text: str, root: str, *, folder: bool) -> bool:
        if not folder and not text.startswith("/"):
            return False
        segments = text.split("/")
        head: list[str] = []
        for segment in segments:
            if _GLOB_CHARS.search(segment):
                break
            head.append(segment)
        base = "/" if head == [""] else resolve_path("/".join(head) or ".", root).absolute
        selected = compile_glob(_ESCAPE.sub(r"[\1]", base.rstrip("/")) + "/" + "/".join(segments[len(head) :]), True)
        base_key = base.lower().rstrip("/")
        for place in self._locations():
            if (place == base_key or place.startswith(base_key + "/")) and selected.match(place.lstrip("/")):
                return True
        return False

    def _hit(self, real: str) -> bool:
        rel = _relative(real, self._root)
        path = ResolvedPath(real.replace(os.sep, "/"), rel)
        return any(path_spec_matches(glob, path, self._root, ignore_case=True) for glob in self._globs)

    def _ancestor(self, real: str) -> bool:
        key = real.replace(os.sep, "/").lower().rstrip("/")
        return any(place == key or place.startswith(key + "/") for place in self._locations())

    def _script(self, text: str) -> bool:
        cwd = resolve_path(".", self._root).absolute
        parsed = shellcmd.split(text)
        for item in parsed or ():
            words = item.words
            if words and words[0] in ("cd", "pushd") and len(words) > 1:
                target = resolve_path(os.path.expanduser(words[1]), cwd).absolute
                if os.path.isdir(target):
                    cwd = target
            for word in words:
                for piece in dict.fromkeys((word, word.partition("=")[2])):
                    if piece and self._path(piece, folder=True, base=cwd):
                        return True
        return any(t and _pathlike(t) and self._path(t, folder=False) for t in TOKENS.split(text))


def _pathlike(text: str) -> bool:
    return "/" in text or text.startswith(("~", "$", "."))


def _relative(real: str, root: str) -> str | None:
    real_root = os.path.realpath(root) if root else ""
    if not real_root:
        return None
    try:
        candidate = os.path.relpath(real, real_root)
    except ValueError:
        return None
    if candidate == ".." or candidate.startswith(".." + os.sep):
        return None
    return candidate.replace(os.sep, "/")
