"""``plugin.boopis.control.*``: the host's half of a take over (``control/__init__.py``).

``control.set``    ``{name, held, ttl_s?}``: hold the bot (``held: true``, renewed by asking again before ``ttl_s``
                   runs out, 45 s by default) or let it go on (``held: false``); answers the state
``control.state``  ``{name}``: ``{held, since?, until?}``
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any

from ..bots import homes
from ..errors import InvalidParamsError
from . import MAX_TTL_S, MIN_TTL_S, TTL_S, Hold, read, write

Handler = Callable[..., Any]


def _view(hold: Hold | None) -> dict[str, Any]:
    if hold is None:
        return {"held": False}
    return {"held": True, "since": hold.since, "until": None if hold.unreadable else hold.until}


def _home(params: Mapping[str, Any]) -> Any:
    name = homes.check_name(params.get("name"))
    return homes.profile_dir(homes.default_root(), name)


def control_set(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    held = params.get("held")
    if not isinstance(held, bool):
        raise InvalidParamsError("held is true or false", data={"found": repr(held)})
    ttl = params.get("ttl_s", TTL_S)
    if isinstance(ttl, bool) or not isinstance(ttl, (int, float)) or not MIN_TTL_S <= ttl <= MAX_TTL_S:
        raise InvalidParamsError(f"ttl_s is {MIN_TTL_S:g} to {MAX_TTL_S:g} seconds", data={"found": repr(ttl)})
    return _view(write(_home(params), held, float(ttl)))


def control_state(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    return _view(read(_home(params)))


HANDLERS: dict[str, Handler] = {"control.set": control_set, "control.state": control_state}
