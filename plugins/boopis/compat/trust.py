from __future__ import annotations

import hashlib
import os
import re
import shlex
import stat
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from ..config.trust import TrustStore
from .data import limit
from .model.items import Command, Hook, McpServer, PermissionRule, Plugin, Skill
from .readers.common import is_inside, real

KIND_HOOKS = "hooks"
KIND_MCP = "mcp"
KIND_PLUGINS = "plugins"
KIND_COMMANDS = "commands"
KIND_PERMISSIONS = "permissions"
KIND_IMPORTS = "imports"
KINDS = (KIND_HOOKS, KIND_MCP, KIND_PLUGINS, KIND_COMMANDS, KIND_PERMISSIONS, KIND_IMPORTS)

TrustState = Literal["trusted", "untrusted", "denied"]
_CHUNK_BYTES = 1 << 20
_DENIED = "denied:"
_VAR = re.compile(r"\$\{?(CLAUDE_PROJECT_DIR|CLAUDE_PLUGIN_ROOT)\}?")
_INJECTION = re.compile(r"(?:^|(?<=\s))!`([^`\n]+)`", re.MULTILINE)
_FENCE_BANG = re.compile(r"^[ \t]*```!\s*\n(.*?)^[ \t]*```", re.MULTILINE | re.DOTALL)


def canonical_hash(value: Any) -> str:
    from .._vendor.contraprova.events import canonical_json

    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()


@dataclass(frozen=True, slots=True)
class TrustItem:
    kind: str
    item_id: str
    content_hash: str
    label: str
    detail: Mapping[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "item_id": self.item_id,
            "content_hash": self.content_hash,
            "label": self.label,
            "detail": dict(self.detail),
        }


class UncheckableScript(Exception):
    pass


def _open_without_waiting(path: str, flags: int) -> int:
    return os.open(path, flags | getattr(os, "O_NONBLOCK", 0))


def _script_hash(path: Path) -> str:
    cap = int(limit("hook_script_max_bytes"))
    digest, seen = hashlib.sha256(), 0
    try:
        with open(path, "rb", buffering=0, opener=_open_without_waiting) as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                raise UncheckableScript(f"{path.name} cannot be read to check it for changes")
            while chunk := f.read(_CHUNK_BYTES):
                seen += len(chunk)
                if seen > cap:
                    raise UncheckableScript(f"{path.name} is over {cap // 1_000_000} MB, too big to check for changes")
                digest.update(chunk)
    except OSError as exc:
        raise UncheckableScript(f"{path.name} cannot be read to check it for changes") from exc
    return digest.hexdigest()


def _expand(token: str, project_dir: Path, plugin_root: str) -> str:
    def sub(found: re.Match[str]) -> str:
        return str(project_dir) if found.group(1) == "CLAUDE_PROJECT_DIR" else plugin_root

    return os.path.expanduser(_VAR.sub(sub, token))


_OPERATORS = frozenset({";", "&&", "||", "|", "&", "|&", "(", ")", "\n"})
_REDIRECTS = frozenset({">", ">>", "<", "<<", "<<<", "&>", "&>>", ">&", "2>", "2>>", "1>", "1>>", ">|"})
_ASSIGNMENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")
_DURATION = re.compile(r"^\d+(?:\.\d+)?[smhd]?$")


def _segments(command: str) -> list[list[str]]:
    command = command.replace("\n", " ; ")
    try:
        lexer = shlex.shlex(command, posix=True, punctuation_chars=True)
        lexer.whitespace_split = True
        tokens = list(lexer)
    except ValueError:
        tokens = command.split()
    segments: list[list[str]] = [[]]
    skip = False
    for token in tokens:
        if skip:
            skip = False
        elif token in _OPERATORS:
            segments.append([])
        elif token in _REDIRECTS or re.fullmatch(r"\d*[<>]+", token):
            skip = True
        elif re.fullmatch(r"\d*[<>]+&\d+", token):
            continue
        else:
            segments[-1].append(token)
    return [s for s in segments if s]


@dataclass(frozen=True, slots=True)
class _Executed:
    path: str
    by_interpreter: bool = False


def executed_paths(command: str) -> list[str]:
    return [e.path for e in _executed(command)]


def _executed(command: str, *, depth: int = 0) -> list[_Executed]:
    interpreters = set(limit("script_interpreters"))
    wrappers = set(limit("script_wrappers"))
    found: list[_Executed] = []
    for words in _segments(command):
        i = 0
        while i < len(words) and (
            _ASSIGNMENT.match(words[i])
            or words[i] in wrappers
            or (i > 0 and (words[i].startswith("-") or _DURATION.match(words[i])))
        ):
            i += 1
        if i >= len(words):
            continue
        program, rest = words[i], words[i + 1 :]
        if "/" in program or program.startswith("."):
            found.append(_Executed(program))
        if os.path.basename(program) in interpreters:
            _interpreter_args(os.path.basename(program), rest, found, depth)
    return found


def _interpreter_args(name: str, rest: list[str], found: list[_Executed], depth: int) -> None:
    j = 0
    while j < len(rest):
        arg = rest[j]
        if arg == "-m":
            return
        if arg.startswith("-") and arg.lstrip("-") and set(arg.lstrip("-")) <= set("lcxeuo"):
            if "c" in arg and j + 1 < len(rest) and depth < 3:
                found.extend(_executed(rest[j + 1], depth=depth + 1))
                return
            j += 1
            continue
        if arg.startswith("-"):
            j += 1
            continue
        subcommand = name in limit("script_subcommand_interpreters") and "/" not in arg
        found.append(_Executed(arg, by_interpreter=not subcommand))
        return


def script_files(command: str, args: Sequence[str] | None, project_dir: Path, plugin_root: str = "") -> dict[str, str]:
    if args is None:
        executed = _executed(command)
    else:
        executed = [_Executed(command)]
        if os.path.basename(command) in limit("script_interpreters"):
            _interpreter_args(os.path.basename(command), list(args), executed, 0)
    roots = [real(project_dir)] + ([real(plugin_root)] if plugin_root else [])
    named_roots = [Path(os.path.abspath(r)) for r in (project_dir, plugin_root) if r]
    found: dict[str, str] = {}
    for run in executed:
        expanded = _expand(run.path, project_dir, plugin_root)
        candidate = Path(expanded) if os.path.isabs(expanded) else project_dir / expanded
        path = real(candidate)
        if not os.path.exists(path):
            continue
        if not any(is_inside(path, r) for r in roots):
            named = Path(os.path.abspath(candidate))
            if any(is_inside(named, r) for r in (*roots, *named_roots)):
                found[str(named)] = f"leads to {path}"
            continue
        if not os.path.isdir(path):
            found[str(path)] = _script_hash(path)
        elif run.by_interpreter:
            raise UncheckableScript(f"{path.name} is a folder and cannot be checked for changes")
    return dict(sorted(found.items()))


def hook_item(hook: Hook, project_dir: Path, env: Mapping[str, str], label_path: str) -> TrustItem:
    handler = hook.handler
    scripts = (
        script_files(handler.command, handler.args, project_dir, hook.plugin_root) if handler.type == "command" else {}
    )
    material = {
        "event": hook.event,
        "matcher": hook.matcher,
        "handler": dict(handler.raw),
        "env": dict(sorted(env.items())),
        "plugin_root": hook.plugin_root,
        "scripts": scripts,
    }
    detail: dict[str, Any] = {
        "event": hook.event,
        "matcher": hook.matcher,
        "type": handler.type,
        "command": handler.command,
        "args": list(handler.args) if handler.args is not None else None,
        "url": handler.url,
        "timeout": handler.timeout,
        "shell": handler.shell,
        "env_names": sorted(env),
        "scripts": scripts,
        "source": hook.source.to_dict(),
    }
    ident = f"{label_path}#{hook.event}[{hook.matcher}]{hook.index}"
    label = handler.command or handler.url or handler.type
    return TrustItem(KIND_HOOKS, ident, canonical_hash(material), label, detail)


def mcp_item(server: McpServer, label_path: str) -> TrustItem:
    detail: dict[str, Any] = {
        "name": server.name,
        "transport": server.transport,
        "command": server.command,
        "args": list(server.args),
        "url": server.url,
        "env_names": sorted(server.env),
        "header_names": sorted(server.headers),
        "oauth": bool(server.oauth),
        "source": server.source.to_dict(),
    }
    return TrustItem(KIND_MCP, f"{label_path}:{server.name}", canonical_hash(dict(server.raw)), server.name, detail)


def permission_item(rule: PermissionRule, label_path: str) -> TrustItem:
    digest = hashlib.sha256(rule.text.encode("utf-8")).hexdigest()
    return TrustItem(
        KIND_PERMISSIONS,
        f"{label_path}:allow:{rule.text}",
        digest,
        rule.text,
        {"rule": rule.text, "effect": rule.effect, "source": rule.source.to_dict()},
    )


def injections(body: str) -> list[str]:
    found = [m.group(1) for m in _INJECTION.finditer(body)]
    found.extend(m.group(1).strip() for m in _FENCE_BANG.finditer(body))
    return found


def injection_item(item: Command | Skill, label_path: str) -> TrustItem | None:
    commands = injections(item.body)
    if not commands:
        return None
    return TrustItem(
        KIND_COMMANDS,
        f"{label_path}:{item.name}",
        canonical_hash({"injections": commands}),
        item.name,
        {"name": item.name, "commands": commands, "source": item.source.to_dict()},
    )


def tree_hash(root: Path) -> str:
    entries: list[str] = []
    for path in sorted(p for p in root.rglob("*") if p.is_file() and ".git" not in p.relative_to(root).parts):
        try:
            entries.append(f"{path.relative_to(root).as_posix()}\0{hashlib.sha256(path.read_bytes()).hexdigest()}")
        except OSError:
            entries.append(f"{path.relative_to(root).as_posix()}\0unreadable")
    return hashlib.sha256("\n".join(entries).encode("utf-8")).hexdigest()


def plugin_item(plugin: Plugin, root: Path) -> TrustItem:
    detail: dict[str, Any] = {
        "name": plugin.name,
        "version": plugin.version,
        "hooks": len(plugin.hooks),
        "mcp_servers": [s.name for s in plugin.mcp_servers],
        "agents": [a.name for a in plugin.agents],
        "commands": [c.name for c in plugin.commands],
        "skills": [s.name for s in plugin.skills],
        "unsupported": list(plugin.unsupported_components),
    }
    return TrustItem(KIND_PLUGINS, plugin.slug or plugin.name, tree_hash(root), plugin.name, detail)


def import_item(label_path: str, spec: str, data: bytes) -> TrustItem:
    digest = hashlib.sha256(data).hexdigest()
    return TrustItem(KIND_IMPORTS, f"{label_path}@{spec}", digest, f"@{spec}", {"spec": spec, "from": label_path})


@dataclass(frozen=True, slots=True)
class Trust:
    store: TrustStore
    cwd: str

    def state(self, item: TrustItem) -> TrustState:
        if self.store.is_trusted(self.cwd, item.kind, item.item_id, item.content_hash):
            return "trusted"
        if self.store.is_trusted(self.cwd, item.kind, item.item_id, _DENIED + item.content_hash):
            return "denied"
        return "untrusted"

    def answer(self, item: TrustItem) -> tuple[str, bool]:
        stored = self.store.answer(self.cwd, item.kind, item.item_id)
        return stored.removeprefix(_DENIED), stored.startswith(_DENIED)

    def is_trusted(self, item: TrustItem) -> bool:
        return self.state(item) == "trusted"

    def approve(self, item: TrustItem) -> None:
        self.store.approve(self.cwd, item.kind, item.item_id, item.content_hash)

    def deny(self, item: TrustItem) -> None:
        self.store.approve(self.cwd, item.kind, item.item_id, _DENIED + item.content_hash)
