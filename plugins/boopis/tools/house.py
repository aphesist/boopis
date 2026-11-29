"""The house tools: what the main bot (ADR-0066) asks the desktop host for over the host-ops channel (ADR-0061).

One tool today, ``house_propose_team``: a team-file fragment becomes a stored plan (the host's ``team.plan``), which the
owner applies, or not, by holding the button on it in boopis. Nothing here applies, undoes or answers anything.

The tool is offered only where it can work and only to the main bot (``house_ready``): the gateway has the host's
channel (the probe answered at load) and this copy of the plugin runs in the main bot's own home. The handler checks
both again and fails closed. It returns a JSON string and never raises (docs/STANDARDS.md section 3).
"""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Mapping
from typing import Any

MAX_FRAGMENT = 64 * 1024  # the host's limit (docs/specs/team-ops.md section 3.1)
MAX_REASON = 200
_JOB = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_./:-]{0,99}$")


def house_ready() -> bool:
    """``check_fn``: the host answered on its channel, and this is the main bot's home."""
    try:
        from ..bots.main import is_main_home
        from ..hostops.channel import available

        return available() and is_main_home()
    except Exception:  # noqa: BLE001 - a check that errors hides the tool
        return False


def _refused(message: str, code: str) -> str:
    return json.dumps({"status": "refused", "error": message, "code": code}, ensure_ascii=False)


def key_of(fragment: str, reason: str, job_id: str | None) -> str:
    """The idempotency key: the same plan asked again is the same request (``house/<job>/<digest>``)."""
    digest = hashlib.sha256(json.dumps([fragment, reason], ensure_ascii=False).encode()).hexdigest()[:24]
    return f"house/{job_id or 'chat'}/{digest}"


def propose_team_handler(args: Mapping[str, Any], **_: Any) -> str:
    """Ask the host to plan ``fragment`` over the team as it is. Answers the plan: its hash, what it does, its state."""
    try:
        from ..bots.main import is_main_home
        from ..hostops.channel import HostOps, HostOpsError, available

        if not (available() and is_main_home()):
            return _refused("Only the boopis bot proposes team changes, in the boopis app.", "hx.host.unavailable")
        fragment = args.get("fragment")
        reason = args.get("reason")
        job_id = args.get("job_id")
        if not isinstance(fragment, str) or not fragment.strip():
            return _refused("fragment is the team file to plan, in YAML.", "hx.invalid_params")
        if len(fragment.encode("utf-8")) > MAX_FRAGMENT:
            return _refused("The fragment is too long: 64 KiB at most.", "hx.invalid_params")
        if not isinstance(reason, str) or not reason.strip() or len(reason) > MAX_REASON or "\n" in reason.strip():
            return _refused("reason is one short line, 200 characters at most.", "hx.invalid_params")
        if job_id is not None and (not isinstance(job_id, str) or not _JOB.match(job_id)):
            return _refused("job_id is the job's id exactly as you were given it.", "hx.invalid_params")
        params: dict[str, Any] = {"fragment": fragment, "reason": reason.strip()}
        if job_id:
            params["job_id"] = job_id
        try:
            made = HostOps().ask("team.plan", params, key=key_of(fragment, reason.strip(), job_id))
        except HostOpsError as exc:
            return _refused(str(exc), exc.code)
        return json.dumps(
            {
                "status": made.get("state", "proposed"),
                "plan_hash": made.get("plan_hash"),
                "plan": made.get("plan"),
                "expires_at": made.get("expires_at"),
                "next": "The owner applies it by holding the button on the plan in boopis. Tell them what it makes.",
            },
            ensure_ascii=False,
        )
    except Exception as exc:  # noqa: BLE001 - a tool never raises
        return json.dumps({"error": f"house_propose_team failed: {type(exc).__name__}", "code": "hx.internal_error"})
