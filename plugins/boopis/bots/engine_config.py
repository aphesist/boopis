from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

from ..errors import InvalidParamsError
from ..policy.data import load_defaults
from .cli import HermesCli
from .errors import BotRefusedError, HermesCliError

PLATFORMS = ("cli", "api_server")
TOOLSET_RE = re.compile(r"^[a-z0-9][a-z0-9_.-]{0,63}$")
MAX_TOOLSETS = 64
MAX_PATH = 4096


def _names(value: object, field: str) -> list[str]:
    if value is None:
        return []
    if (
        not isinstance(value, list)
        or len(value) > MAX_TOOLSETS  # pyright: ignore[reportUnknownArgumentType]
        or not all(isinstance(v, str) and TOOLSET_RE.match(v) for v in value)  # pyright: ignore[reportUnknownVariableType]
    ):
        raise InvalidParamsError(f"{field} is a list of toolset names", data={"found": repr(value)[:200]})
    return sorted(set(value))  # pyright: ignore[reportUnknownArgumentType]


def _saved_on(profile: Path, platform: str) -> frozenset[str]:
    try:
        from hermes_yaml import safe_load  # pyright: ignore[reportMissingImports]  # public plugin API

        doc: Any = safe_load((profile / "config.yaml").read_text("utf-8"))
        if (doc.get("agent") or {}).get("disabled_toolsets"):
            return frozenset()
        saved = (doc.get("platform_toolsets") or {}).get(platform)
    except Exception:  # noqa: BLE001
        return frozenset()
    return frozenset(str(t) for t in saved) if isinstance(saved, list) else frozenset()  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]


def set_toolsets(cli: HermesCli, name: str, on: object, off: object, profile: Path) -> dict[str, Any]:
    want_on, want_off = _names(on, "on"), _names(off, "off")
    if set(want_on) & set(want_off):
        both = sorted(set(want_on) & set(want_off))
        raise InvalidParamsError("a toolset cannot be both on and off", data={"both": both})
    refused = sorted(set(want_on) & load_defaults().bot_refused_toolsets)
    if refused:
        raise InvalidParamsError("Bots ask through approvals.", data={"refused": refused})
    for platform in PLATFORMS:
        for action in ("disable", "enable"):
            names = want_off if action == "disable" else want_on
            if action == "enable" and want_off:
                saved = _saved_on(profile, platform)
                names = [t for t in want_on if t not in saved]
            if not names:
                continue
            done = cli.run(["-p", name, "tools", action, "--platform", platform, *names])
            if done.returncode != 0:
                raise HermesCliError(
                    f"could not switch {', '.join(names)} {'on' if action == 'enable' else 'off'} for {name}",
                    data={"output": done.output},
                )
    return {"on": want_on, "off": want_off, "platforms": list(PLATFORMS)}


def folder_problem(raw: str) -> str | None:
    path = Path(os.path.expanduser(raw))
    if not path.is_absolute():
        return f"{raw} is not a full path; write it from / or ~/"
    if not path.is_dir():
        return f"{raw} is not a folder on this computer"
    if not os.access(path, os.R_OK | os.X_OK):
        return f"{raw} cannot be read"
    return None


def set_project(cli: HermesCli, name: str, folder: object) -> dict[str, Any]:
    if folder is None or folder == "":
        done = cli.run(["-p", name, "config", "unset", "terminal.cwd"])
        if done.returncode != 0 and "not set" not in done.output.lower():
            raise HermesCliError(f"could not take the project folder of {name} away", data={"output": done.output})
        return {"project": None}
    if not isinstance(folder, str) or not folder.strip() or len(folder) > MAX_PATH or "\x00" in folder:
        raise InvalidParamsError("project is a folder's path", data={"found": repr(folder)[:200]})
    problem = folder_problem(folder.strip())
    if problem:
        raise BotRefusedError(problem)
    resolved = str(Path(os.path.expanduser(folder.strip())).resolve())
    done = cli.run(["-p", name, "config", "set", "terminal.cwd", resolved])
    if done.returncode != 0:
        raise HermesCliError(f"could not set the project folder of {name}", data={"output": done.output})
    return {"project": resolved}


ELSEWHERE = "This bot works elsewhere. Bring it back first."


def _terminal(profile: Path) -> dict[str, object] | str:
    try:
        text = (profile / "config.yaml").read_text("utf-8")
    except FileNotFoundError:
        return {}
    except OSError:
        return "unknown"
    if "terminal" not in text:
        return {}
    try:
        from hermes_yaml import safe_load  # pyright: ignore[reportMissingImports]  # public plugin API

        doc: object = safe_load(text)
    except Exception:  # noqa: BLE001 - an unreadable config is not this computer
        return "unknown"
    terminal = doc.get("terminal") if isinstance(doc, dict) else None  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    return terminal if isinstance(terminal, dict) else {}  # pyright: ignore[reportUnknownVariableType]


def backend_of(profile: Path) -> str:
    terminal = _terminal(profile)
    return terminal if isinstance(terminal, str) else _backend(terminal)


def _backend(terminal: dict[str, object]) -> str:
    raw = terminal.get("backend")
    return raw.strip() if isinstance(raw, str) and raw.strip() else "local"


_HERE = frozenset({"localhost", "127.0.0.1", "::1", "0.0.0.0", ""})  # noqa: S104 - compared, never bound


def on_own_computer(profile: Path, backends: frozenset[str]) -> bool:
    terminal = _terminal(profile)
    if isinstance(terminal, str):
        return False
    backend = _backend(terminal)
    if backend not in backends:
        return False
    if backend == "ssh":
        host = terminal.get("ssh_host")
        return isinstance(host, str) and host.strip().lower() not in _HERE
    if terminal.get("docker_mount_cwd_to_workspace") not in (None, False):
        return False
    volumes = terminal.get("docker_volumes")
    if volumes is None:
        return True
    if not isinstance(volumes, list):
        return False
    return all(_mounts_project(entry) for entry in volumes)  # pyright: ignore[reportUnknownVariableType]


def shell_elsewhere(profile: Path) -> bool:
    terminal = _terminal(profile)
    if isinstance(terminal, str):
        return False
    backend = _backend(terminal)
    if backend == "ssh":
        return str(terminal.get("ssh_host") or "").strip().lower() not in _HERE
    return backend != "local"


PROJECT_MOUNT = "/project"


def mounts_of(profile: Path) -> tuple[str, ...]:
    terminal = _terminal(profile)
    if isinstance(terminal, str) or str(terminal.get("backend", "")).strip() != "docker":
        return ()
    volumes = terminal.get("docker_volumes")
    if isinstance(volumes, list) and any(_mounts_project(e) for e in volumes):  # pyright: ignore[reportUnknownVariableType]
        return (PROJECT_MOUNT,)
    return ()


def _mounts_project(entry: object) -> bool:
    parts = entry.rsplit(":", 2) if isinstance(entry, str) else []
    return PROJECT_MOUNT in parts[1:]


def read_project(profile: Path) -> tuple[str | None, str | None]:
    if backend_of(profile) != "local":
        return None, None
    try:
        text = (profile / "config.yaml").read_text("utf-8")
    except OSError:
        return None, None
    try:
        from hermes_yaml import safe_load  # pyright: ignore[reportMissingImports]  # public plugin API

        doc: object = safe_load(text)
    except Exception:  # noqa: BLE001 - an unreadable config says nothing about the folder; Hermes reports the file itself
        return None, None
    terminal = doc.get("terminal") if isinstance(doc, dict) else None  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    raw = terminal.get("cwd") if isinstance(terminal, dict) else None  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    if not isinstance(raw, str) or raw.strip() in {"", ".", "auto", "cwd"}:
        return None, None
    return raw.strip(), folder_problem(raw.strip())
