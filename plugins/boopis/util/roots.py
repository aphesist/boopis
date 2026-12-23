from __future__ import annotations

import os
from collections.abc import Iterable


def vet_runtime_roots(candidates: Iterable[str], *, cwd: str) -> list[str]:
    home = os.path.realpath(os.path.expanduser("~"))
    work = os.path.realpath(cwd)
    found: list[str] = []
    for raw in candidates:
        real = os.path.realpath(raw) if raw else ""
        if not real or not os.path.isdir(real) or real in found or real == os.sep:
            continue
        if real == home or home.startswith(real + os.sep):
            continue
        if real == work or real.startswith(work + os.sep) or work.startswith(real + os.sep):
            continue
        found.append(real)
    return found
