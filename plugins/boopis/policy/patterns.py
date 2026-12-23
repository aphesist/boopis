from __future__ import annotations

import errno
import os
import re
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass
from functools import lru_cache

OPEN, COMMA, CLOSE, STAR, ONE, LEFT, RIGHT, HOLE, DOLLAR = map(chr, range(0xE000, 0xE009))
BRACES = str.maketrans({"{": OPEN, ",": COMMA, "}": CLOSE})
LIVE = str.maketrans({"*": STAR, "?": ONE, "[": LEFT, "]": RIGHT})
PLAIN = str.maketrans(
    {OPEN: "{", COMMA: ",", CLOSE: "}", STAR: "*", ONE: "?", LEFT: "[", RIGHT: "]", HOLE: "_", DOLLAR: "$"}
)
MAX_NESTED = 8
LINK_COSTS = 4
_WILD = re.compile(f"[{STAR}{ONE}{LEFT}{HOLE}]")
_ANY_MARK = re.compile(f"[{STAR}{ONE}{LEFT}{HOLE}{DOLLAR}]|{OPEN}[^{OPEN}{COMMA}{CLOSE}/]*\\.\\.")
_NAMED = re.compile(f"{DOLLAR}(?:(\\w+)|[{OPEN}{{](\\w+)[{CLOSE}}}]|[@#$!{STAR}{ONE}-])")
_BRACED = re.compile(f"{DOLLAR}[{OPEN}{{][^{DOLLAR}{CLOSE}}}]*[{CLOSE}}}]")
_UNCLOSED = re.compile(f"{DOLLAR}[{OPEN}{{].*", re.DOTALL)
_RANGE = re.compile(f"{OPEN}[^{OPEN}{COMMA}{CLOSE}/]*\\.\\.[^{OPEN}{COMMA}{CLOSE}/]*{CLOSE}")
_CHOICE = re.compile(f"[{OPEN}{COMMA}{CLOSE}]")


_NOT_A_FOLDER = (errno.ENOENT, errno.ENOTDIR, errno.ELOOP, errno.ENAMETOOLONG, errno.ESRCH)


class Unlisted(Exception):
    pass


class _Any:
    pass


_RUN, _SIGN = _Any(), _Any()
Atom = str | frozenset[str] | _Any


@dataclass(frozen=True, slots=True)
class Name:
    text: str
    atoms: tuple[Atom, ...] = ()

    @property
    def wild(self) -> bool:
        return bool(self.atoms)

    @property
    def unknown(self) -> bool:
        return self.wild and not self.text.strip(HOLE)

    @property
    def folders(self) -> bool:
        return self.atoms == (_RUN,) and self.text == STAR + STAR

    @property
    def has_a_fixed_sign(self) -> bool:
        return not self.wild or any(not isinstance(a, _Any) for a in self.atoms)

    def matches(self, name: str) -> bool:
        name = name.lower()
        if not self.wild:
            return self.text.lower() == name
        if self.atoms == (_RUN,):
            return True
        every = (1 << (len(name) + 1)) - 1
        at = 1
        for atom in self.atoms:
            if atom is _RUN:
                at = every & ~((at & -at) - 1)
            elif atom is _SIGN:
                at = at << 1 & every
            else:
                at = (at & _places(name, atom)) << 1  # pyright: ignore[reportArgumentType]
            if not at:
                return False
        return bool(at >> len(name) & 1)


@lru_cache(maxsize=4096)
def _places(name: str, signs: str | frozenset[str]) -> int:
    return sum(1 << i for i, c in enumerate(name) if c in signs)


def is_live(word: str) -> bool:
    return _ANY_MARK.search(word) is not None


def fill(word: str) -> tuple[str, ...]:
    if DOLLAR not in word:
        return (_RANGE.sub(HOLE, word),)
    return tuple(dict.fromkeys(_RANGE.sub(HOLE, _unknown(_NAMED.sub(put, word))) for put in (HOLE, _value)))


def _unknown(text: str) -> str:
    for _ in range(MAX_NESTED):
        text, more = _BRACED.subn(HOLE, text)
        if not more:
            break
    return _UNCLOSED.sub(HOLE, text)


def _value(found: re.Match[str]) -> str:
    value = os.environ.get(found.group(1) or found.group(2) or "")
    return HOLE if value is None else value.translate(LIVE)


def names(pattern: str) -> list[Name]:
    parts = _CHOICE.sub(lambda m: m.group().translate(PLAIN), pattern).split("/")
    return [_name(part, start=i == 0) for i, part in enumerate(parts)]


def _name(part: str, *, start: bool) -> Name:
    if not _WILD.search(part) or (start and not part.strip(HOLE)):
        return Name(part.translate(PLAIN))
    atoms: list[Atom] = []
    i, closes, classes = 0, True, {":": True, ".": True, "=": True}
    while i < len(part):
        c = part[i]
        i += 1
        if c in (STAR, HOLE):
            if not atoms or atoms[-1] is not _RUN:
                atoms.append(_RUN)
        elif c == ONE:
            atoms.append(_SIGN)
        elif c == LEFT and closes:
            end = _end_of_group(part, i, classes)
            closes = end >= 0
            atoms.append(_group(part[i:end]) if closes else "[")
            i = end + 1 if closes else i
        else:
            atoms.append(c.translate(PLAIN).lower())
    return Name(part, tuple(atoms)) if any(not isinstance(a, str) for a in atoms) else Name(part.translate(PLAIN))


def _end_of_group(part: str, start: int, classes: dict[str, bool]) -> int:
    i = start + (part[start : start + 1] in ("!", "^"))
    first = i
    while i < len(part):
        kind = part[i + 1 : i + 2]
        if part[i] == LEFT and classes.get(kind):
            end = part.find(kind + RIGHT, i + 2)
            classes[kind] = end >= 0
            i = end + 2 if end >= 0 else i + 1
        elif part[i] == RIGHT and i > first:
            return i
        else:
            i += 1
    return -1


def _group(inner: str) -> Atom:
    if inner[:1] in ("!", "^") or LEFT in inner or HOLE in inner or "\\" in inner:
        return _SIGN
    signs = set(inner.translate(PLAIN).lower())
    for i in range(1, len(inner) - 1):
        if inner[i] == "-":
            low, high = inner[i - 1].lower(), inner[i + 1].lower()
            alike = (low.isdigit() and high.isdigit()) or (low.isalpha() and high.isalpha())
            if not alike or not (low + high).isascii() or low > high:
                return _SIGN
            signs.update(map(chr, range(ord(low), ord(high) + 1)))
    return frozenset(signs)


def covers(wanted: Sequence[Name], place: Sequence[str]) -> bool:
    at = {0}
    for name in wanted:
        if name.folders:
            at = set(range(min(at), len(place) + 1))
        elif name.text == "..":
            at = {i - 1 for i in at if i}
        else:
            at = {i + 1 for i in at if i < len(place) and name.matches(place[i])}
        if not at:
            return False
    return True


def expand(
    base: str, wanted: Sequence[Name], tick: Callable[[], None], *, deep: bool, inside: str = ""
) -> Iterator[str]:
    here: dict[str, None] = {base: None}
    for k, name in enumerate(wanted):
        last = k == len(wanted) - 1
        found: dict[str, None] = {}
        for folder in here:
            tick()
            if inside and folder != inside and not folder.startswith(inside.rstrip("/") + "/"):
                continue
            if not name.wild:
                found[os.path.realpath(os.path.join(folder, name.text))] = None
                continue
            if name.folders:
                found[folder] = None
            queue = [folder]
            while queue:
                for path, is_folder, link in _listed(queue.pop(), name, tick):
                    if is_folder or last:
                        found[path] = None
                    if name.folders and deep and not last and is_folder and not link:
                        queue.append(path)
        here = found
    for path in here:
        tick()
        yield path


def _listed(folder: str, name: Name, tick: Callable[[], None]) -> Iterator[tuple[str, bool, bool]]:
    try:
        with os.scandir(folder) as entries:
            for entry in entries:
                tick()
                if name.matches(entry.name):
                    link = entry.is_symlink()
                    for _ in range(LINK_COSTS if link else 0):
                        tick()
                    yield os.path.realpath(entry.path) if link else entry.path, _is_folder(entry), link
    except OSError as exc:
        if exc.errno not in _NOT_A_FOLDER:
            raise Unlisted from exc


def _is_folder(entry: os.DirEntry[str]) -> bool:
    try:
        return entry.is_dir()
    except OSError:
        return True
