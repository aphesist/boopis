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
_UNCHECKED = (
    "Blocked: {what}, so boopis cannot tell whether it reads a path that the agent is never allowed to read. Nothing "
    "ran. {instead}"
)
_LONG_SCRIPT = (
    "this command or code is too long to check",
    "Send a shorter one, or keep long data in a project file and name the file.",
)
_LONG_VALUE = ("one of this call's arguments is too long to check", "Send a shorter one, or send it in parts.")
_DEEP_VALUE = ("this call's arguments are nested too deeply to check", "Send them less deeply nested.")
_NUL_VALUE = ("one of this call's arguments has a NUL character in a path", "Send the path without it.")
_GLOB_CHARS = re.compile(r"[*?\[]")
_ESCAPE = re.compile(r"([*?\[])")
TOKENS = re.compile(r"[\s;|&<>()'\"`=,{}]+")
MAX_STRING = 1024
_MAX_SCRIPT = 100_000
_MAX_VALUE = 100_000
_MAX_DEPTH = 64
_NAME_MAX = 255
_GLOB_FREE = re.compile(r"\*\*/|\*|\[[^\]]*\]")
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


class Unchecked(Exception):
    def __init__(self, why: tuple[str, str]) -> None:
        super().__init__(why[0])
        self.why = why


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
    try:
        return block(_MESSAGE, _REASON, RULE) if scan.call(call) else None
    except Unchecked as exc:
        what, instead = exc.why
        return block(_UNCHECKED.format(what=what, instead=instead), _REASON, RULE)


class PathScan:
    def __init__(self, globs: tuple[str, ...], session: SessionPolicy, defaults: Defaults) -> None:
        self._globs = globs
        self._root = session.cwd
        self._session = session
        self._defaults = defaults
        self._seen: set[tuple[str, str, bool]] = set()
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
        if isinstance(value, str):
            return self._string(value, key)
        if depth >= _MAX_DEPTH and isinstance(value, (Mapping, Sequence)):
            raise Unchecked(_DEEP_VALUE)
        if isinstance(value, Mapping):
            return any(self._value(v, str(k), depth + 1) for k, v in value.items())
        if isinstance(value, Sequence):
            return any(self._value(v, key, depth + 1) for v in value)
        return False

    def _string(self, text: str, key: str) -> bool:
        d = self._defaults
        if key in d.denied_read_script_keys:
            if len(text) > _MAX_SCRIPT:
                raise Unchecked(_LONG_SCRIPT)
            return self._script(text)
        if key in d.denied_read_text_keys:
            return False
        if key in d.denied_read_keys:
            return self._path(text, folder=True)
        if not _pathlike(text):
            return False
        prose = len(text) > MAX_STRING or "\n" in text.strip()
        return self._path(text, folder=False, only_existing=prose)

    def _path(self, raw: str, *, folder: bool, base: str = "", only_existing: bool = False) -> bool:
        text = raw.strip()
        if not text:
            return False
        if (base, text, folder) in self._seen:
            return False
        self._seen.add((base, text, folder))
        if "\0" in text:
            raise Unchecked(_NUL_VALUE)
        if text.lower().startswith("file://"):
            text = unquote(text[7:].removeprefix("localhost"))
        return any(
            self._variant(v, folder=folder, base=base, only_existing=only_existing)
            for v in dict.fromkeys((text, os.path.expandvars(text)))
        )

    def _variant(self, text: str, *, folder: bool, base: str, only_existing: bool) -> bool:
        root = base or self._root
        text = os.path.expanduser(text)
        if _GLOB_CHARS.search(text) and self._glob(text, root, folder=folder):
            return True
        if _names_no_file(text):
            return False
        if len(text) > _MAX_VALUE:
            raise Unchecked(_LONG_VALUE)
        real = resolve_path(text, root).absolute
        if only_existing and not os.path.lexists(real):
            return False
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
        tail = "/".join(s for s in segments[len(head) :] if s not in ("", "."))
        fixed = _GLOB_FREE.sub("", tail)
        if "\n" in fixed or len(fixed) > max(map(len, self._locations()), default=0) or _names_no_file("/".join(head)):
            return False
        base = "/" if head == [""] else resolve_path("/".join(head) or ".", root).absolute
        selected = compile_glob(_ESCAPE.sub(r"[\1]", base.rstrip("/")) + "/" + tail, True)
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


def _names_no_file(text: str) -> bool:
    if len(text) <= _NAME_MAX:
        return False
    return any(len(name) > _NAME_MAX for name in os.path.normpath(text).split("/"))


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
