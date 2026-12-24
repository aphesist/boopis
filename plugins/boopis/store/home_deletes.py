from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from functools import cache
from pathlib import Path

_FILE = Path(__file__).resolve().parent.parent / "data" / "home-places.json"
_MAX_COMMAND = 1024
_MAX_WORK = 1000
_BLANK = " \t\r"
_ENDS = _BLANK + "\n;&|)<>"
_GLOB = "*?[]!^"
_QUOTES = ('"', "'", "`")
_JOIN = re.compile(r"\\\r?\n")
_RM = re.compile(r"rm(?=[ \t]|\\\r?\n)", re.IGNORECASE)
_PLAIN = re.compile(r"[A-Za-z0-9._\-+@%/]")
_HOME = re.compile(r"\$\{HOME\}|\$HOME(?![A-Za-z0-9_])")
_NAMES_HOME = re.compile(r"~|\$\{?HOME")
_LINE = re.compile(r"(?:[^\n]*\\\r?\n)*[^\n]*")
_CAPITALS = {c: c + 32 for c in range(ord("A"), ord("Z") + 1)}
_HOMEISH = re.compile(r"\$\{HOME(?![A-Za-z0-9_])")
_OWN_NAME = re.compile(r"[a-z0-9][a-z0-9._-]{3,}")
_FLAGS = re.compile(r"-[dfiIrRv]+|--(?:recursive|force|verbose)?")
DELETES = "has a command that deletes "


@dataclass(frozen=True)
class _Places:
    programs: tuple[str, ...]
    generic: frozenset[str]
    whole: tuple[str, ...]
    keys: tuple[str, ...]


@cache
def _places() -> _Places:
    raw = json.loads(_FILE.read_text(encoding="utf-8"))
    return _Places(tuple(raw["programs"]), frozenset(raw["generic"]), tuple(raw["whole"]), tuple(raw["keys"]))


def _own_name(item: str) -> str:
    name = re.split(r"[:/]", item)[-1].translate(_CAPITALS)
    return name if _OWN_NAME.fullmatch(name) and name not in _places().generic else ""


def _own(low: str, name: str) -> bool:
    p = _places()
    return (
        bool(name)
        and low.rsplit("/", 1)[-1] == name
        and any(low.startswith(root + "/") for root in p.programs)
        and low not in p.whole
        and not any(low == k or low.startswith(k + "/") for k in p.keys)
    )


@dataclass
class Deletes:
    home: bool = False
    unread: bool = False
    refused: list[str] = field(default_factory=list[str])
    own: list[str] = field(default_factory=list[str])

    @property
    def said(self) -> list[tuple[bool, str]]:
        out: list[tuple[bool, str]] = []
        if self.home:
            out.append((True, DELETES + "the home folder"))
        out += [(True, DELETES + place) for place in self.refused]
        if self.unread:
            out.append((True, DELETES + "something in the home folder, and boopis cannot tell what"))
        return out + [(False, DELETES + place) for place in self.own]

    def also(self, other: Deletes) -> None:
        self.home |= other.home
        self.unread |= other.unread
        self.refused = list(dict.fromkeys(self.refused + other.refused))
        self.own = list(dict.fromkeys(self.own + other.own))


class _Reader:
    def __init__(self, text: str, at: int, end: int) -> None:
        self.text, self.at, self.end = text, at, end

    def peek(self) -> str:
        return self.text[self.at] if self.at < self.end else ""

    def skip(self, chars: str) -> None:
        while (c := self.peek()) and c in chars:
            self.at += 1


class _Word:
    def __init__(self, r: _Reader) -> None:
        self.text, self.home, self.unread, self.glob, self.closed = "", False, False, False, False
        start = r.at
        while (c := r.peek()) and c not in _ENDS:
            if c in "'\"":
                self._quoted(r, c)
            elif c == "$":
                self._variable(r)
            elif c == "~" and r.at == start:
                self.home = True
                r.at += 1
                if self._closes(r):
                    self.closed = True
                    break
                after = r.peek()
                self.unread = bool(after) and after != "/" and after not in _ENDS
            else:
                self.glob |= c in _GLOB
                self.unread |= not _PLAIN.match(c)
                self.text += c
                r.at += 1

    @staticmethod
    def _closes(r: _Reader) -> bool:
        after = r.text[r.at + 1 : r.at + 2]
        return r.peek() in _QUOTES and not (after and (_PLAIN.match(after) or after in "\"'`$\\"))

    def _variable(self, r: _Reader) -> None:
        home = _HOME.match(r.text, r.at, r.end)
        if home:
            r.at = home.end()
            self.unread |= self.home or bool(self.text)
            self.home = True
            return
        self.home |= bool(_HOMEISH.match(r.text, r.at, r.end))
        self.unread = True
        r.at += 1

    def _quoted(self, r: _Reader, quote: str) -> None:
        r.at += 1
        while (c := r.peek()) and c != "\n":
            if c == quote:
                r.at += 1
                return
            if c == "$" and quote == '"':
                self._variable(r)
                continue
            self.unread |= not (_PLAIN.match(c) or c == " ")
            if c not in "`\\":
                self.text += c
            r.at += 1
        self.unread = True

    def path(self) -> tuple[str, bool] | None:
        if self.text and not self.text.startswith("/"):
            return None
        parts: list[str] = []
        climbed = False
        for part in self.text.split("/"):
            if part == "..":
                climbed = True
                del parts[-1:]
            elif part not in ("", "."):
                parts.append(part)
        if not parts and not self.unread:
            return "", False
        if self.glob and parts and "*" in parts[0] and not parts[0].strip(_GLOB + "."):
            return "", False
        if self.unread or climbed or not parts:
            return None
        path = "/".join(parts)
        return path, self.text == "/" + path


def _redirect(r: _Reader) -> bool:
    r.skip("&>")
    r.skip(" \t")
    w = _Word(r)
    return not w.home and not w.unread and w.text in ("/dev/null", "1", "2")


def _starts_a_command(text: str, at: int) -> bool:
    before = text[max(0, at - 3) : at]
    return not before or (before.endswith("\n") and not before.endswith(("\\\n", "\\\r\n")))


def _command(text: str, rm: re.Match[str], cut: bool, name: str) -> Deletes:
    start = rm.end()
    end = min(len(text), start + _MAX_COMMAND)
    short = cut or end < len(text)
    r = _Reader(text, start, end)
    alone = rm.group() == "rm" and _starts_a_command(text, rm.start())
    recursive = home = operands = False
    found = Deletes()
    paths: list[tuple[str, bool]] = []
    while True:
        r.skip(_BLANK)
        if joined := _JOIN.match(text, r.at, end):
            r.at = joined.end()
            alone = False
            continue
        c = r.peek()
        if not c:
            found.unread |= short
            break
        if c in "\n;|)#" or (c == "&" and text[r.at + 1 : r.at + 2] != ">"):
            alone &= c == "\n"
            break
        if c in "<&>":
            alone = False
            if c == "<":
                found.unread = True
                r.at += 1
            else:
                found.unread |= not _redirect(r)
            continue
        begun = r.at
        w = _Word(r)
        last = r.peek()
        found.unread |= not last and short
        if last and last in "<>" and not w.home and re.fullmatch(r"[0-9]+", text[begun : r.at]):
            continue
        if w.home:
            home = True
            got = w.path()
            if got is None:
                found.unread = True
            elif not got[0]:
                found.home = True
            else:
                paths.append(got)
            if w.closed:
                break
        elif not operands and w.text.startswith("-"):
            operands = w.text == "--"
            found.unread |= w.unread
            alone &= bool(_FLAGS.fullmatch(w.text))
            long = w.text.startswith("--")
            recursive |= w.text.lower().startswith("--r") if long else "r" in w.text.lower()
        else:
            found.unread = True
    if not recursive or not home:
        return Deletes()
    alone &= not found.home and not found.unread
    own = alone and all(plain and _own(path.lower(), name) for path, plain in paths)
    (found.own if own else found.refused).extend(f"~/{path}" for path, _ in paths)
    return found


def home_deletes(text: str, item: str = "", cut: bool = False) -> Deletes:
    found = Deletes()
    name = _own_name(item)
    work = 0
    for rm in _RM.finditer(text):
        line = _LINE.match(text, rm.end(), rm.end() + _MAX_COMMAND)
        if not line or not _NAMES_HOME.search(line.group()):
            continue
        one = _command(text, rm, cut, name)
        work += 1 + len(one.refused) + len(one.own)
        if work > _MAX_WORK:
            found.unread = True
            break
        found.also(one)
    return found
