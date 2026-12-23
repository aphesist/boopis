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

    @property
    def wire(self) -> dict[str, str]:
        return {"provider": self.provider, "model": self.model}


@dataclass
class _History:
    took: deque[float] = field(default_factory=lambda: deque(maxlen=int(load()["fast"]["window"])))
    failures: int = 0
    slow_until: float = 0.0


class Speeds:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._routes: dict[tuple[str, str], _History] = {}

    def too_slow(self, provider: str, model: str) -> bool:
        with self._lock:
            h = self._routes.get((provider, model))
            return h is not None and h.slow_until > self._clock()

    def note(self, provider: str, model: str, seconds: float | None) -> None:
        fast = load()["fast"]
        with self._lock:
            h = self._routes.setdefault((provider, model), _History())
            if seconds is None:
                h.failures += 1
                if h.failures >= int(fast["failures_in_a_row"]):
                    h.slow_until = self._clock() + float(fast["slow_for_s"])
                    h.failures = 0
                return
            h.failures = 0
            h.took.append(seconds)
            if len(h.took) >= int(fast["window"]) and statistics.median(h.took) > float(fast["slow_median_s"]):
                h.slow_until = self._clock() + float(fast["slow_for_s"])
                h.took.clear()

    def clear(self) -> None:
        with self._lock:
            self._routes.clear()


def candidates(
    book: PriceBook,
    roster: Iterable[tuple[str, str]],
    provider: str,
    heavy: Callable[[str, str], bool],
    answering: str = "",
) -> list[Route]:
    from ..routes.cheapest import rank

    light = [(provider, str(m)) for m in [load()["light"].get(provider)] if isinstance(m, str) and m]
    mine = list(dict.fromkeys(r for r in light + [(p, m) for p, m in roster if p == provider] if not heavy(*r)))
    priced = rank(book, mine)["candidates"]
    if priced:
        return [Route(c["provider"], c["model"]) for c in priced]
    if mine:
        return [Route(p, m) for p, m in mine]
    return [Route(provider, answering)] if answering and not heavy(provider, answering) else []


def choose(
    book: PriceBook,
    roster: Iterable[tuple[str, str]],
    provider: str,
    speeds: Speeds,
    heavy: Callable[[str, str], bool],
    answering: str = "",
) -> Route | None:
    if not provider:
        return None
    found = candidates(book, roster, provider, heavy, answering)
    return next((r for r in found if not speeds.too_slow(r.provider, r.model)), None)


def task_for(provider: str) -> str:
    return str(load()["task_prefix"]) + "_" + re.sub(r"[^A-Za-z0-9_]", "_", provider)


class Tasks:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._routes: dict[str, tuple[str, str]] = {}

    def ensure(self, ctx: Any, route: Route) -> str | None:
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
