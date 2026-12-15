"""The cheapest connected model (``docs/specs/rules-engine.md`` section 7.3, ``docs/specs/feedforward.md`` section 6.1):
of the models the owner can use now (the roster the host sends, ``dispatch.roster``), each priced in the price book, the
one with the lowest cost of a standard check (``2,000 x input + 200 x output`` tokens, the rules tables'
``reviewer.check_tokens``). A tie goes to the model listed first. A model with no price is never ranked (never guessed,
STANDARDS rule 4): the owner may still pick it by hand.

One implementation (STANDARDS section 9): the rules reviewer's ``rules.reviewer.rank`` and the feedforward reader's
route (``feedforward/route.py``) both rank here."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from ..ledger import PriceBook


def standard_check() -> Mapping[str, Any]:
    """The tokens of one standard check, from the rules tables (data, not a constant)."""
    from ..rules.data import load

    return load().reviewer["check_tokens"]


def estimate(book: PriceBook, provider: str, model: str, check: Mapping[str, Any] | None = None) -> float | None:
    """USD for one standard check on this model, None when it has no price."""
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
    """``{candidates: [{provider, model, estimate_usd}] cheapest first, unpriced: [{provider, model}]}``."""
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
