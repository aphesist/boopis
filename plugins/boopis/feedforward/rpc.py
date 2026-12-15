"""``plugin.boopis.feedforward.*`` (``docs/PROTOCOL.md`` section 3, capability ``feedforward``).

- ``feedforward.read {session_id?, draft_id, rev, draft, cursor, prior?, context}``: the marks of a draft (``read.py``).
  Never an error for a model failure: ``{marks: [], assumptions: [], skipped}``.
- ``feedforward.commit {session_id, draft_id, text, readings, assumptions}``: arms the session's next turn with the
  readings (``commit.py``). ``{armed}``.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

CAPABILITY = "feedforward"


def _runtime() -> Any:
    from ..hooks import runtime

    return runtime()


def env_for(rt: Any) -> Any:
    """The read's environment over the runtime: the engine's structured completion, the roster ranked by the price book,
    the provider's own auxiliary task, the ledger."""
    from ..governance.frontier import is_heavy
    from ..hermes_api import bound
    from . import route as routes
    from . import usage
    from .read import READER, Env

    def choose(provider: str) -> routes.Route | None:
        book = rt.price_book(rt.load_settings().value)
        roster = [(e.provider, e.model) for e in rt.roster.entries]
        return routes.choose(book, roster, provider, READER.speeds, is_heavy)

    return Env(
        llm=rt.reviewer(),
        route=choose,
        task=lambda r: READER.tasks.ensure(bound(), r),
        record=lambda req, r, use, took: usage.record(rt, req, r, use, took),
        stopped=lambda req, r: usage.stopped(rt, req, r),
    )


def feedforward_read(params: Mapping[str, Any], *, session_id: str | None = None, **_: Any) -> dict[str, Any]:
    from .read import READER, parse_request

    req = parse_request(params, session_id)
    return READER.read(req, env_for(_runtime()))


def feedforward_commit(params: Mapping[str, Any], *, session_id: str | None = None, **_: Any) -> dict[str, Any]:
    from .commit import commit

    return commit(_runtime(), params, session_id)


HANDLERS = {
    "feedforward.read": feedforward_read,
    "feedforward.commit": feedforward_commit,
}
