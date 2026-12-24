from __future__ import annotations

import re

from boopis.policy import shellcmd, shellread
from boopis.policy.data import Defaults, load_defaults
from boopis.policy.rules import Match, Rule, _command_regex  # pyright: ignore[reportPrivateUsage]
from boopis.policy.types import ToolCall


def _command_parts(command: str, defaults: Defaults, *, deny_like: bool) -> list[str] | None:
    parsed = shellread.plain(command)
    if parsed is None:
        return None
    queue = list(parsed)
    out: list[str] = []
    depth = 0
    while queue:
        item = queue.pop(0)
        words = shellcmd.strip_wrappers(
            item.words,
            defaults.command_wrappers,
            defaults.safe_env,
            strip_all_env=deny_like,
            extra=("env", "sudo") if deny_like else (),
        )
        if deny_like:
            inner = shellread.expand_shell_c(words)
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


def _refusable(command: str) -> tuple[tuple[str, ...], tuple[str, ...]] | None:
    defaults = load_defaults()
    parts = _command_parts(command, defaults, deny_like=True)
    if parts is None:
        return None
    whole, inside = dict.fromkeys(parts), dict[str, None]()
    try:
        for words, _, handed_on in shellcmd.programs(command):
            bare = shellcmd.strip_wrappers(
                words, defaults.command_wrappers, defaults.safe_env, strip_all_env=True, extra=shellcmd.WRAPPERS
            )
            whole.update({" ".join(words): None, " ".join(bare): None})
            if handed_on:
                inside[" ".join(handed_on)] = None
    except shellread.Unreadable:
        return None
    return tuple(whole), tuple(inside)


def match_command(rule: Rule, call: ToolCall, defaults: Defaults, *, deny_like: bool) -> Match:
    command = call.args.get("command")
    if not isinstance(command, str):
        return Match.UNKNOWN
    assert rule.spec is not None
    regex = _command_regex(rule.spec)
    if deny_like:
        found = _refusable(command)
        if found is None:
            return Match.UNKNOWN
        whole, inside = found
        hit = any(regex.match(text) for text in whole) or any(_starts_inside(rule.spec, regex, t) for t in inside)
        return Match.YES if hit else Match.NO
    parts = _command_parts(command, defaults, deny_like=False)
    if parts is None:
        return Match.UNKNOWN
    return Match.YES if parts and all(regex.match(p) for p in parts) else Match.NO


def _starts_inside(spec: str, regex: re.Pattern[str], text: str) -> bool:
    head, star, _ = spec.strip().removesuffix(":*").removesuffix(" *").partition("*")
    start = 0
    while 0 <= start < len(text):
        if text.startswith(head, start):
            if regex.match(text[start:]):
                return True
            if star:
                return False
        start = text.find(" ", start) + 1 or -1
    return False
