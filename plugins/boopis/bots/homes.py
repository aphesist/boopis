from __future__ import annotations

import re
from pathlib import Path

from ..errors import InvalidParamsError
from .errors import BotNotFoundError, BotRefusedError

PROFILE_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
ARCHIVE_PREFIX = "archived--"
IDENTITY = ("config.yaml", ".env", "SOUL.md", "profile.yaml", "auth.json", "state.db")


def default_root() -> Path:
    from hermes_constants import get_default_hermes_root  # pyright: ignore[reportMissingImports]

    return Path(get_default_hermes_root())


def check_name(name: object) -> str:
    if not isinstance(name, str) or not PROFILE_ID_RE.match(name):
        raise InvalidParamsError(
            "a teammate's name is lower case letters, digits, '-' and '_', 64 at most, not starting with '-' or '_'",
            data={"found": repr(name)},
        )
    if name == "default":
        raise BotRefusedError("the default profile is your own home, not a teammate")
    return name


def is_archived_name(name: str) -> bool:
    return name.startswith(ARCHIVE_PREFIX)


def profiles_dir(root: Path) -> Path:
    return root / "profiles"


def profile_dir(root: Path, name: str) -> Path:
    check_name(name)
    parent = profiles_dir(root)
    path = parent / name
    if path.is_symlink() or not path.is_dir() or path.resolve().parent != parent.resolve():
        raise BotNotFoundError(f"there is no profile called {name}")
    return path


def exists(root: Path, name: str) -> bool:
    return (profiles_dir(root) / name).exists() or (profiles_dir(root) / name).is_symlink()


def named_profiles(root: Path) -> list[Path]:
    parent = profiles_dir(root)
    if not parent.is_dir():
        return []
    found: list[Path] = []
    for path in sorted(parent.iterdir(), key=lambda p: p.name):
        if path.is_symlink() or not path.is_dir() or not PROFILE_ID_RE.match(path.name) or path.name == "default":
            continue
        if any((path / marker).exists() for marker in IDENTITY):
            found.append(path)
    return found


def archive_name(root: Path, name: str) -> str:
    room = 64 - len(ARCHIVE_PREFIX)
    base = ARCHIVE_PREFIX + name[:room]
    candidate, n = base, 2
    while exists(root, candidate):
        suffix = f"-{n}"
        candidate = ARCHIVE_PREFIX + name[: room - len(suffix)] + suffix
        n += 1
    return candidate
