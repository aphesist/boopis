from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from typing import Any

PLUGIN_EXCLUDED = ("plugin_hash",)
HOST_EXCLUDED = ("plan_hash", "sessions_open")


def canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def digest(value: Any, *, without: tuple[str, ...] = ()) -> str:
    body = {k: v for k, v in dict(value).items() if k not in without} if isinstance(value, Mapping) else value
    return hashlib.sha256(canonical(body).encode("utf-8")).hexdigest()


def plugin_hash(plan: Mapping[str, Any]) -> str:
    return digest(plan, without=PLUGIN_EXCLUDED)


def host_plan_hash(plan: Mapping[str, Any]) -> str:
    return digest(plan, without=HOST_EXCLUDED)
