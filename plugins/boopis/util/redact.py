from __future__ import annotations

from collections.abc import Sequence

from ..errors import BoopisError
from ..hx import HxClient
from ..hx.types import RedactRequest, RedactResponse

TIMEOUT_S = 10.0


def redact_text(client: HxClient, text: str) -> str:
    if not text:
        return text
    reply = client.request("redact.apply", RedactRequest(text=text).to_wire(), timeout=TIMEOUT_S)
    return RedactResponse.from_wire(reply).text


def redact_all(client: HxClient, texts: Sequence[str]) -> list[str]:
    return [redact_text(client, t) for t in texts]


WITHHELD = "[withheld: redaction failed]"


def redact_or_withhold(client: HxClient | None, text: str) -> str:
    if not text:
        return text
    if client is None:
        return WITHHELD
    try:
        return redact_text(client, text)
    except BoopisError:
        return WITHHELD
