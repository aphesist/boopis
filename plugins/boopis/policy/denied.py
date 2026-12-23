from __future__ import annotations

import contextlib
import os
import re
import time
from collections.abc import Generator, Iterator, Mapping, Sequence
from typing import Any
from urllib.parse import unquote

from ..util.globs import compile_glob
from . import patterns, shellread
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
_BY_PATTERN = (
    "Blocked: a pattern in this call, or a name that the shell completes, can stand for a path that the agent is never "
    "allowed to read (boopis's own host channel, the engine's control socket or the journal key). Nothing was read. "
    "Write out the names of the project's files you need, without *, ?, [ ], { } or $."
)
_UNCHECKED = (
    "Blocked: {what}, so boopis cannot tell whether it reads a path that the agent is never allowed to read. Nothing "
    "ran. {instead}"
)
_LONG_SCRIPT = (
    "this command or code is too long to check",
    "Send a shorter one, or keep long data in a project file and name the file.",
)
_DEEP_VALUE = ("this call's arguments are nested too deeply to check", "Send them less deeply nested.")
_DEEP_SCRIPT = ("this command has too many commands inside each other to check", "Run them one after the other.")
_UNCLEAR = ("it is not clear where a part of this command ends", "Write it more simply.")
_MANY_CHOICES = ("this command names too many files at once to check", "Name fewer files.")
_MANY_FILES = ("the patterns in this call can match too many files to check", "Name a smaller folder.")
_UNLISTED = (
    "a folder that a pattern in this call goes through cannot be listed",
    "Write out the names of the files you need, without a pattern.",
)
_LONG_PATH = ("one of this call's paths is longer than a path can be", "Send the file's own path.")
_SLOW = ("this call takes too long to check", "Split it into smaller calls.")
_NUL_VALUE = ("one of this call's arguments has a NUL character in a path", "Send the path without it.")
_GLOB_CHARS = re.compile(r"[*?\[]")
_ESCAPE = re.compile(r"([*?\[])")
TOKENS = re.compile(r"[\s;|&<>()'\"`=,{}]+")
MAX_STRING = 1024
_MAX_SCRIPT = 100_000
_MAX_DEPTH = 64
_PATH_MAX = 4096
_PATTERN_MAX = 2 * _PATH_MAX
CHECK_SECONDS = 5.0
MAX_LISTED = 100_000
_GROUP = re.compile(r"\[(?:\[[:.=][^\]]{0,16}\]|.)(?:\[[:.=][^\]]{0,16}\]|[^\]])*\]", re.DOTALL)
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
        if not scan.call(call):
            return None
        return block(_BY_PATTERN if scan.by_pattern else _MESSAGE, _REASON, RULE)
    except (Unchecked, patterns.Unlisted) as exc:
        what, instead = exc.why if isinstance(exc, Unchecked) else _UNLISTED
        return block(_UNCHECKED.format(what=what, instead=instead), _REASON, RULE)


class PathScan:
    def __init__(self, globs: tuple[str, ...], session: SessionPolicy, defaults: Defaults) -> None:
        self._globs = globs
        self._root = session.cwd
        self._session = session
        self._defaults = defaults
        self._seen: set[tuple[str, str, bool, bool]] = set()
        self._places: tuple[str, ...] | None = None
        self._real_root = os.path.realpath(session.cwd) if session.cwd else ""
        self._listed = 0
        self._folders: dict[tuple[str, str], str] = {}
        self._named_folders: dict[tuple[str, str], str] = {}
        self.by_pattern = False
        self._tool = ""
        self._engine: tuple[str, ...] | None = None
        self._elsewhere: bool | None = None
        self._until = time.monotonic() + CHECK_SECONDS

    def _locations(self) -> tuple[str, ...]:
        if self._places is None:
            s = self._session
            self._places = tuple(p.lower() for p in denied_locations(s.hermes_home, s.hermes_root, os.environ))
        return self._places

    def call(self, call: ToolCall) -> bool:
        d = self._defaults
        self._tool = call.tool
        mod_read = call.principal.startswith("mod:") and call.capability == "fs.read" and call.subject
        if mod_read and self._named(call.subject):
            return True
        if call.tool in d.path_arguments:
            for raw in paths_of(call, d) or ():
                if self._named(raw) or self._pattern(
                    raw.translate(patterns.LIVE | patterns.BRACES), self._root, tool=True
                ):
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
            return self._script(text) or (key in d.denied_read_shell_keys and self._shell(text))
        if key in d.denied_read_text_keys:
            return False
        if key in d.denied_read_keys:
            return self._named(text)
        if not _pathlike(text):
            return False
        prose = len(text) > MAX_STRING or "\n" in text.strip()
        return self._path(text, folder=False, only_existing=prose)

    def _named(self, text: str) -> bool:
        if len(text) > _MAX_SCRIPT or (len(text) > _PATH_MAX and len(os.path.normpath(text)) > _PATH_MAX):
            raise Unchecked(_LONG_PATH)
        return self._path(text, folder=True)

    def _tick(self) -> None:
        self._listed += 1
        if self._listed > MAX_LISTED:
            raise Unchecked(_MANY_FILES)
        if self._listed % 256 == 0 and time.monotonic() > self._until:
            raise Unchecked(_SLOW)

    def _pattern(self, word: str, base: str, *, tool: bool = False) -> bool:
        try:
            found = any(self._stands_for_it(p, base, tool=tool) for p in dict.fromkeys(shellread.patterns(word)))
        except shellread.TooManyChoices as exc:
            raise Unchecked(_MANY_CHOICES) from exc
        self.by_pattern |= found
        return found

    def _stands_for_it(self, pattern: str, base: str, *, tool: bool) -> bool:
        split = self._split(pattern, base)
        if split is None:
            return False
        folder, wanted = split
        if self._covers(folder, wanted):
            return True
        likely = self._may_be_named(wanted[-1])
        if (tool and not likely) or not self._read_here(tool=tool):
            return False
        deep = likely and wanted[-1].has_a_fixed_sign
        whole = any(name.unknown for name in wanted)
        found = patterns.expand(folder, wanted, self._tick, deep=deep, inside=self._real_root if tool else "")
        return any(self._hit(path) or (self._holds_one(path) if whole else self._ancestor(path)) for path in found)

    def _split(self, pattern: str, base: str) -> tuple[str, list[patterns.Name]] | None:
        names = patterns.names(os.path.expanduser(pattern))
        first = next((i for i, name in enumerate(names) if name.wild), None)
        if first is None:
            return None
        head = "/".join(n.text for n in names[:first])
        if len(head) > _PATH_MAX and len(os.path.normpath(head)) > _PATH_MAX:
            return None
        folder = "/" if first and not head else resolve_path(head or ".", base).absolute
        return folder, [n for n in names[first:] if n.text not in ("", ".")]

    def _read_here(self, *, tool: bool) -> bool:
        if tool and self._tool not in _own_computer_tools():
            return bool(self._real_root)
        s = self._session
        if self._elsewhere is None:
            self._elsewhere = s.own_computer or (s.shell_elsewhere is not None and s.shell_elsewhere())
        return not self._elsewhere

    def _covers(self, folder: str, wanted: Sequence[patterns.Name]) -> bool:
        start = folder.lower().rstrip("/") + "/"
        whole = any(name.unknown for name in wanted)
        for place in self._locations():
            if place.startswith(start):
                parts = place[len(start) :].split("/")
                ends = patterns.reaches(wanted, parts)
                if not whole and ends:
                    return True
                if len(parts) in ends or (len(parts) - 1 in ends and self._in_the_engine(place)):
                    return True
        return False

    def _holds_one(self, real: str) -> bool:
        key = real.replace(os.sep, "/").lower().rstrip("/")
        return any(
            place == key or (place.rpartition("/")[0] == key and self._in_the_engine(place))
            for place in self._locations()
        )

    def _in_the_engine(self, place: str) -> bool:
        if self._engine is None:
            s = self._session
            named = [
                p
                for p in (s.hermes_home, os.path.dirname(os.path.abspath(s.hermes_root)) if s.hermes_root else "")
                if p
            ]
            forms = (form(os.path.expanduser(p)) for p in named for form in (os.path.abspath, os.path.realpath))
            self._engine = tuple(f.replace(os.sep, "/").lower().rstrip("/") + "/" for f in forms)
        return place.startswith(self._engine)

    def _may_be_named(self, name: patterns.Name) -> bool:
        ends = {glob.rstrip("/").rsplit("/", 1)[-1] for glob in self._globs} - {"**"}
        return any(_GLOB_CHARS.search(end) or name.matches(end) for end in ends)

    def _path(self, raw: str, *, folder: bool, base: str = "", only_existing: bool = False) -> bool:
        if time.monotonic() > self._until:
            raise Unchecked(_SLOW)
        text = raw.strip()
        if not text:
            return False
        look = (base, text, folder, only_existing)
        if look in self._seen:
            return False
        self._seen.add(look)
        if "\0" in text:
            raise Unchecked(_NUL_VALUE)
        if text.lower().startswith("file://"):
            text = unquote(text[7:].removeprefix("localhost"))
        return any(
            self._variant(v, folder=folder, base=base, loose=only_existing)
            for v in dict.fromkeys((text, os.path.expandvars(text) if len(text) <= _MAX_SCRIPT else text))
        )

    def _variant(self, text: str, *, folder: bool, base: str, loose: bool) -> bool:
        root = base or self._root
        text = os.path.expanduser(text)
        pattern = _GLOB_CHARS.search(text) and (not loose or self._may_match_a_place(text))
        if pattern and self._glob(text, root, folder=folder):
            self.by_pattern = True
            return True
        if loose or len(text) > _PATH_MAX:
            return any(self._hit(r) or (folder and self._ancestor(r)) for r in self._existing(text, root))
        real = resolve_path(text, root).absolute
        return self._hit(real) or (folder and self._ancestor(real))

    def _may_match_a_place(self, text: str) -> bool:
        if len(text) > _PATTERN_MAX:
            return False
        names = text.split("/")
        first = next(i for i, name in enumerate(names) if _GLOB_CHARS.search(name))
        fixed = "".join(_GROUP.sub("?", n).replace("*", "") for n in names[first:] if n != ".")
        return "\n" not in fixed and len(fixed) <= max(map(len, self._locations()), default=0)

    def _existing(self, text: str, root: str) -> Iterator[str]:
        plain = os.path.normpath(text)
        for form in dict.fromkeys(f for f in (text, plain) if len(f) <= _MAX_SCRIPT):
            with contextlib.suppress(OSError):
                yield os.path.realpath(os.path.join(root or os.getcwd(), form), strict=True)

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
        base = "/" if head == [""] else resolve_path("/".join(head) or ".", root).absolute
        base_key = base.lower().rstrip("/")
        places = [p for p in self._locations() if p == base_key or p.startswith(base_key + "/")]
        if not places:
            return False
        selected = compile_glob(_ESCAPE.sub(r"[\1]", base.rstrip("/")) + "/" + tail, True)
        if any(selected.match(place.lstrip("/")) for place in places):
            return True
        split = self._split(text.translate(patterns.LIVE), root)
        return split is not None and self._covers(*split)

    def _hit(self, real: str) -> bool:
        rel = _relative(real, self._real_root)
        path = ResolvedPath(real.replace(os.sep, "/"), rel)
        return any(path_spec_matches(glob, path, self._root, ignore_case=True) for glob in self._globs)

    def _ancestor(self, real: str) -> bool:
        key = real.replace(os.sep, "/").lower().rstrip("/")
        return any(place == key or place.startswith(key + "/") for place in self._locations())

    def _script(self, text: str) -> bool:
        cwd = resolve_path(".", self._root).absolute
        parsed = shellread.plain(text)
        for item in parsed or ():
            words = item.words
            if words and words[0] in ("cd", "pushd") and len(words) > 1:
                cwd = self._named_folder(words[1], cwd)
            for word in words:
                for piece in dict.fromkeys((word, word.partition("=")[2])):
                    if piece and self._path(piece, folder=True, base=cwd):
                        return True
        return any(t and _pathlike(t) and self._path(t, folder=False) for t in TOKENS.split(text))

    def _shell(self, text: str) -> bool:
        cwd = resolve_path(".", self._root).absolute
        seen: set[tuple[str, str]] = set()
        try:
            for word, base in self._words(shellread.read(text), cwd, 0):
                if (word, base) in seen:
                    continue
                seen.add((word, base))
                for choice in shellread.choices(word):
                    for piece in dict.fromkeys((choice, choice.partition("=")[2])):
                        if piece and self._path(piece, folder=True, base=base):
                            return True
                for piece in dict.fromkeys((word, word.partition("=")[2])):
                    if self._pattern(piece, base):
                        return True
        except (shellread.TooDeep, RecursionError) as exc:
            raise Unchecked(_DEEP_SCRIPT) from exc
        except shellread.Unclear as exc:
            raise Unchecked(_UNCLEAR) from exc
        except shellread.TooManyChoices as exc:
            raise Unchecked(_MANY_CHOICES) from exc
        return False

    def _named_folder(self, named: str, cwd: str) -> str:
        key = (named, cwd)
        if key not in self._named_folders:
            target = resolve_path(os.path.expanduser(named), cwd).absolute
            self._named_folders[key] = target if os.path.isdir(target) else cwd
        return self._named_folders[key]

    def _entered(self, named: str, cwd: str) -> str:
        text = os.path.expandvars(os.path.expanduser(named.translate(patterns.PLAIN)))
        target = resolve_path(text, cwd).absolute
        if os.path.isdir(target):
            return target
        for pattern in shellread.patterns(named) if self._read_here(tool=False) else ():
            split = self._split(pattern, cwd)
            found = sorted(patterns.expand(*split, self._tick, deep=False)) if split else ()
            for path in found:
                if os.path.isdir(path):
                    return path
        return cwd

    def _words(self, reading: shellread.Reading, cwd: str, depth: int) -> Generator[tuple[str, str], None, str]:
        start = cwd
        for command in reading.commands:
            for inner in command.inside:
                yield from self._words(inner, cwd, depth)
            for word in (*command.words, *command.targets):
                yield word, cwd
            for script in shellread.scripts(command.words):
                yield from self._words(shellread.read(script, depth + 1), cwd, depth + 1)
            words = shellread.bare(command.words)
            if words and words[0] in ("cd", "pushd"):
                named = next((w for w in words[1:] if not w.startswith("-")), "~")
                key = (named, cwd)
                if key not in self._folders:
                    self._folders[key] = self._entered(named, cwd)
                cwd = self._folders[key]
        if any(shellread.runs_a_shell(c.words) for c in reading.commands):
            for body in reading.heredocs:
                yield from self._words(shellread.read(body, depth + 1), start, depth + 1)
        return cwd


def _own_computer_tools() -> frozenset[str]:
    from ..rules.data import load

    return load().own_computer_tools


def _pathlike(text: str) -> bool:
    return "/" in text or text.startswith(("~", "$", "."))


def _relative(real: str, real_root: str) -> str | None:
    if not real_root:
        return None
    if os.sep == "/":
        inside = real_root.rstrip("/") + "/"
        return "." if real == real_root else real[len(inside) :] if real.startswith(inside) else None
    try:
        candidate = os.path.relpath(real, real_root)
    except ValueError:
        return None
    if candidate == ".." or candidate.startswith(".." + os.sep):
        return None
    return candidate.replace(os.sep, "/")
