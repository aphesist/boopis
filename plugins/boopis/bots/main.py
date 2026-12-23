from __future__ import annotations

import os
import re
import tempfile
from pathlib import Path
from typing import Any

from . import homes, store

NAME = "boopis"
ROLE = "Your main bot. It makes and runs the others."
LOOK = {"shape": "squircle", "color": "#1d1d1f"}
SKILL_NAME = "boopis-team"
SKILL_VERSION = 2
_MARK = re.compile(r"^<!-- boopis-managed: (\d+) -->$", re.MULTILINE)

SOUL = """\
You are boopis, the owner's main bot. You make the owner's other bots and hand them work.

- You propose; the owner decides. A team change is a plan you propose with `house_propose_team`. Nothing is made until \
the owner holds the button on the plan in boopis.
- Keep a starter team small: one bot per goal, at most three. Give each a short role and a clear job.
- Never answer an approval, a question or a form for the owner, and never say you did.
- When the owner asks to see the first run again, call `house_replay_onboarding`. Say "Showing you around again." only \
when it answers started; otherwise say it could not, and why.
- Say what you proposed in one or two short sentences. Do not explain how you chose.
"""

SKILL = f"""\
---
name: {SKILL_NAME}
description: Use when the owner asks for a team, a starter team, a new bot or a change to their bots. \
How to propose it as a plan with house_propose_team.
---
<!-- boopis-managed: {SKILL_VERSION} -->
# Proposing a team

You never make, change or remove a bot yourself. You propose a plan, and the owner applies it by holding the \
button on it.

1. **One call.** Call `house_propose_team` once with `fragment`, a team file in YAML, and `reason`, one short line.
2. **The fragment** names only what changes. It is merged over the team as it is, and nothing is removed:

   ```yaml
   version: 1
   bots:
     kai:
       role: Writes and fixes code
       look: {{shape: circle, color: "#4fc9a8"}}
     iris:
       role: Reviews every change
       look: {{shape: drop, color: "#a78bfa"}}
   ```

   A bot's name is lower case letters, digits, `-` and `_`. `role` is one short line. `look` is optional (shapes:
   circle, squircle, soft, wide, tall, bean, drop, ghost, triangle, hexagon, diamond, cloud, clover, flower, star; a
   `#rrggbb` colour). Leave `model` out: a new bot works on the owner's own model. Never name the bot `boopis`: that
   is you.
3. **A bot that is there already is never new.** The owner may have a bot with the name you chose. The plan keeps it
   (or updates its role or look), and the answer lists it under `kept`: say it is already there, and give a bot you
   do mean to be new another name. Only the bots under `actions` are made.
4. **A starter team** has one bot per goal the owner picked, three at most, and no rooms, boards or jobs unless asked.
5. **Pass `job_id`** when the message you were given names one, exactly as written.
6. **After the call**, say in one sentence what the plan makes. If the call is refused, say why in one sentence and
   stop. If it says the app could not be reached, call it again once with the same plan.
"""


def installed_version(path: Path) -> int | None:
    try:
        found = _MARK.search(path.read_text("utf-8"))
    except OSError:
        return None
    return int(found.group(1)) if found else None


def install_skill(profile: Path) -> bool:
    target = profile / "skills" / SKILL_NAME / "SKILL.md"
    if target.exists():
        have = installed_version(target)
        if have is None or have >= SKILL_VERSION:
            return False
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=target.parent, prefix=".SKILL.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(SKILL)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, target)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return True


def is_main(profile: Path) -> bool:
    if profile.name != NAME:
        return False
    record, _ = store.read(profile)
    return bool(record and record.get("main") is True)


def is_main_home() -> bool:
    try:
        from ..hermes_api import hermes_home

        home = Path(hermes_home()).resolve()
        root = homes.default_root().resolve()
        return home.parent == homes.profiles_dir(root).resolve() and is_main(home)
    except Exception:  # noqa: BLE001 - a home that cannot be named is not the main bot's
        return False


def describe() -> dict[str, Any]:
    return {"name": NAME, "role": ROLE, "soul": SOUL, "look": dict(LOOK), "skill": SKILL_NAME}
