from __future__ import annotations

import difflib
import hashlib
from collections.abc import Callable, Mapping, Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any, Final

from .. import policy
from ..forms.presets import Draft
from ..hx.types import CreateEdit, DeleteEdit, DiffEdit, Edit, FileChange, ReplaceEdit
from ..session import Caller, Runtime
from ..util.log import get_logger
from .handover import Failure
from .links import Refusal, WorkerLink

_log = get_logger("governance.consent")
Shown = tuple[str, dict[str, Any]]
ASK_S: Final = 300.0
GRACE_S: Final = 5.0
NO_STEP_ASKS: Final = "auto"
APPROVAL_GATE: Final = "T0.approval"
MAX_SHOWN: Final = 60_000
MAX_FILES: Final = 50
REASONS: Final[Mapping[str, str]] = {
    "ask_declined": "the person denied it",
    "ask_unanswered": "nobody answered the question in time",
    "ask_withdrawn": "the worker was stopped before the person answered",
    "ask_failed": "the person could not be asked",
}
_SCHEMA: Final = {
    "type": "object",
    "properties": {"choice": {"type": "string", "enum": ["once", "session"]}},
    "required": ["choice"],
}


def decision_for(rt: Runtime, caller: Caller, tool: str, args: Mapping[str, Any]) -> policy.Decision:
    assert caller.link is not None
    call, session = policy.ToolCall(tool, args, caller.link.session_id), rt.policy_for(caller)
    decision = policy.check(call, session)
    if decision.reason == "careful" and _grant(session.careful, tool, decision) in caller.state.allowed_asks:
        return policy.check(call, replace(session, careful=NO_STEP_ASKS))
    return decision


def _grant(careful: str, tool: str, decision: policy.Decision) -> tuple[str, str, str]:
    return careful, tool, decision.rule_key


def require(
    rt: Runtime, caller: Caller, tool: str, args: Mapping[str, Any], show: Callable[[], Shown]
) -> dict[str, Any] | None:
    decision = decision_for(rt, caller, tool, args)
    if decision.kind == "approve":
        refusal = ask(rt, caller, tool, decision, show)
        if refusal is not None:
            record_refused(rt, caller, tool, args, refusal)
            return refuse(caller, refusal, over=tool == "ship")
        decision = decision_for(rt, caller, tool, args)
    if decision.kind == "block":
        return {"status": "refused", "wrote_nothing": True, "code": decision.reason, "reason": decision.message}
    return None


def ask(rt: Runtime, caller: Caller, tool: str, decision: policy.Decision, show: Callable[[], Shown]) -> Refusal | None:
    link, state = caller.link, caller.state
    assert link is not None
    grant = _grant(state.careful, tool, decision)
    if grant in state.allowed_asks:
        return None
    try:
        result = _answer(rt, caller, link, *show())
    except Exception:  # noqa: BLE001 - a question that cannot be asked is a refusal
        _log.error("a worker's question could not be asked", exc_info=True)
        return _refusal("ask_failed")
    if link.ended:
        return _refusal("ask_withdrawn")
    choice = (result.get("values") or {}).get("choice") if result.get("status") == "submitted" else None
    if choice == "session":
        with state.lock:
            if state.careful == grant[0]:
                state.allowed_asks.add(grant)
    if choice in ("once", "session"):
        return None
    if result.get("status") == "cancelled":
        return _refusal("ask_declined", str(result.get("note") or ""))
    return _refusal("ask_unanswered")


def _refusal(code: str, words: str = "") -> Refusal:
    return Refusal(code, REASONS[code], words)


def _answer(rt: Runtime, caller: Caller, link: WorkerLink, title: str, about: dict[str, Any]) -> dict[str, Any]:
    from ..forms.tools import service

    forms = service(rt)
    draft = Draft("permission", title, "", dict(_SCHEMA), about=about)
    with link.lock:
        if link.ended:
            return {}
        form = forms.open(caller.state.session_id, caller, draft, expires_s=ASK_S)
        link.ask = form.form_id
    try:
        forms.wait(form, ASK_S + GRACE_S)
        if form.status == "open":
            forms.expire(form.form_id)
        return dict(form.result or {})
    finally:
        with link.lock:
            link.ask = ""


def end(rt: Runtime, link: WorkerLink) -> None:
    from ..forms.tools import service

    with link.lock:
        link.ended = True
        waiting = link.ask
    if waiting:
        service(rt).expire(waiting)


def refuse(caller: Caller, refusal: Refusal, *, over: bool) -> dict[str, Any]:
    link = caller.link
    assert link is not None
    if over:
        link.refusal = refusal
        link.failure = Failure(link.tier, link.attempt, APPROVAL_GATE, refusal.reason)
    said = f' They said: "{refusal.words}".' if refusal.words else ""
    return {
        "status": "refused",
        "wrote_nothing": True,
        "code": refusal.code,
        "reason": f"This did not run: {refusal.reason}.{said} Do not try the same thing another way.",
        **({"attempt_over": link.closed_reason()} if over else {}),
    }


def record_refused(rt: Runtime, caller: Caller, tool: str, args: Any, refusal: Refusal) -> None:
    from ..hooks import ledger_identity, tool_called_payload

    link = caller.link
    assert link is not None
    index = next((i for i, (name, _) in enumerate(link.calls) if name == tool), None)
    call_id = link.calls.pop(index)[1] if index is not None else ""
    actor, tags = ledger_identity(caller)
    payload = tool_called_payload(call_id, tool, "blocked", 0, args, error_code="hx.policy.denied")
    try:
        rt.ledger(caller.state).append("tool.called", actor, payload | {"reason": refusal.code} | tags)
    except Exception:  # noqa: BLE001 - the refusal stands whether or not it could be recorded
        _log.error("a refused call was not recorded", exc_info=True)


def about_change(rt: Runtime, root: Path, edits: Sequence[Edit], planned: Sequence[FileChange]) -> Shown:
    from ..ship.common import read_text

    files: list[dict[str, Any]] = [{"path": f.path} for f in planned]
    parts: list[str] = []
    for file, view in zip(planned, files, strict=True):
        before = read_text(root / file.path) if file.sha256_before is not None else ""
        after = _after(before, [e for e in edits if e.path == file.path], file)
        if after is None:
            bare = [{"path": f.path} for f in planned][:MAX_FILES]
            return change_title(planned), {"files": bare, "total": len(files)} | _shown(rt, _as_sent(edits), "diff")
        lines = _unified(file, before, after)
        view["add"] = sum(1 for line in lines[2:] if line.startswith("+"))
        view["del"] = sum(1 for line in lines[2:] if line.startswith("-"))
        parts += lines
    about = {"files": files[:MAX_FILES], "total": len(files)} | _shown(rt, "\n".join(parts), "diff")
    return change_title(planned), about


def about_code(rt: Runtime, code: str) -> Shown:
    return "Run this code?", _shown(rt, code, "code")


def change_title(planned: Sequence[FileChange]) -> str:
    first, rest = planned[0].path, len(planned) - 1
    more = f" and {rest} more file{'s' if rest > 1 else ''}" if rest else ""
    return f"Change {first}{more}?"


def _shown(rt: Runtime, text: str, key: str) -> dict[str, Any]:
    clean = rt.redactor()(text)
    return {key: clean[:MAX_SHOWN], "cut": len(clean) > MAX_SHOWN}


def _after(before: str, edits: Sequence[Edit], file: FileChange) -> str | None:
    if file.deleted:
        return ""
    text = before
    for edit in edits:
        if isinstance(edit, CreateEdit):
            text = edit.content
        elif isinstance(edit, ReplaceEdit):
            text = text.replace(edit.old, edit.new, -1 if edit.replace_all else 1)
        elif isinstance(edit, DeleteEdit):
            text = ""
        else:
            return None
    known = hashlib.sha256(text.encode("utf-8")).hexdigest()
    return text if edits and known == file.sha256_after else None


def _unified(file: FileChange, before: str, after: str) -> list[str]:
    old = "/dev/null" if file.sha256_before is None else f"a/{file.path}"
    new = "/dev/null" if file.deleted else f"b/{file.path}"
    return list(difflib.unified_diff(before.splitlines(), after.splitlines(), old, new, lineterm=""))


def _as_sent(edits: Sequence[Edit]) -> str:
    out: list[str] = []
    for edit in edits:
        if isinstance(edit, DiffEdit):
            out.append(edit.diff)
            continue
        out.append(f"--- {edit.path}")
        if isinstance(edit, ReplaceEdit):
            out += [f"-{line}" for line in edit.old.splitlines()] + [f"+{line}" for line in edit.new.splitlines()]
        elif isinstance(edit, CreateEdit):
            out += [f"+{line}" for line in edit.content.splitlines()]
    return "\n".join(out)
