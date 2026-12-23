from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from functools import lru_cache
from pathlib import Path
from typing import Any

from .._vendor.contraprova.interfaces import ModelRef, Tier, TierLadder
from .frontier import ladder_refusals

UNNAMED_PROVIDERS = frozenset({"custom", "auto"})


_CLAUDE_MODELS = Path(__file__).resolve().parent.parent / "data" / "claude-models.json"


@lru_cache(maxsize=1)
def default_ladder() -> TierLadder:
    row = json.loads(_CLAUDE_MODELS.read_text(encoding="utf-8"))["api_key_default"]
    return TierLadder((Tier(str(row["tier"]), ModelRef("anthropic", str(row["model"]))),))


def resolve_ladder(configured: Mapping[str, Any] | None) -> TierLadder:
    if configured is None:
        return default_ladder()
    return TierLadder.from_dict(configured)  # type: ignore[no-any-return]


def ladder_problems(
    ladder: TierLadder, provider_known: Callable[[str], bool], start_tier: str | None = None
) -> list[str]:
    problems: list[str] = ladder_refusals(ladder.tiers)
    for tier in ladder.tiers:
        provider = tier.model.provider
        if provider in UNNAMED_PROVIDERS:
            problems.append(
                f"tier {tier.name!r} names the provider {provider!r}; a tier needs a named provider "
                "(a `providers:` entry in the configuration, or a built-in provider such as anthropic)"
            )
        elif not provider_known(provider):
            problems.append(f"tier {tier.name!r} names the provider {provider!r}, which is not configured")
    if start_tier is not None and start_tier not in ladder.names:
        problems.append(f"start_tier {start_tier!r} is not a tier of the ladder (tiers: {', '.join(ladder.names)})")
    return problems


def start_index(ladder: TierLadder, start_tier: str | None) -> int:
    return ladder.index(start_tier) if start_tier else 0


def max_attempts(ladder: TierLadder, first: int = 0) -> int:
    tiers = ladder.tiers[first:]
    return sum(1 + t.retries for t in tiers) + (len(tiers) if ladder.same_tier_scope_retry else 0)


def tier_views(ladder: TierLadder) -> list[dict[str, Any]]:
    return [
        {
            "name": t.name,
            "model": {"provider": t.model.provider, "id": t.model.id},
            "effort": t.effort.value,
            "max_tokens": t.max_tokens,
            "retries": t.retries,
        }
        for t in ladder.tiers
    ]
