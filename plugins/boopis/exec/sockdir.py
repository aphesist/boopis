from __future__ import annotations

import atexit
import contextlib
import os
import secrets
import shutil
import stat
import sys
import threading
from collections.abc import Mapping
from pathlib import Path

from ..errors import SandboxUnavailableError

SOCKET_NAME = "channel.sock"
SUN_PATH_MAX = 103 if sys.platform == "darwin" else 107
NAME_HEX = 16
FALLBACK_PARENT = "/tmp"  # noqa: S108

_lock = threading.Lock()
_root: Path | None = None


def private_dir(path: Path) -> bool:
    try:
        st = os.lstat(path)
    except OSError:
        return False
    return stat.S_ISDIR(st.st_mode) and st.st_uid == os.getuid() and st.st_mode & 0o077 == 0


def longest_path(root: Path) -> int:
    return len(os.fsencode(str(root / ("0" * NAME_HEX) / SOCKET_NAME)))


def _runtime_root(environ: Mapping[str, str]) -> Path | None:
    base = environ.get("XDG_RUNTIME_DIR", "")
    if not base or not os.path.isabs(base) or not private_dir(Path(base)):
        return None
    root = Path(base) / "boopis"
    with contextlib.suppress(FileExistsError, OSError):
        os.mkdir(root, 0o700)
    if not private_dir(root) or longest_path(root) > SUN_PATH_MAX:
        return None
    return root


def _fallback_root(parent: str = FALLBACK_PARENT) -> Path:
    for _ in range(8):
        root = Path(parent) / f"hx-{os.getuid()}-{secrets.token_hex(4)}"
        try:
            os.mkdir(root, 0o700)
            os.chmod(root, 0o700)
        except FileExistsError:
            continue
        except OSError as exc:
            raise SandboxUnavailableError(f"no private folder for the kernel's channel: {exc}") from exc
        if not private_dir(root):
            raise SandboxUnavailableError(f"the kernel's channel folder {root} is not private to this user")
        atexit.register(shutil.rmtree, root, True)
        return root
    raise SandboxUnavailableError(f"no private folder for the kernel's channel could be made in {parent}")


def root() -> Path:
    global _root
    with _lock:
        if _root is None or not private_dir(_root):
            _root = _runtime_root(os.environ) or _fallback_root()
        return _root


def new_channel_dir() -> Path:
    base = root()
    if longest_path(base) > SUN_PATH_MAX:
        raise SandboxUnavailableError(
            f"the kernel's channel socket under {base} would be {longest_path(base)} bytes, "
            "more than a socket path holds"
        )
    for _ in range(8):
        path = base / secrets.token_hex(NAME_HEX // 2)
        try:
            os.mkdir(path, 0o700)
            os.chmod(path, 0o700)
        except FileExistsError:
            continue
        except OSError as exc:
            raise SandboxUnavailableError(f"no folder for the kernel's channel: {exc}") from exc
        return path
    raise SandboxUnavailableError(f"no folder for the kernel's channel could be made in {base}")


def forget() -> None:
    global _root
    with _lock:
        _root = None
