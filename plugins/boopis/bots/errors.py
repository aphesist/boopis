from __future__ import annotations

from ..errors import BoopisError


class BotNotFoundError(BoopisError):
    code = "hx.bots.not_found"


class BotExistsError(BoopisError):
    code = "hx.bots.exists"


class BotRefusedError(BoopisError):
    code = "hx.bots.refused"


class HermesCliError(BoopisError):
    code = "hx.bots.engine_failed"
