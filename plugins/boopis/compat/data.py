from __future__ import annotations

import json
from collections.abc import Mapping
from functools import cache
from pathlib import Path
from typing import Any, cast

_DIR = Path(__file__).with_name("data")


@cache
def table(name: str) -> Mapping[str, Any]:
    return cast("Mapping[str, Any]", json.loads((_DIR / f"{name}.json").read_text(encoding="utf-8")))


def limit(key: str) -> Any:
    return table("limits")[key]


def hook_timeout_s(event: str) -> float:
    timeouts = cast("Mapping[str, float]", limit("hook_timeout_s"))
    return float(timeouts.get(event, timeouts["default"]))
