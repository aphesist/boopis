from __future__ import annotations

import hashlib
import json
import re
import time
from collections.abc import Mapping
from typing import Any

MAX_FRAGMENT = 64 * 1024
MAX_REASON = 200
_JOB = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_./:-]{0,99}$")


def house_ready() -> bool:
    try:
        from ..bots.main import is_main_home
        from ..hostops.channel import has_host, ready

        if not (is_main_home() and has_host()):
            return False
        ready()
        return True
    except Exception:  # noqa: BLE001 - a check that errors hides the tool
        return False


def _refused(message: str, code: str) -> str:
    return json.dumps({"status": "refused", "error": message, "code": code}, ensure_ascii=False)


def _not_ready(again: str = "Ask again in a moment, with the same plan.") -> str:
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
    shown = plan.get("kept") if isinstance(plan, dict) else None
    names: list[str] = []
    for one in shown if isinstance(shown, list) else []:  # pyright: ignore[reportUnknownVariableType]
        name = one.get("name") if isinstance(one, dict) else None  # pyright: ignore[reportUnknownMemberType]
        if isinstance(name, str):
            names.append(name)
    return names


def _next(state: str, plan: Any) -> str:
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
    digest = hashlib.sha256(json.dumps([fragment, reason], ensure_ascii=False).encode()).hexdigest()[:24]
    return f"house/{job_id or 'chat'}/{digest}"


def propose_team_handler(args: Mapping[str, Any], **_: Any) -> str:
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
    try:
        from ..bots.main import is_main_home
        from ..hostops.channel import HostOps, HostOpsError, has_host, ready

        if not (has_host() and is_main_home()):
            return _refused("Only the boopis bot shows the first run again, in the boopis app.", "hx.host.unavailable")
        if not ready():
            return _not_ready("Ask again in a moment.")
        key = f"house/replay/{int(time.time())}"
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
