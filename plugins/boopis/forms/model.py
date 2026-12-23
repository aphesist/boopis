from __future__ import annotations

import threading
from dataclasses import dataclass, field
from typing import Any, Literal

Status = Literal["open", "submitted", "cancelled", "expired"]
Origin = Literal["agent", "teammate", "plugin", "hermes", "mcp", "host"] | dict[str, Any]


@dataclass(slots=True)
class Form:
    form_id: str
    session_id: str
    kind: str
    title: str
    body: str
    schema: dict[str, Any]
    origin: Origin
    sensitive: bool
    expires_at: str
    submit: dict[str, Any] = field(default_factory=dict)
    cancel: dict[str, Any] | None = None
    effect: dict[str, Any] | None = None
    deliver: bool = False
    status: Status = "open"
    result: dict[str, Any] | None = None
    actor: str = "plugin"
    tags: dict[str, Any] = field(default_factory=dict)
    answered: threading.Event = field(default_factory=threading.Event)
    timer: threading.Timer | None = None
    about: dict[str, Any] | None = None

    def opened_payload(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "form_id": self.form_id,
            "kind": self.kind,
            "title": self.title,
            "schema": self.schema,
            "submit": self.submit,
            "sensitive": self.sensitive,
            "origin": self.origin,
            "expires_at": self.expires_at,
        }
        if self.body:
            payload["body"] = self.body
        if self.cancel is not None:
            payload["cancel"] = self.cancel
        if self.about is not None:
            payload["about"] = self.about
        return payload

    def view(self) -> dict[str, Any]:
        return {**self.opened_payload(), "status": self.status}
