#!/usr/bin/env python3
"""Compile what the engine imports in a first run, so a fresh install does not spend its first seconds on it.

    <the payload's own python> -I -B compile_first_start.py <payload> <first-start.txt>

The engine runs with PYTHONPYCACHEPREFIX, so Python never looks beside the sources: the files go to `<payload>/bytecode/`, laid
out as the cache is, and the host moves that folder into the cache when it unpacks (`src-tauri/src/runtime/bytecode.rs`). The
engine's package manager is the exception: its worker runs with -I, which ignores that variable, so its files go in `__pycache__`.
Every file is marked unchecked: the archive's modification times do not survive the unpack.

`first-start.txt` names the sources (`python/` is the standard library, `site/` the dependencies). To renew it for a new engine,
run a first run to the end on a build made without this step and list `<app data>/cache/pycache`.
"""

import py_compile
import sys
from pathlib import Path

GONE_AT_MOST = 0.1
UNCHECKED = py_compile.PycInvalidationMode.UNCHECKED_HASH


def main() -> int:
    payload, listed = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).read_text(encoding="utf-8").split()
    tag, minor = sys.implementation.cache_tag, f"python{sys.version_info.major}.{sys.version_info.minor}"
    library = next(payload.glob(f"tools/python-*/lib/{minor}"))
    folders = {"python": library, "site": payload / "venv/lib" / minor / "site-packages"}

    def one(source: Path, to: Path) -> None:
        py_compile.compile(str(source), cfile=str(to), dfile=source.relative_to(payload).as_posix(), doraise=True,
                           invalidation_mode=UNCHECKED)

    gone = 0
    for name in sorted(listed):
        head, _, rest = name.partition("/")
        source = folders[head] / rest if head in folders else payload / name
        if not source.is_file():
            gone += 1
            continue
        at = source.relative_to(payload)
        one(source, payload / "bytecode" / at.with_name(f"{at.stem}.{tag}.pyc"))
    if gone > len(listed) * GONE_AT_MOST:
        raise SystemExit(f"{gone} of the {len(listed)} modules in {sys.argv[2]} are gone: renew the list")

    workers = [*(payload / "hermes-agent/pm").glob("*.py"), *(payload / "pm-runtime").rglob("site-packages/**/*.py")]
    for source in sorted(workers):
        one(source, source.parent / "__pycache__" / f"{source.stem}.{tag}.pyc")
    print(f"compiled {len(listed) - gone} modules for the first start ({gone} gone) and {len(workers)} of the package manager's")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
