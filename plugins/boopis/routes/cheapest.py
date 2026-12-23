from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from ..ledger import PriceBook


def standard_check() -> Mapping[str, Any]:
    from ..rules.data import load

    return load().reviewer["check_tokens"]


def estimate(book: PriceBook, provider: str, model: str, check: Mapping[str, Any] | None = None) -> float | None:
    tokens = check or standard_check()
    ref = book.resolve(provider, model)
    if ref is None:
        return None
    price = book.table.entries.get(ref)
    if price is None:
        return None
    rates = price.rates_for(int(tokens["input"]))
    return (int(tokens["input"]) * rates.input + int(tokens["output"]) * rates.output) / 1_000_000


def rank(book: PriceBook, models: Iterable[tuple[str, str]], check: Mapping[str, Any] | None = None) -> dict[str, Any]:
    tokens = check or standard_check()
    priced: list[tuple[float, int, str, str]] = []
    unpriced: list[Mapping[str, str]] = []
    for i, (provider, model) in enumerate(dict.fromkeys(models)):
        cost = estimate(book, provider, model, tokens)
        if cost is None:
            unpriced.append({"provider": provider, "model": model})
        else:
            priced.append((cost, i, provider, model))
    priced.sort(key=lambda row: (row[0], row[1]))
    return {
        "candidates": [{"provider": p, "model": m, "estimate_usd": round(c, 8)} for c, _, p, m in priced],
        "unpriced": unpriced,
    }
