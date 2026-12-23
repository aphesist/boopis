from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any


class BoopisError(Exception):
    code: str = "hx.internal_error"

    def __init__(self, message: str, *, data: Mapping[str, Any] | None = None) -> None:
        super().__init__(f"{self.code}: {message}")
        self.message = message
        self.data: dict[str, Any] = dict(data or {})


class OwnerGrantRequiredError(BoopisError):
    code = "hx.host.owner_grant_required"


class ConfigError(BoopisError):
    code = "hx.config.invalid"


class HxUnavailableError(BoopisError):
    code = "hx.process.unavailable"


class HxTimeoutError(BoopisError):
    code = "hx.process.timeout"


class HxCallError(BoopisError):
    def __init__(self, code: str, message: str, *, data: Mapping[str, Any] | None = None) -> None:
        self.code = code
        super().__init__(message, data=data)


class KernelDeadError(BoopisError):
    code = "hx.kernel.dead"


class SandboxUnavailableError(BoopisError):
    code = "hx.sandbox.unavailable"


class PricesError(BoopisError):
    code = "hx.prices.unavailable"


class PricesDisabledError(BoopisError):
    code = "hx.prices.disabled"


class InvalidParamsError(BoopisError):
    code = "hx.invalid_params"


class PolicyError(BoopisError):
    code = "hx.policy.denied"


class ModeLockedError(BoopisError):
    code = "hx.mode.locked"


class LedgerError(BoopisError):
    code = "hx.ledger.unavailable"


class ChainBrokenError(LedgerError):
    code = "hx.ledger.chain_broken"


class InvalidTransitionError(LedgerError):
    code = "hx.ledger.invalid_transition"


_CODE = re.compile(r"\bhx(?:\.[a-z_]+)+")


def parse_code(detail: str) -> str | None:
    found = _CODE.search(detail)
    return found.group(0) if found else None
