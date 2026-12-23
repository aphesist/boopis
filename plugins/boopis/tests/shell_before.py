from __future__ import annotations

import os
import re
from collections.abc import Sequence
from dataclasses import dataclass

from boopis.policy.data import Defaults
from boopis.policy.rules import Rule, _command_regex  # pyright: ignore[reportPrivateUsage]
from boopis.policy.shellcmd import has_dynamic_text, strip_wrappers

_OPERATORS = ("&&", "||", "|&", ";", "|", "&", "\n")
_FD_TARGET = re.compile(r"^&?\d+-?$")
SHELLS = frozenset({"sh", "bash", "zsh", "dash", "ksh"})
_WRAPPERS = ("sudo", "env", "nohup", "time", "exec", "doas", "command", "builtin", "nice", "timeout", "stdbuf")
_TOKENS = re.compile(r"[\s;|&()`$<>{}'\"]+")


@dataclass(frozen=True, slots=True)
class SimpleCommand:
    words: tuple[str, ...]
    writes_file: bool = False


def split(command: str) -> list[SimpleCommand] | None:
    commands: list[SimpleCommand] = []
    words: list[str] = []
    cur: list[str] = []
    in_word = False
    writes = False
    redirect_next = False
    i, n = 0, len(command)

    def end_word() -> None:
        nonlocal in_word, cur, redirect_next, writes
        if not in_word:
            return
        word = "".join(cur)
        if redirect_next:
            redirect_next = False
            if word != "/dev/null" and not _FD_TARGET.match(word):
                writes = True
        else:
            words.append(word)
        cur, in_word = [], False

    def end_command() -> None:
        nonlocal words, writes
        end_word()
        if words or writes:
            commands.append(SimpleCommand(tuple(words), writes))
        words, writes = [], False

    while i < n:
        c = command[i]
        if c == "\\":
            if i + 1 >= n:
                return None
            cur.append(command[i + 1])
            in_word = True
            i += 2
        elif c == "'":
            end = command.find("'", i + 1)
            if end == -1:
                return None
            cur.append(command[i + 1 : end])
            in_word = True
            i = end + 1
        elif c == '"':
            j = i + 1
            while j < n and command[j] != '"':
                if command[j] == "`" or command.startswith("$(", j):
                    return None
                if command[j] == "\\" and j + 1 < n:
                    cur.append(command[j + 1])
                    j += 2
                    continue
                cur.append(command[j])
                j += 1
            if j >= n:
                return None
            in_word = True
            i = j + 1
        elif (
            c == "`"
            or command.startswith("$(", i)
            or command.startswith(("<(", ">("), i)
            or (c in "(){}" and not in_word)
        ):
            return None
        elif c in " \t":
            end_word()
            i += 1
        elif command.startswith(">", i) or command.startswith("&>", i) or c == "<":
            if command.startswith("<<", i):
                return None
            digits_only = in_word and "".join(cur).isdigit()
            if in_word and not digits_only:
                end_word()
            cur, in_word = [], False
            j = i + (2 if command.startswith("&>", i) else 1)
            if c == ">" or command.startswith("&>", i):
                while j < n and command[j] in ">|":
                    j += 1
                if j < n and command[j] == "&":
                    j += 1
                redirect_next = True
            else:
                if j < n and command[j] == "&":
                    j += 1
                redirect_next = False
                while j < n and command[j] in " \t":
                    j += 1
                k = j
                while k < n and command[k] not in " \t\n;&|<>":
                    k += 1
                j = k
            i = j
        else:
            op = next((o for o in _OPERATORS if command.startswith(o, i)), None)
            if op is not None:
                end_command()
                i += len(op)
            else:
                cur.append(c)
                in_word = True
                i += 1
    end_command()
    return commands


def expand_shell_c(words: tuple[str, ...]) -> list[SimpleCommand] | None:
    if not words or words[0] not in SHELLS:
        return []
    for k, word in enumerate(words[1:], start=1):
        if word.startswith("-") and "c" in word.lstrip("-") and not word.startswith("--"):
            return split(words[k + 1]) if k + 1 < len(words) else None
    return []


def _program(words: Sequence[str]) -> tuple[str, ...]:
    out = strip_wrappers(tuple(words), _WRAPPERS, (), strip_all_env=True)
    while out and "/" in out[0]:
        out = (os.path.basename(out[0]), *out[1:])
        out = strip_wrappers(out, _WRAPPERS, (), strip_all_env=True)
    return out


def _whole_scan(text: str, programs: frozenset[str]) -> list[tuple[str, ...]]:
    tokens = [t for t in _TOKENS.split(text) if t]
    first: dict[str, int] = {}
    for i, token in enumerate(tokens):
        name = os.path.basename(token)
        if name in programs:
            first.setdefault(name, i)
    return [(name, *tokens[i + 1 :]) for name, i in first.items()]


def simple_commands(command: str, programs: frozenset[str]) -> list[tuple[str, ...]]:
    def scan(text: str) -> list[tuple[str, ...]]:
        return _whole_scan(text, programs)

    def read(parts: Sequence[SimpleCommand] | None, text: str) -> None:
        if parts is None:
            out.extend(scan(text))
            return
        for part in parts:
            program = _program(part.words)
            inner = expand_shell_c(program)
            if inner:
                read(inner, " ".join(program))
            elif inner is None or " ".join(program[:1]).startswith("-") or has_dynamic_text(part.words):
                out.extend(scan(" ".join(part.words)))
            else:
                out.append(program)

    out: list[tuple[str, ...]] = []
    read(split(command), command)
    return [c for c in out if c]


def _command_parts(command: str, defaults: Defaults, *, deny_like: bool) -> list[str] | None:
    parsed = split(command)
    if parsed is None:
        return None
    queue = list(parsed)
    out: list[str] = []
    depth = 0
    while queue:
        item = queue.pop(0)
        words = strip_wrappers(
            item.words,
            defaults.command_wrappers,
            defaults.safe_env,
            strip_all_env=deny_like,
            extra=("env", "sudo") if deny_like else (),
        )
        if deny_like:
            inner = expand_shell_c(words)
            if inner is None:
                return None
            if inner:
                depth += 1
                if depth > 8:
                    return None
                queue.extend(inner)
                continue
        if words:
            out.append(" ".join(words))
    return out


def rule_matches(rule: Rule, command: str, defaults: Defaults) -> bool:
    parts = _command_parts(command, defaults, deny_like=True)
    if parts is None:
        return True
    assert rule.spec is not None
    regex = _command_regex(rule.spec)
    return any(regex.match(part) for part in parts)
