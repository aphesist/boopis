from __future__ import annotations

import re
from collections.abc import Generator, Iterator, Sequence
from dataclasses import dataclass, field
from functools import lru_cache

from .patterns import BRACES, CLOSE, COMMA, DOLLAR, HOLE, LIVE, ONE, OPEN, PLAIN, STAR, fill, is_live

SHELLS = frozenset({"sh", "bash", "zsh", "dash", "ksh"})
MAX_DEPTH = 16
MAX_CHOICES = 256
MAX_SUM = 1000
_ORDINARY = re.compile(r"[^\s`$<>\\'\"#(){},;|&]+")
_QUOTED = re.compile(r"[^\"\\`$]+")
_ENDS = ("&&", "||", "|&", ";;", ";", "|", "&", "\n")
_DOC_STOPS = " \t\n;&|<>()"
_DOC_STOP = re.compile(r"[ \t\n;&|<>]")
_DOC_QUOTED = re.compile(r"\$'((?:[^'\\\n]|\\.)*)'|\$?'([^'\n]*)'|\$?\"((?:[^\"\\\n]|\\.)*)\"|\\([^\n])")
_REDIRECT = re.compile(r"&>>?|<<<|<>|[<>]&|>[>|]?|<")
_DESCRIPTOR = re.compile(r"\d+-?")
_BRACE = re.compile(f"[{OPEN}{COMMA}{CLOSE}]")
_EXTENDED = (STAR, ONE, "+", "@", "!")
_KEYWORDS = frozenset(("then", "do", "else", "elif", "if", "while", "until", "!", "time", "command", "builtin", "exec"))
_ASSIGNMENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\+?=")
_DASH_C = re.compile(r"-[A-Za-z]*c[A-Za-z]*")
_ANSI = re.compile(r"\$'((?:[^'\\]|\\.)*)'", re.DOTALL)
_ANSI_ESCAPE = re.compile(r"\\(?:([0-7]{1,3})|(x[0-9A-Fa-f]{1,2}|u[0-9A-Fa-f]{1,4}|U[0-9A-Fa-f]{1,8})|(.))", re.DOTALL)
_ANSI_LETTERS = {"a": "\a", "b": "\b", "e": "\x1b", "E": "\x1b", "f": "\f", "n": "\n", "r": "\r", "t": "\t", "v": "\v"}
_MARKS = BRACES | LIVE | {ord("$"): DOLLAR}


class Unreadable(Exception):
    pass


class TooDeep(Unreadable):
    pass


class Unclear(Unreadable):
    pass


class TooManyChoices(Unreadable):
    pass


class _NotPlain(Exception):
    pass


@dataclass(frozen=True, slots=True)
class SimpleCommand:
    words: tuple[str, ...]
    writes_file: bool = False


@dataclass(slots=True)
class Command:
    words: list[str] = field(default_factory=list)
    targets: list[str] = field(default_factory=list)
    writes: bool = False
    inside: list[Reading] = field(default_factory=list)


@dataclass(slots=True)
class Reading:
    commands: list[Command] = field(default_factory=list)
    heredocs: list[str] = field(default_factory=list)


@lru_cache(maxsize=2)
def read(text: str, depth: int = 0) -> Reading:
    return _Reader(text, depth).run()


@lru_cache(maxsize=2)
def plain(text: str) -> list[SimpleCommand] | None:
    try:
        found = _Reader(text, 0, strict=True).run()
    except _NotPlain:
        return None
    return [
        SimpleCommand(tuple(w.translate(PLAIN) for w in c.words), c.writes)
        for c in found.commands
        if c.words or c.writes
    ]


def expand_shell_c(words: Sequence[str]) -> list[SimpleCommand] | None:
    if not words or words[0] not in SHELLS:
        return []
    for k, word in enumerate(words[1:], start=1):
        if word.startswith("-") and "c" in word.lstrip("-") and not word.startswith("--"):
            return plain(words[k + 1]) if k + 1 < len(words) else None
    return []


def each_command(text: str) -> Iterator[list[str]]:
    return _each(read(text), 0)


def _each(reading: Reading, depth: int) -> Iterator[list[str]]:
    for command in reading.commands:
        for inner in command.inside:
            yield from _each(inner, depth)
        words = [choice for word in command.words for choice in choices(word)]
        if words:
            yield words
        for script in scripts(words):
            yield from _each(read(script, depth + 1), depth + 1)
    if any(runs_a_shell(c.words) for c in reading.commands):
        for body in reading.heredocs:
            yield from _each(read(body, depth + 1), depth + 1)


class _Reader:
    def __init__(self, text: str, depth: int, start: int = 0, nested: bool = False, strict: bool = False) -> None:
        if depth > MAX_DEPTH:
            raise TooDeep
        self.text = text
        self.depth = depth
        self.i = start
        self.nested = nested
        self.strict = strict
        self.redirect = ""
        self.out = Reading()
        self.now = Command()
        self.word: list[str] | None = None
        self.docs: list[tuple[str, bool, bool]] = []

    def add(self, piece: str) -> None:
        if self.word is None:
            self.word = []
        self.word.append(piece)

    def end_word(self) -> None:
        if self.word is not None:
            word = "".join(self.word)
            if self.redirect:
                if ">" not in self.redirect and _DOC_STOP.search(word):
                    self.not_plain()
                descriptor = self.redirect.endswith("&") and _DESCRIPTOR.fullmatch(word)
                self.now.writes |= ">" in self.redirect and not descriptor and word != "/dev/null"
                self.now.targets.append(word)
                self.redirect = ""
            else:
                self.now.words.append(word)
        self.word = None

    def not_plain(self) -> None:
        if self.strict:
            raise _NotPlain

    def end_command(self) -> None:
        self.end_word()
        self.now.writes |= ">" in self.redirect
        self.redirect = ""
        if self.now.words or self.now.inside or self.now.targets or self.now.writes:
            self.out.commands.append(self.now)
        self.now = Command()

    def run(self) -> Reading:
        text, n = self.text, len(self.text)
        while self.i < n:
            if run := _ORDINARY.match(text, self.i):
                self.add(run.group().translate(LIVE))
                self.i = run.end()
                continue
            c = text[self.i]
            if c in "`$<>" and self.substitution():
                continue
            if not self.strict and text.startswith("$'", self.i):
                self.ansi()
            elif not self.strict and text.startswith('$"', self.i):
                self.i += 1
            elif c == "\\":
                if self.i + 1 == n:
                    self.not_plain()
                if not text.startswith("\\\n", self.i):
                    self.add(text[self.i + 1 : self.i + 2])
                self.i += 2
            elif c == "'":
                end = text.find("'", self.i + 1)
                if end == -1:
                    self.not_plain()
                    end = n
                self.add(text[self.i + 1 : end])
                self.i = end + 1
            elif c == '"':
                self.quoted()
            elif c in " \t":
                self.end_word()
                self.i += 1
            elif c == "#" and self.word is None and not self.strict:
                end = text.find("\n", self.i)
                self.i = n if end == -1 else end
            elif c in "<>" or text.startswith("&>", self.i):
                self.redirection()
            elif self.strict and c in "(){}" and self.word is not None:
                self.add(c)
                self.i += 1
            elif c in "()" or (c in "{}" and self.strict):
                self.not_plain()
                self.bracket(c)
                if c == ")" and self.nested:
                    break
            elif c in "{}" and self.word is None and text[self.i + 1 : self.i + 2] in ("", " ", "\t", "\n", ";", ")"):
                self.end_command()
                self.i += 1
            else:
                self.plain(c)
        if self.docs:
            raise Unclear
        self.end_command()
        return self.out

    def bracket(self, c: str) -> None:
        if c == ")":
            self.i += 1
            if not self.nested:
                self.end_command()
        elif self.word is not None and self.word != ["!"] and self.word[-1][-1:] in _EXTENDED:
            self.word[-1] = self.word[-1][:-1]
            self.now.inside.append(self.below(self.i + 1))
            self.add(HOLE)
        elif self.word is not None or not self.group_of_sums():
            self.end_word()
            self.now.inside.append(self.below(self.i + 1))

    def plain(self, c: str) -> None:
        end = next((o for o in _ENDS if self.text.startswith(o, self.i)), None)
        if end is None:
            self.add(c.translate(_MARKS))
            self.i += 1
            return
        self.end_command()
        self.i += len(end)
        if end == "\n":
            for name, tabs, literal in self.docs:
                body = self.body(name, tabs, literal)
                self.out.heredocs.append(body)
                if not literal:
                    self.out.commands.append(Command(inside=self.holes(body)))
            self.docs = []

    def below(self, start: int) -> Reading:
        inner = _Reader(self.text, self.depth + 1, start, nested=True)
        found = inner.run()
        self.i = inner.i
        return found

    def substitution(self) -> bool:
        text, i = self.text, self.i
        if text[i] == "`" or text.startswith(("$(", "<(", ">("), i):
            self.not_plain()
        if text[i] == "`":
            j = i + 1
            while j < len(text) and text[j] != "`":
                j += 2 if text[j] == "\\" else 1
            self.now.inside.append(read(re.sub(r"\\([`$\\])", r"\1", text[i + 1 : j]), self.depth + 1))
            self.i = j + 1
        elif not text.startswith(("$(", "<(", ">("), i):
            return False
        elif text.startswith("$((", i) and (end := self.arithmetic(i + 3)):
            self.now.inside += self.holes(text[i + 3 : end])
            self.i = end + 2
        else:
            self.now.inside.append(self.below(i + 2))
        self.add(HOLE)
        return True

    def group_of_sums(self) -> bool:
        end = self.arithmetic(self.i + 2) if self.text.startswith("((", self.i) else 0
        if end:
            self.now.inside += self.holes(self.text[self.i + 2 : end])
            self.i = end + 2
        return bool(end)

    def arithmetic(self, start: int) -> int:
        depth, i = 0, start
        while i < len(self.text):
            if i - start > MAX_SUM:
                raise Unclear
            if self.text[i] == "(":
                depth += 1
            elif self.text[i] == ")":
                if depth == 0:
                    return i if self.text.startswith("))", i) else 0
                depth -= 1
            i += 1
        raise Unclear

    def holes(self, text: str) -> list[Reading]:
        inner = _Reader(text, self.depth + 1)
        while inner.i < len(text):
            if text[inner.i] == "\\":
                inner.i += 2
            elif not (text[inner.i] in "`$" and inner.substitution()):
                inner.i += 1
        return inner.now.inside

    def quoted(self) -> None:
        text, n = self.text, len(self.text)
        self.add("")
        self.i += 1
        while self.i < n and text[self.i] != '"':
            if run := _QUOTED.match(text, self.i):
                self.add(run.group())
                self.i = run.end()
                continue
            c = text[self.i]
            if c in "`$" and self.substitution():
                continue
            if c == "\\" and text[self.i + 1 : self.i + 2] in ("$", "`", '"', "\\", "\n"):
                self.add(text[self.i + 1].strip("\n"))
                self.i += 2
            elif c == "\\" and self.strict:
                self.add(text[self.i + 1 : self.i + 2])
                self.i += 2
            else:
                self.add(c.replace("$", DOLLAR))
                self.i += 1
        if self.i >= n:
            self.not_plain()
        self.i += 1

    def ansi(self) -> None:
        found = _ANSI.match(self.text, self.i)
        body = found.group(1) if found else self.text[self.i + 2 :]
        self.add(_ANSI_ESCAPE.sub(_ansi_char, body))
        self.i += len(found.group(0)) if found else len(self.text)

    def redirection(self) -> None:
        if self.word is not None and "".join(self.word).isdigit():
            self.word = None
        self.end_word()
        if self.text.startswith("<<", self.i):
            self.not_plain()
        if self.text.startswith("<<", self.i) and not self.text.startswith("<<<", self.i):
            self.i += 2
            tabs = self.text.startswith("-", self.i)
            self.i += tabs
            self.docs.append(self.end_of_doc(tabs))
            return
        found = _REDIRECT.match(self.text, self.i)
        self.redirect = found.group() if found else ""
        self.i += len(self.redirect)

    def end_of_doc(self, tabs: bool) -> tuple[str, bool, bool]:
        text, n = self.text, len(self.text)
        while self.i < n and text[self.i] in " \t":
            self.i += 1
        start, name, literal = self.i, "", False
        while self.i < n and text[self.i] not in _DOC_STOPS:
            c = text[self.i]
            if c == "`" or text.startswith("$(", self.i):
                raise Unclear
            quoted = _DOC_QUOTED.match(text, self.i)
            if quoted is None:
                if c in "'\"\\":
                    raise Unclear
                name += c
                self.i += 1
                continue
            literal = True
            self.i = quoted.end()
            ansi, single, double, one = quoted.groups()
            if ansi is not None:
                name += _ANSI_ESCAPE.sub(_ansi_char, ansi)
            elif double is not None:
                name += re.sub(r'\\([$`"\\])', r"\1", double)
            else:
                name += single if single is not None else one
        if self.i == start or "\n" in name:
            raise Unclear
        return name, tabs, literal

    def body(self, name: str, tabs: bool, literal: bool) -> str:
        start = self.i
        while self.i < len(self.text):
            begin, line = self.i, ""
            while True:
                end = self.text.find("\n", self.i)
                end = len(self.text) if end == -1 else end
                line += self.text[self.i : end]
                self.i = min(end + 1, len(self.text))
                if literal or end == len(self.text) or (len(line) - len(line.rstrip("\\"))) % 2 == 0:
                    break
                line = line[:-1]
            if (line.lstrip("\t") if tabs else line) == name:
                return self.text[start:begin]
        raise Unclear


def _ansi_char(found: re.Match[str]) -> str:
    octal, code, letter = found.groups()
    if octal:
        return chr(int(octal, 8) & 0xFF)
    if code:
        number = int(code[1:], 16)
        return chr(number) if number < 0x110000 else ""
    return _ANSI_LETTERS.get(letter, letter)


def _name(word: str) -> str:
    return word.rsplit("/", 1)[-1]


def bare(words: Sequence[str]) -> Sequence[str]:
    i = 0
    while i < len(words) and (words[i] in _KEYWORDS or _ASSIGNMENT.match(words[i])):
        i += 1
    return words[i:]


def runs_a_shell(words: Sequence[str]) -> bool:
    return any(_name(word) in SHELLS for word in words)


def scripts(words: Sequence[str]) -> Generator[str]:
    looked = False
    for i, word in enumerate(words):
        if _name(word) == "eval":
            yield " ".join(words[i + 1 :]).replace(DOLLAR, "$")
            return
        if _name(word) in SHELLS and not looked:
            looked = True
            for k in range(i + 1, len(words) - 1):
                if _DASH_C.fullmatch(words[k]):
                    yield next((w for w in words[k + 1 :] if not w.startswith("-")), "").replace(DOLLAR, "$")
                    return


def choices(word: str) -> list[str]:
    return [w.translate(PLAIN) for w in _choices(word)]


def patterns(word: str) -> list[str]:
    if not is_live(word):
        return []
    return [w for text in fill(word) for choice in _choices(text) for w in fill(choice)]


def _choices(word: str) -> list[str]:
    if OPEN in word and COMMA in word:
        if any(word.count(sign) > MAX_CHOICES for sign in (OPEN, COMMA, CLOSE)):
            raise TooManyChoices
        return _expand(word)
    return [word]


def _expand(word: str) -> list[str]:
    parts = _brace_parts(word)
    if parts is None:
        return [word]
    head, options, tail = parts
    rest = _expand(tail)
    out: list[str] = []
    for option in options:
        for inner in _expand(option):
            out += [head + inner + end for end in rest]
            if len(out) > MAX_CHOICES:
                raise TooManyChoices
    return out


def _brace_parts(word: str) -> tuple[str, list[str], str] | None:
    opened: list[list[int]] = []
    first: tuple[list[int], int] | None = None
    for found in _BRACE.finditer(word):
        at, sign = found.start(), found.group()
        if sign == OPEN:
            opened.append([at])
        elif opened and sign == COMMA:
            opened[-1].append(at)
        elif opened and sign == CLOSE:
            cuts = opened.pop()
            if len(cuts) > 1 and (first is None or cuts[0] < first[0][0]):
                first = cuts, at
            if first is not None and not opened:
                break
    if first is None:
        return None
    cuts, end = first
    ends = [*cuts[1:], end]
    return word[: cuts[0]], [word[a + 1 : b] for a, b in zip(cuts, ends, strict=True)], word[end + 1 :]
