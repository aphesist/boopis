from __future__ import annotations

import fnmatch
import os
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from enum import Enum
from functools import lru_cache
from urllib.parse import urlsplit

from ..util.globs import compile_glob
from . import shellcmd, shellread
from .data import Defaults, load_defaults
from .types import ToolCall


class Match(Enum):
    YES = "yes"
    BY_NAME = "by name"
    NO = "no"
    UNKNOWN = "unknown"


@dataclass(frozen=True, slots=True)
class Rule:
    text: str
    tool: str
    spec: str | None


_RULE = re.compile(r"^(?P<tool>[^()\s]+)(?:\((?P<spec>.*)\))?$", re.DOTALL)


def parse_rule(text: str) -> Rule:
    stripped = text.strip()
    found = _RULE.match(stripped)
    if found is None:
        raise ValueError(f"rule {text!r}: expected 'Tool' or 'Tool(specifier)'")
    tool, spec = found.group("tool"), found.group("spec")
    if spec is not None and spec.strip() == "":
        raise ValueError(f"rule {text!r}: the specifier is empty (write 'Tool' to match every call)")
    if tool.startswith("mcp__") and spec is not None:
        raise ValueError(f"rule {text!r}: mcp__ rules take no specifier")
    return Rule(stripped, tool, spec)


def parse_rules(texts: tuple[str, ...]) -> tuple[Rule, ...]:
    return tuple(parse_rule(t) for t in texts)


def _mcp_pattern(rule_tool: str) -> str:
    body = rule_tool.removeprefix("mcp__")
    server, sep, tool = body.partition("__")
    clean = re.sub(r"[-.]", "_", server)
    if not sep:
        return f"mcp_{clean}_*"
    return f"mcp_{clean}_{re.sub(r'[-.]', '_', tool)}"


def tool_matches(rule: Rule, call_tool: str, defaults: Defaults, *, widen_reads: bool = False) -> bool:
    name = rule.tool
    if name in (call_tool, "*"):
        return True
    if call_tool in defaults.aliases.get(name, ()):
        return True
    if widen_reads and name == "Read" and any(call_tool in defaults.aliases.get(a, ()) for a in ("Edit", "Write")):
        return True
    if name.startswith("mcp__"):
        return fnmatch.fnmatchcase(re.sub(r"[-.]", "_", call_tool), _mcp_pattern(name))
    if "*" in name:
        return fnmatch.fnmatchcase(call_tool, name)
    return False


_DIFF_PATH = re.compile(r"^(?:---|\+\+\+) (?:[ab]/)?(?P<path>\S+)", re.MULTILINE)
_V4A_BEGIN = re.compile(r"^\*\*\*\s*Begin\s+Patch\s*$")
_V4A_END = re.compile(r"^\*\*\*\s*End\s+Patch\s*$")
_V4A_OPS = (
    re.compile(r"\*\*\*\s*Update\s+File:\s*(.+)"),
    re.compile(r"\*\*\*\s*Add\s+File:\s*(.+)"),
    re.compile(r"\*\*\*\s*Delete\s+File:\s*(.+)"),
    re.compile(r"\*\*\*\s*Move\s+File:\s*(.+?)\s*->\s*(.+)"),
)


def v4a_paths(patch: str) -> list[str] | None:
    found: list[str] = []
    for line in (ln.removesuffix("\r") for ln in patch.split("\n")):
        if _V4A_BEGIN.match(line) or _V4A_END.match(line):
            continue
        for rx in _V4A_OPS:
            hit = rx.match(line)
            if hit is not None:
                found.extend(group.strip() for group in hit.groups())
                break
        else:
            if line.startswith("***"):
                return None
    return found


def paths_of(call: ToolCall, defaults: Defaults) -> list[str] | None:
    keys = defaults.path_arguments.get(call.tool)
    if keys is None:
        return None
    found: list[str] = []
    for key in keys:
        value = call.args.get(key)
        if isinstance(value, str) and value:
            found.append(value)
        elif isinstance(value, list):
            found.extend(v for v in value if isinstance(v, str) and v)
    for key in defaults.path_object_lists.get(call.tool, ()):
        items = call.args.get(key)
        if isinstance(items, list):
            for item in items:
                if isinstance(item, Mapping):
                    p = item.get("path")
                    if isinstance(p, str) and p:
                        found.append(p)
                    diff = item.get("diff")
                    if isinstance(diff, str):
                        found.extend(
                            m.group("path") for m in _DIFF_PATH.finditer(diff) if m.group("path") != "/dev/null"
                        )
    patch_text = call.args.get("patch")
    if call.tool == "patch" and isinstance(patch_text, str):
        named = v4a_paths(patch_text)
        if named is None:
            return None
        found.extend(p for p in named if p)
    if found:
        return found
    if call.tool in defaults.write_tools:
        return None
    return ["."]


@dataclass(frozen=True, slots=True)
class ResolvedPath:
    absolute: str
    relative: str | None


def resolve_path(raw: str, root: str) -> ResolvedPath:
    expanded = os.path.expanduser(raw)
    joined = expanded if os.path.isabs(expanded) else os.path.join(root or os.getcwd(), expanded)
    real = os.path.realpath(joined)
    real_root = os.path.realpath(root) if root else ""
    rel: str | None = None
    if real_root:
        try:
            candidate = os.path.relpath(real, real_root)
        except ValueError:
            candidate = ".."
        if candidate != ".." and not candidate.startswith(".." + os.sep):
            rel = candidate.replace(os.sep, "/")
    return ResolvedPath(real.replace(os.sep, "/"), rel)


def in_workspace(path: ResolvedPath, mounts: Sequence[str] = ()) -> bool:
    if path.relative is not None:
        return True
    return any(path.absolute == m or path.absolute.startswith(m.rstrip("/") + "/") for m in mounts)


def path_spec_matches(spec: str, path: ResolvedPath, root: str, *, ignore_case: bool = False) -> bool:
    if spec.startswith("//"):
        return compile_glob(spec[1:], ignore_case).match(path.absolute.lstrip("/")) is not None
    if spec.startswith("~/"):
        home = os.path.expanduser("~").replace(os.sep, "/")
        return compile_glob(home + spec[1:], ignore_case).match(path.absolute.lstrip("/")) is not None
    if path.relative is None:
        return False
    return compile_glob(spec, ignore_case).match(path.relative) is not None


def mount_relative(path: ResolvedPath, mounts: Sequence[str]) -> ResolvedPath:
    if path.relative is not None:
        return path
    for m in mounts:
        base = m.rstrip("/")
        if path.absolute == base:
            return ResolvedPath(path.absolute, ".")
        if path.absolute.startswith(base + "/"):
            return ResolvedPath(path.absolute, path.absolute[len(base) + 1 :])
    return path


def protected_match(globs: tuple[str, ...], raw_path: str, root: str, mounts: Sequence[str] = ()) -> str | None:
    path = mount_relative(resolve_path(raw_path, root), mounts)
    for glob in globs:
        if path_spec_matches(glob, path, root, ignore_case=True):
            return glob
    return None


def _command_regex(spec: str) -> re.Pattern[str]:
    spec = spec.strip()
    if spec.endswith(":*"):
        spec = spec[:-2] + " *"
    bare = spec.endswith(" *")
    head = spec[:-2] if bare else spec
    body = ".*".join(re.escape(part) for part in head.split("*"))
    tail = "(?: .*)?" if bare else ""
    return re.compile(f"^{body}{tail}$", re.DOTALL)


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


@lru_cache(maxsize=2)
def _refusable(command: str) -> tuple[tuple[str, ...], tuple[str, ...], tuple[str, ...]] | None:
    defaults = load_defaults()
    parts = _command_parts(command, defaults, deny_like=True)
    if parts is None:
        return None
    whole, named, inside = dict.fromkeys(parts), dict[str, None](), dict[str, None]()
    try:
        for words, program, handed_on in shellcmd.programs(command):
            bare = shellcmd.strip_wrappers(
                words, defaults.command_wrappers, defaults.safe_env, strip_all_env=True, extra=shellcmd.WRAPPERS
            )
            whole.update({" ".join(words): None, " ".join(bare): None})
            for found in (shellcmd.by_name(bare), program):
                named[" ".join(found)] = None
            if handed_on:
                inside[" ".join(handed_on)] = None
    except shellread.Unreadable:
        return None
    return tuple(whole), tuple(named), tuple(inside)


def _match_command(rule: Rule, call: ToolCall, defaults: Defaults, *, deny_like: bool) -> Match:
    command = call.args.get("command")
    if not isinstance(command, str):
        return Match.UNKNOWN
    assert rule.spec is not None
    regex = _command_regex(rule.spec)
    if deny_like:
        found = _refusable(command)
        if found is None:
            return Match.UNKNOWN
        whole, named, inside = found
        if any(regex.match(text) for text in whole):
            return Match.YES
        if any(_starts_inside(rule.spec, regex, text, by_name=False) for text in inside):
            return Match.YES
        if any(regex.match(text) for text in named):
            return Match.BY_NAME
        return (
            Match.BY_NAME if any(_starts_inside(rule.spec, regex, text, by_name=True) for text in inside) else Match.NO
        )
    parts = _command_parts(command, defaults, deny_like=False)
    if parts is None:
        return Match.UNKNOWN
    return Match.YES if parts and all(regex.match(p) for p in parts) else Match.NO


def _starts_inside(spec: str, regex: re.Pattern[str], text: str, *, by_name: bool) -> bool:
    head, star, _ = spec.strip().removesuffix(":*").removesuffix(" *").partition("*")
    start = 0
    while 0 <= start < len(text):
        end = text.find(" ", start)
        name = text.rfind("/", start, end if end >= 0 else len(text)) + 1
        for at in (start, name) if name and by_name else (start,):
            if text.startswith(head, at):
                if regex.match(text[at:]):
                    return True
                if star:
                    return False
        start = end + 1 or -1
    return False


def _match_domain(spec: str, call: ToolCall) -> Match:
    want = spec.removeprefix("domain:").lower()
    urls: list[str] = []
    for key in ("url", "urls"):
        value = call.args.get(key)
        urls.extend([value] if isinstance(value, str) else [v for v in (value or []) if isinstance(v, str)])
    if not urls:
        return Match.UNKNOWN
    hosts = [(urlsplit(u).hostname or "").lower() for u in urls]
    return Match.YES if all(h == want or h.endswith("." + want) for h in hosts) else Match.NO


def _match_param(spec: str, call: ToolCall) -> Match:
    key, sep, pattern = spec.partition(":")
    if not sep:
        return Match.NO
    value = call.args.get(key)
    if value is None:
        return Match.NO
    return Match.YES if isinstance(value, str) and fnmatch.fnmatchcase(value, pattern) else Match.NO


def match_rule(rule: Rule, call: ToolCall, root: str, defaults: Defaults, *, deny_like: bool) -> Match:
    if not tool_matches(rule, call.tool, defaults, widen_reads=deny_like):
        return Match.NO
    if rule.spec is None:
        return Match.YES
    if call.tool in defaults.shell_tools:
        return _match_command(rule, call, defaults, deny_like=deny_like)
    if call.tool in defaults.path_arguments:
        return _match_paths(rule, call, root, defaults, deny_like=deny_like)
    if rule.spec.startswith("domain:"):
        return _match_domain(rule.spec, call)
    return _match_param(rule.spec, call)


def _match_paths(rule: Rule, call: ToolCall, root: str, defaults: Defaults, *, deny_like: bool) -> Match:
    assert rule.spec is not None
    raw = paths_of(call, defaults)
    if raw is None:
        return Match.UNKNOWN
    resolved = [resolve_path(p, root) for p in raw]
    hits = [path_spec_matches(rule.spec, p, root) for p in resolved]
    return Match.YES if (any(hits) if deny_like else all(hits)) else Match.NO
