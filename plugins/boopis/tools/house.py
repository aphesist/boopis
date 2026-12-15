"""The house tools: what the main bot (ADR-0066) asks the desktop host for over the host-ops channel (ADR-0061).

Two tools. ``house_propose_team``: a team-file fragment becomes a stored plan (the host's ``team.plan``), which the
owner applies, or not, by holding the button on it in boopis. ``house_replay_onboarding`` (ADR-0073): the window
plays the first run's Sessions part and the boopis bot's part again (the host's ``onboarding.replay``), as Settings'
"Run it again" does; only those two parts' record starts over, never the model setup, a bot, a folder, a rule or a
conversation.
Nothing here applies, undoes or answers anything.

The tool is offered only where it can work and only to the main bot (``house_ready``): this gateway was started by the
app (it has the host's channel) and this copy of the plugin runs in the main bot's own home. The probe at load runs in
the background and can lose a race with the first turn, so the check and the handler ask the host themselves when it has
not answered yet (``hostops.channel.ready``); a host that still does not answer is an honest, plain "ask again" answer,
never a silent tool that is not there. The handler checks both again and fails closed. It returns a JSON string and
never raises (docs/STANDARDS.md section 3).
"""

from __future__ import annotations

import hashlib
import json
import re
import time
from collections.abc import Mapping
from typing import Any

MAX_FRAGMENT = 64 * 1024  # the host's limit (docs/specs/team-ops.md section 3.1)
MAX_REASON = 200
_JOB = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_./:-]{0,99}$")


def house_ready() -> bool:
    """``check_fn``: this is the main bot's home and the app started this gateway.

    The host's answer is asked for here when the probe at load has not got one, so a turn that begins first does not
    hide the tool for good. A host that is slow still gets the tool offered: the handler tells the bot to ask again."""
    try:
        from ..bots.main import is_main_home
        from ..hostops.channel import has_host, ready

        if not (is_main_home() and has_host()):
            return False
        ready()  # warms the answer; the tool is offered either way
        return True
    except Exception:  # noqa: BLE001 - a check that errors hides the tool
        return False


def _refused(message: str, code: str) -> str:
    return json.dumps({"status": "refused", "error": message, "code": code}, ensure_ascii=False)


def _not_ready(again: str = "Ask again in a moment, with the same plan.") -> str:
    """The host did not answer: say so plainly and say to ask again (the same plan asked again is the same request)."""
    return json.dumps(
        {
            "status": "refused",
            "error": f"boopis could not reach the app just now. {again}",
            "code": "hx.host.unavailable",
            "retry": True,
        },
        ensure_ascii=False,
    )


def _kept(plan: Any) -> list[str]:
    """The names of the bots the plan leaves as they are because they are there already."""
    shown = plan.get("kept") if isinstance(plan, dict) else None
    names: list[str] = []
    for one in shown if isinstance(shown, list) else []:  # pyright: ignore[reportUnknownVariableType]
        name = one.get("name") if isinstance(one, dict) else None  # pyright: ignore[reportUnknownMemberType]
        if isinstance(name, str):
            names.append(name)
    return names


def _next(state: str, plan: Any) -> str:
    """What to tell the owner, by the plan's state: a bot that is there already is never described as new."""
    kept = _kept(plan)
    there = ""
    if kept:
        verb = "is" if len(kept) == 1 else "are"
        names = kept[0] if len(kept) == 1 else f"{', '.join(kept[:-1])} and {kept[-1]}"
        there = f" {names} {verb} already there, so nothing is made for {'it' if len(kept) == 1 else 'them'}."
    if state == "nothing_to_do":
        return (
            f"Nothing to make: the team already has this.{there} Say so; name a bot differently if you meant a new one."
        )
    return (
        "The owner applies it by holding the button on the plan in boopis. Tell them what it makes: only the bots in "
        f"the plan's actions are new.{there}"
    )


def key_of(fragment: str, reason: str, job_id: str | None) -> str:
    """The idempotency key: the same plan asked again is the same request (``house/<job>/<digest>``)."""
    digest = hashlib.sha256(json.dumps([fragment, reason], ensure_ascii=False).encode()).hexdigest()[:24]
    return f"house/{job_id or 'chat'}/{digest}"


def propose_team_handler(args: Mapping[str, Any], **_: Any) -> str:
    """Ask the host to plan ``fragment`` over the team as it is. Answers the plan: its hash, what it does, its state."""
    try:
        from ..bots.main import is_main_home
        from ..hostops.channel import HostOps, HostOpsError, has_host, ready

        if not (has_host() and is_main_home()):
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
        if not ready():
            return _not_ready()
        params: dict[str, Any] = {"fragment": fragment, "reason": reason.strip()}
        if job_id:
            params["job_id"] = job_id
        try:
            made = HostOps().ask("team.plan", params, key=key_of(fragment, reason.strip(), job_id))
        except HostOpsError as exc:
            if exc.code == "hx.host.unavailable":
                return _not_ready()
            return _refused(str(exc), exc.code)
        plan = made.get("plan")
        state = made.get("state", "proposed")
        return json.dumps(
            {
                "status": state,
                "plan_hash": made.get("plan_hash"),
                "plan": plan,
                "expires_at": made.get("expires_at"),
                "next": _next(state, plan),
            },
            ensure_ascii=False,
        )
    except Exception as exc:  # noqa: BLE001 - a tool never raises
        return json.dumps({"error": f"house_propose_team failed: {type(exc).__name__}", "code": "hx.internal_error"})


def replay_onboarding_handler(_args: Mapping[str, Any], **_: Any) -> str:
    """Ask the host to have the window play the first run again. Answers whether the window took it."""
    try:
        from ..bots.main import is_main_home
        from ..hostops.channel import HostOps, HostOpsError, has_host, ready

        if not (has_host() and is_main_home()):
            return _refused("Only the boopis bot shows the first run again, in the boopis app.", "hx.host.unavailable")
        if not ready():
            return _not_ready("Ask again in a moment.")
        key = f"house/replay/{int(time.time())}"  # each ask is its own: asking again later plays it again
        try:
            HostOps().ask("onboarding.replay", {}, key=key)
        except HostOpsError as exc:
            if exc.code == "hx.host.unavailable":
                return _not_ready("Ask again in a moment.")
            return _refused(str(exc), exc.code)
        return json.dumps(
            {
                "status": "started",
                "next": "The window shows the first run again: Sessions first, then your part. Say so in one line.",
            },
            ensure_ascii=False,
        )
    except Exception as exc:  # noqa: BLE001 - a tool never raises
        failed = f"house_replay_onboarding failed: {type(exc).__name__}"
        return json.dumps({"error": failed, "code": "hx.internal_error"})
