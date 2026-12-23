from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, cast

_HERE = Path(__file__).resolve().parent


@lru_cache(maxsize=1)
def load() -> dict[str, Any]:
    return cast("dict[str, Any]", json.loads((_HERE / "feedforward.json").read_text(encoding="utf-8")))


@lru_cache(maxsize=1)
def instructions() -> str:
    return (_HERE / "reader.md").read_text(encoding="utf-8").strip()
