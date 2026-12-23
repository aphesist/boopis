from __future__ import annotations

import glob
import os
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from ..util.roots import vet_runtime_roots

MAX_SHEBANG_DEPTH = 4
_PREFIX_MARKERS = (
    "pyvenv.cfg",
    "lib/python*",
    "lib64/python*",
    "lib/node_modules",
    "lib/rustlib",
    "lib/ruby",
    "lib/modules",
)
_SYSTEM_ROOTS = ("/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32", "/System")
_PROXY_HOMES = {"rustup": ("RUSTUP_HOME", ".rustup")}


@dataclass(frozen=True, slots=True)
class Toolchain:
    roots: list[str] = field(default_factory=list)
    env: dict[str, str] = field(default_factory=dict)
    program: str | None = None
    caches: tuple[str, ...] = ()
    links: tuple[tuple[str, str], ...] = ()


def _is_system_path(path: str) -> bool:
    return any(path == root or path.startswith(root + os.sep) for root in _SYSTEM_ROOTS)


def resolve_program(argv0: str, path: str, cwd: str) -> str | None:
    if not argv0 or "\0" in argv0:
        return None
    if os.sep in argv0:
        candidate = argv0 if os.path.isabs(argv0) else os.path.join(cwd, argv0)
        return candidate if _runnable(candidate) else None
    for entry in path.split(os.pathsep):
        if not entry or not os.path.isabs(entry):
            continue
        candidate = os.path.join(entry, argv0)
        if _runnable(candidate):
            return candidate
    return None


def _runnable(path: str) -> bool:
    return os.path.isfile(path) and os.access(path, os.X_OK)


def _shebang(path: str) -> list[str]:
    try:
        with open(path, "rb") as handle:
            head = handle.read(256)
    except OSError:
        return []
    if not head.startswith(b"#!"):
        return []
    line = head[2:].split(b"\n", 1)[0].decode("utf-8", errors="replace").split()
    if line and os.path.basename(line[0]) == "env":
        rest = [w for w in line[1:] if not w.startswith("-") and "=" not in w]
        return rest[:1]
    return line[:1]


def _prefix_of(bin_dir: str) -> str | None:
    if os.path.basename(bin_dir) not in ("bin", "Scripts"):
        return None
    parent = os.path.dirname(bin_dir)
    if any(glob.glob(os.path.join(parent, marker)) for marker in _PREFIX_MARKERS):
        return parent
    return None


def _npm_package_of(real: str) -> str | None:
    parts = real.split(os.sep)
    for i in range(len(parts) - 2, 0, -1):
        if parts[i] == "node_modules":
            depth = 2 if parts[i + 1].startswith("@") else 1
            if i + depth < len(parts) - 1:
                return os.sep.join(parts[: i + 1 + depth])
            return None
    return None


def _candidates_of(path: str) -> list[str]:
    out: list[str] = []
    real = os.path.realpath(path)
    out.append(os.path.dirname(real))
    package = _npm_package_of(real)
    if package is not None:
        out.append(package)
    for variant in (path, real):
        prefix = _prefix_of(os.path.dirname(variant))
        if prefix is not None:
            out.append(prefix)
    return out


def toolchain_for(argv: Sequence[str], env: Mapping[str, str], cwd: str, scratch: str = "") -> Toolchain:
    path = env.get("PATH", "")
    program = resolve_program(argv[0], path, cwd) if argv else None
    names: set[str] = set()
    candidates: list[str] = []
    extra_env: dict[str, str] = {}
    if program is None:
        return _with_caches(Toolchain(), names, cwd, scratch)
    queue = [program]
    seen: set[str] = set()
    depth = 0
    while queue and depth <= MAX_SHEBANG_DEPTH:
        depth += 1
        following: list[str] = []
        for current in queue:
            real = os.path.realpath(current)
            if real in seen:
                continue
            seen.add(real)
            names.update((os.path.basename(current), os.path.basename(real)))
            candidates += _candidates_of(current)
            proxy = _PROXY_HOMES.get(os.path.basename(real))
            if proxy is not None:
                var, default = proxy
                home = env.get(var) or os.path.join(os.path.expanduser("~"), default)
                if os.path.isdir(home):
                    candidates.append(home)
                    extra_env[var] = os.path.realpath(home)
            for word in _shebang(real):
                interp = resolve_program(word, path, cwd)
                if interp is not None:
                    following.append(interp)
        queue = following
    wanted = [c for c in candidates if not _is_system_path(os.path.realpath(c))]
    return _with_caches(Toolchain(vet_runtime_roots(wanted, cwd=cwd), extra_env, program), names, cwd, scratch)


@dataclass(frozen=True, slots=True)
class _Cache:
    mounts: list[str] = field(default_factory=list)
    env: dict[str, str] = field(default_factory=dict)
    links: list[tuple[str, str]] = field(default_factory=list)


def _home() -> str:
    return os.path.expanduser("~")


def _children(directory: str, depth: int) -> list[str]:
    try:
        found = sorted(os.listdir(directory))
    except OSError:
        return []
    if depth <= 1:
        return found
    out: list[str] = []
    for name in found:
        sub = os.path.join(directory, name)
        if os.path.isdir(sub) and not os.path.islink(sub):
            out += [os.path.join(name, child) for child in _children(sub, depth - 1)]
    return out


def _cargo(scratch: str) -> _Cache:
    home = os.environ.get("CARGO_HOME") or os.path.join(_home(), ".cargo")
    plan = _Cache()
    if not scratch:
        return plan
    cargo_home = os.path.join(scratch, "cargo-home")
    for sub, depth in (
        ("registry/index", 1),
        ("registry/cache", 1),
        ("registry/src", 2),
        ("git/db", 1),
        ("git/checkouts", 2),
    ):
        real = os.path.join(home, *sub.split("/"))
        if not os.path.isdir(real):
            continue
        plan.mounts.append(real)
        plan.links.extend(
            (os.path.join(cargo_home, *sub.split("/"), c), os.path.join(real, c)) for c in _children(real, depth)
        )
    if plan.mounts:
        plan.env.update({"CARGO_HOME": cargo_home, "CARGO_NET_OFFLINE": "true"})
    return plan


def _npm(_scratch: str) -> _Cache:
    cache = os.environ.get("npm_config_cache") or os.path.join(_home(), ".npm")  # noqa: SIM112 - npm's own spelling
    real = os.path.join(cache, "_cacache")
    if not os.path.isdir(real):
        return _Cache()
    return _Cache(
        [real],
        {
            "npm_config_cache": cache,
            "npm_config_offline": "true",
            "npm_config_logs_max": "0",
            "npm_config_update_notifier": "false",
            "npm_config_fund": "false",
            "npm_config_audit": "false",
        },
    )


def _pnpm(_scratch: str) -> _Cache:
    data = os.environ.get("XDG_DATA_HOME") or os.path.join(_home(), ".local", "share")
    for store in (
        os.environ.get("npm_config_store_dir", ""),  # noqa: SIM112
        os.path.join(data, "pnpm", "store"),
        os.path.join(_home(), "Library", "pnpm", "store"),
    ):
        if store and os.path.isdir(store):
            return _Cache([store], {"npm_config_store_dir": store, "npm_config_offline": "true"})
    return _Cache()


def _go(_scratch: str) -> _Cache:
    gopath = (os.environ.get("GOPATH") or os.path.join(_home(), "go")).split(os.pathsep)[0]
    mod = os.environ.get("GOMODCACHE") or os.path.join(gopath, "pkg", "mod")
    if not os.path.isdir(mod):
        return _Cache()
    return _Cache([mod], {"GOMODCACHE": mod, "GOPROXY": "off", "GOTOOLCHAIN": "local"})


_CACHES = {
    "cargo": (("cargo", "rustc", "rustup"), ("Cargo.toml",), _cargo),
    "npm": (("npm", "npx"), ("package-lock.json",), _npm),
    "pnpm": (("pnpm", "pnpx"), ("pnpm-lock.yaml",), _pnpm),
    "go": (("go",), ("go.mod",), _go),
}


def _with_caches(base: Toolchain, names: set[str], cwd: str, scratch: str) -> Toolchain:
    roots = list(base.roots)
    env = dict(base.env)
    links: list[tuple[str, str]] = []
    caches: list[str] = []
    for programs, markers, plan in _CACHES.values():
        if not (names.intersection(programs) or any(Path(cwd, m).is_file() for m in markers)):
            continue
        found = plan(scratch)
        mounted = vet_runtime_roots(found.mounts, cwd=cwd)
        if not mounted:
            continue
        keep = {os.path.realpath(m) for m in mounted}
        caches += [m for m in mounted if m not in caches]
        env.update(found.env)
        links += [(d, t) for d, t in found.links if any(os.path.realpath(t).startswith(k + os.sep) for k in keep)]
    return Toolchain(roots, env, base.program, tuple(caches), tuple(links))
