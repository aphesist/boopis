"""Which model reads a draft (``docs/specs/feedforward.md`` section 6.1): the cheapest fast model of the provider the
message goes to.

- **Candidates:** the roster the desktop sends (``dispatch.roster``) filtered to the answering provider, never a heavy
  model (ADR-0037), ranked by ``routes.cheapest`` (the reviewer's chooser: one implementation); an unpriced model is
  never ranked. Another provider is never borrowed.
- **Fast:** each route's latency over its last reads (``fast.window``). A route whose median is over
  ``fast.slow_median_s``, or that timed out ``fast.timeouts_in_a_row`` times in a row, is too slow for
  ``fast.slow_for_s`` and the next cheapest is tried. A route with no history is tried.
- **Routing:** the engine routes a plugin's call through an auxiliary task it registered itself (``_check_task``: no
  trust flag). One task per provider, ``<task_prefix>_<provider>``, registered (again, when the choice changes) with the
  chosen route as its defaults, so no host has to write the route into the profile. A route the owner pinned in
  ``auxiliary.<task>`` wins over the defaults; the reader then sees another model answer and fails quietly.
"""

from __future__ import annotations

import re
import statistics
import threading
import time
from collections import deque
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from typing import Any

from ..ledger import PriceBook
from .data import load


@dataclass(frozen=True, slots=True)
class Route:
    provider: str
    model: str
    estimate_usd: float

    @property
    def wire(self) -> dict[str, str]:
        return {"provider": self.provider, "model": self.model}


@dataclass
class _History:
    took: deque[float] = field(default_factory=lambda: deque(maxlen=int(load()["fast"]["window"])))
    timeouts: int = 0
    slow_until: float = 0.0


class Speeds:
    """How fast each route has answered in this process (memory only)."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._routes: dict[tuple[str, str], _History] = {}

    def too_slow(self, provider: str, model: str) -> bool:
        with self._lock:
            h = self._routes.get((provider, model))
            return h is not None and h.slow_until > self._clock()

    def note(self, provider: str, model: str, seconds: float | None) -> None:
        """One read's time; ``None`` for a timeout."""
        fast = load()["fast"]
        with self._lock:
            h = self._routes.setdefault((provider, model), _History())
            if seconds is None:
                h.timeouts += 1
                if h.timeouts >= int(fast["timeouts_in_a_row"]):
                    h.slow_until = self._clock() + float(fast["slow_for_s"])
                    h.timeouts = 0
                return
            h.timeouts = 0
            h.took.append(seconds)
            if len(h.took) >= int(fast["window"]) and statistics.median(h.took) > float(fast["slow_median_s"]):
                h.slow_until = self._clock() + float(fast["slow_for_s"])
                h.took.clear()

    def clear(self) -> None:
        with self._lock:
            self._routes.clear()


def candidates(
    book: PriceBook, roster: Iterable[tuple[str, str]], provider: str, heavy: Callable[[str, str], bool]
) -> list[Route]:
    """The provider's priced, non-heavy models, cheapest first."""
    from ..routes.cheapest import rank

    mine = [(p, m) for p, m in roster if p == provider and not heavy(p, m)]
    return [Route(c["provider"], c["model"], float(c["estimate_usd"])) for c in rank(book, mine)["candidates"]]


def choose(
    book: PriceBook,
    roster: Iterable[tuple[str, str]],
    provider: str,
    speeds: Speeds,
    heavy: Callable[[str, str], bool],
) -> Route | None:
    """The reader for ``provider``: its cheapest model that is not too slow, or None (no reader: quiet)."""
    if not provider:
        return None
    return next(
        (r for r in candidates(book, roster, provider, heavy) if not speeds.too_slow(r.provider, r.model)), None
    )


def task_for(provider: str) -> str:
    """The auxiliary task this provider's reads go through (a task key is letters, digits and underscores only)."""
    return str(load()["task_prefix"]) + "_" + re.sub(r"[^A-Za-z0-9_]", "_", provider)


class Tasks:
    """Registers each provider's task with the route chosen for it, once per change."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._routes: dict[str, tuple[str, str]] = {}

    def ensure(self, ctx: Any, route: Route) -> str | None:
        """The task to call for ``route``, or None when the engine has no way to register one."""
        register = getattr(ctx, "register_auxiliary_task", None)
        if not callable(register):
            return None
        task = task_for(route.provider)
        with self._lock:
            if self._routes.get(task) == (route.provider, route.model):
                return task
            register(
                task,
                display_name="boopis draft reader (" + route.provider + ")",
                description="Reads a draft before it is sent, to ask now what it would ask later (boopis).",
                defaults={"provider": route.provider, "model": route.model, "timeout": float(load()["timeout_s"])},
            )
            self._routes[task] = (route.provider, route.model)
        return task

    def clear(self) -> None:
        with self._lock:
            self._routes.clear()
