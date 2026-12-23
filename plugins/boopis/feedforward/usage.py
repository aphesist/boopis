from __future__ import annotations

import threading
import time
from typing import TYPE_CHECKING, Any

from ..ledger import SessionLedger, project_costs, usage_event_payload
from .read import Request, usage_counts
from .route import Route

if TYPE_CHECKING:
    from ..session import Runtime

_ASIDE_LOCK = threading.Lock()
_ASIDE: dict[str, SessionLedger] = {}


def aside_id(now: float | None = None) -> str:
    return "aside-" + time.strftime("%Y-%m", time.gmtime(now if now is not None else time.time()))


def aside_ledger(rt: Runtime, now: float | None = None) -> SessionLedger:
    from ..hermes_api import hermes_version
    from ..version import PLUGIN_VERSION

    sid = aside_id(now)
    path = rt.ledger_path(sid)
    with _ASIDE_LOCK:
        ledger = _ASIDE.get(str(path))
        if ledger is None:
            ledger = SessionLedger(path, None, rt.redact)
            _ASIDE[str(path)] = ledger
            if not any(e["type"] == "session.opened" for e in ledger.read()):
                ledger.append(
                    "session.opened",
                    "plugin",
                    {
                        "session_id": sid,
                        "mode": "ungoverned",
                        "cwd": "",
                        "hermes_version": hermes_version(),
                        "plugin_version": PLUGIN_VERSION,
                        "purpose": "feedforward",
                    },
                )
    return ledger


def record(rt: Runtime, req: Request, route: Route, usage: Any, took_s: float) -> None:
    counts = usage_counts(usage)
    if counts is None:
        return
    settings = rt.load_settings().value
    payload = usage_event_payload(
        counts,
        model=route.model,
        provider=route.provider,
        api_duration_s=took_s,
        subscription=route.provider in settings.subscription_providers,
    )
    if payload is None:
        return
    payload |= {"role": "auxiliary", "purpose": "feedforward", "draft_id": req.draft_id, "rev": req.rev}
    state = rt.state(req.session_id) if req.session_id else None
    if state is None or not state.locked:
        aside_ledger(rt).append("usage.recorded", "plugin", payload)
        return
    rt.ledger(state).append("usage.recorded", "plugin", payload)
    if state.book is None:
        return
    costs = project_costs([payload], state.book, state.settings.subscription_providers)
    with state.lock:
        if costs.billed_usd is None:
            state.unpriced.update(costs.billed_unpriced)
        else:
            state.spend_usd += costs.billed_usd


def stopped(rt: Runtime, req: Request, route: Route) -> bool:
    from .. import budget

    if not req.session_id:
        return False
    state = rt.state(req.session_id)
    if not state.locked:
        return False
    return budget.cap_block(state, route.provider, route.model) is not None


def clear() -> None:
    with _ASIDE_LOCK:
        _ASIDE.clear()
