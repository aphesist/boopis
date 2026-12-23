from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import cache
from pathlib import Path

_FILE = Path(__file__).resolve().parent.parent / "data" / "home-places.json"
_MAX_COMMAND = 1024
_BLANK = " \t\r"
_ENDS = _BLANK + "\n;&|)<>"
_GLOB = "*?[]!^"
_QUOTES = ('"', "'", "`")
_RM = re.compile(r"rm(?=[ \t])", re.IGNORECASE)
_PLAIN = re.compile(r"[A-Za-z0-9._\-+@%/]")
_HOME = re.compile(r"\$\{HOME\}|\$HOME(?![A-Za-z0-9_])")
_HOMEISH = re.compile(r"\$\{HOME(?![A-Za-z0-9_])")
_NOTHING, _NAMED, _WHOLE, _UNREAD, _ALL = range(5)


@cache
def _places() -> tuple[frozenset[str], tuple[str, ...]]:
    raw = json.loads(_FILE.read_text(encoding="utf-8"))
    return frozenset(raw["whole"]), tuple(raw["keys"])


@dataclass(frozen=True)
class Deletes:
    rank: int = _NOTHING
    places: tuple[str, ...] = ()

    @property
    def refused(self) -> bool:
        return self.rank > _NAMED

    @property
    def words(self) -> str | None:
        if self.rank == _NOTHING:
            return None
        if self.rank == _ALL:
            return "deletes the home folder"
        if self.rank == _UNREAD:
            return "deletes something in the home folder, and boopis cannot tell what"
        *rest, last = self.places
        return f"deletes {', '.join(rest)} and {last}" if rest else f"deletes {last}"

    def also(self, other: Deletes) -> Deletes:
        if self.rank == other.rank == _NAMED:
            return Deletes(_NAMED, tuple(dict.fromkeys(self.places + other.places)))
        return other if other.rank > self.rank else self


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
            self.text += c
            r.at += 1
        self.unread = True

    def place(self) -> Deletes:
        if self.text and not self.text.startswith("/"):
            return Deletes(_UNREAD)
        parts: list[str] = []
        climbed = False
        for part in self.text.split("/"):
            if part == "..":
                climbed = True
                del parts[-1:]
            elif part not in ("", "."):
                parts.append(part)
        if not parts and not self.unread:
            return Deletes(_ALL)
        if self.glob and parts and "*" in parts[0] and not parts[0].strip(_GLOB + "."):
            return Deletes(_ALL)
        if self.unread or climbed or not parts:
            return Deletes(_UNREAD)
        path = "/".join(parts)
        low = path.lower()
        whole, keys = _places()
        shared = low in whole or any(low == k or low.startswith(k + "/") for k in keys)
        visible = len(parts) == 1 and not path.startswith(".")
        return Deletes(_WHOLE if shared or visible else _NAMED, (f"~/{path}",))


def _redirect(r: _Reader) -> bool:
    r.skip("&>")
    r.skip(" \t")
    w = _Word(r)
    return not w.home and not w.unread and w.text in ("/dev/null", "1", "2")


def _command(text: str, start: int, cut: bool) -> Deletes:
    end = min(len(text), start + _MAX_COMMAND)
    short = cut or end < len(text)
    r = _Reader(text, start, end)
    recursive = home = unread = operands = False
    found = Deletes()
    while True:
        r.skip(_BLANK)
        c = r.peek()
        if not c:
            unread |= short
            break
        if c in "\n;|)#" or (c == "&" and text[r.at + 1 : r.at + 2] != ">"):
            break
        if c == "<":
            unread = True
            r.at += 1
            continue
        if c in "&>":
            unread |= not _redirect(r)
            continue
        begun = r.at
        w = _Word(r)
        last = r.peek()
        unread |= not last and short
        if last and last in "<>" and not w.home and re.fullmatch(r"[0-9]+", text[begun : r.at]):
            continue
        if w.home:
            home = True
            found = found.also(w.place())
            if w.closed:
                break
        elif not operands and w.text.startswith("-"):
            operands = w.text == "--"
            unread |= w.unread
            long = w.text.startswith("--")
            recursive |= w.text.lower().startswith("--r") if long else "r" in w.text.lower()
        else:
            unread = True
    if not recursive or not home:
        return Deletes()
    return found.also(Deletes(_UNREAD)) if unread else found


def home_deletes(text: str, cut: bool = False) -> Deletes:
    found = Deletes()
    for rm in _RM.finditer(text):
        found = found.also(_command(text, rm.end(), cut))
        if found.rank == _ALL:
            break
    return found
