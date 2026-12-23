from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from .mod_events import ModEvents
from .session_events import SessionEvents
from .tool_events import ToolEvents


class Bridge(ToolEvents, SessionEvents, ModEvents):
    def run_tool_event(
        self, phase: str, session_id: str, tool_name: str, args: Mapping[str, Any], **kw: Any
    ) -> dict[str, Any] | str | None:
        if phase == "pre":
            first = self.pre_tool_call(tool_name, args, session_id=session_id, **kw)
            return (
                first if first is not None else self.pre_tool_call_modify(tool_name, args, session_id=session_id, **kw)
            )
        rest = {k: v for k, v in kw.items() if k != "result"}
        return self.transform_tool_result(tool_name, args, kw.get("result"), session_id=session_id, **rest)
