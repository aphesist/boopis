from __future__ import annotations

import hashlib
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from .._vendor.contraprova.events import canonical_json
from .._vendor.contraprova.interfaces import ModelRef
from .._vendor.contraprova.pricing import Price, PriceTable, price_table_from_models_dev, request_cost_detail
from ..config.model import Settings
from .catalogue import Catalogue

BUILTIN_ALIASES: Mapping[str, str] = {
    "openai-api": "openai",
    "gemini": "google",
    "google-gemini": "google",
    "google-ai-studio": "google",
    "vertex": "google-vertex",
    "vertex-ai": "google-vertex",
    "claude-subscription-directsdk-experimental": "anthropic",
}


@dataclass(frozen=True, slots=True)
class PriceBook:
    table: PriceTable
    version: str
    aliases: Mapping[str, str] = field(default_factory=dict)

    def resolve(self, provider: str, model: str) -> ModelRef | None:
        entries = self.table.entries
        candidates = [provider, self.aliases.get(provider, ""), BUILTIN_ALIASES.get(provider, "")]
        from ..governance.frontier import resolve_alias

        for wanted in dict.fromkeys((model, resolve_alias(provider, model))):
            for name in candidates:
                if name and ModelRef(name, wanted) in entries:
                    return ModelRef(name, wanted)
            matches = [ref for ref in entries if ref.id == wanted]
            if len(matches) == 1:
                return matches[0]
        return None

    def has(self, provider: str, model: str) -> bool:
        return self.resolve(provider, model) is not None


def build_book(settings: Settings, catalogue: Catalogue | None = None) -> PriceBook:
    overrides = {k: dict(v) for k, v in settings.prices.overrides.items()}
    entries: dict[ModelRef, Price] = {}
    if catalogue is not None:
        entries.update(price_table_from_models_dev(catalogue.data, "catalogue").entries)
    for key, rates in overrides.items():
        entries[ModelRef.parse(key)] = Price(
            input=rates["input"],
            output=rates["output"],
            cache_read=rates.get("cache_read"),
            cache_write_5m=rates.get("cache_write_5m"),
            cache_write_1h=rates.get("cache_write_1h"),
            reasoning=rates.get("reasoning"),
        )
    over_hash = hashlib.sha256(canonical_json(overrides).encode("utf-8")).hexdigest()[:12]
    if catalogue is not None:
        version = f"models-dev-{catalogue.digest[:12]}" + (f"+overrides-{over_hash[:8]}" if overrides else "")
    else:
        version = f"settings-{over_hash}"
    return PriceBook(PriceTable(version, entries), version, dict(settings.prices.aliases))


@dataclass(frozen=True, slots=True)
class Costs:
    billed_usd: float | None
    api_equivalent_usd: float | None
    unpriced: tuple[str, ...]
    billed_unpriced: tuple[str, ...] = ()


def project_costs(records: Iterable[Mapping[str, Any]], book: PriceBook, subscription: Collection[str]) -> Costs:
    billed = api = 0.0
    missing: set[str] = set()
    billed_missing: set[str] = set()
    for record in records:
        provider, model = str(record.get("provider", "")), str(record.get("model", ""))
        covered = provider in subscription
        ref = book.resolve(provider, model)
        if ref is None:
            name = f"{provider or '?'}/{model or '?'}"
            missing.add(name)
            if not covered:
                billed_missing.add(name)
            continue
        priced = {**record, "provider": ref.provider, "model": ref.id}
        if covered:
            priced["subscription"] = True
        cost = request_cost_detail(priced, book.table, "auto")
        billed += cost.usd
        api += cost.api_equivalent_usd
    return Costs(
        None if billed_missing else billed,
        None if missing else api,
        tuple(sorted(missing)),
        tuple(sorted(billed_missing)),
    )
