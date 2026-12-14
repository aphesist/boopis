"""How a bot asks for the person at its screen: the fixed words, and the skill that teaches them."""

from __future__ import annotations

import contextlib
import os
import re
import tempfile
from pathlib import Path

# The app draws a `clarify` with exactly these two choices as the ask card, and answers with these words:
# apps/desktop/ui/src/host/live/bot-ask.ts holds the same text, and tests/test_control_guide.py pins the two together.
CHOICES = ("Take over", "Skip")
DONE = "The person is done with your computer and handed it back. Carry on."
STEER = "The person is in control of your computer. Your next steps will wait until they hand it back."

NAME = "boopis-screen"
VERSION = 1
_MARK = re.compile(r"^<!-- boopis-managed: (\d+) -->$", re.MULTILINE)

TEXT = f"""\
---
name: {NAME}
description: Use when you need the person to do something on your computer's screen: sign in, solve a check, approve what only they can.
---
<!-- boopis-managed: {VERSION} -->
# Asking the person to use your screen

Ask with `clarify`: one question that says what to do on your screen, with exactly two choices, `{CHOICES[0]}` and `{CHOICES[1]}`, and no others, and without `multi_select`. The person takes over from the card, and your next steps wait while they are in control. When they hand it back the answer says they are done: carry on from the screen as it is. If the answer is skipped, carry on without them.
"""


def installed_version(path: Path) -> int | None:
    """The version marker of a skill file this module wrote; None for a file it did not write, or no file."""
    try:
        found = _MARK.search(path.read_text("utf-8"))
    except OSError:
        return None
    return int(found.group(1)) if found else None


def install(profile: Path) -> bool:
    """Write the skill into the bot's ``skills/`` unless this version is there; a file with no marker is the user's. True when written."""
    target = profile / "skills" / NAME / "SKILL.md"
    if target.exists():
        have = installed_version(target)
        if have is None or have >= VERSION:
            return False
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=target.parent, prefix=".SKILL.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(TEXT)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, target)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return True


def remove(profile: Path) -> bool:
    """Take the skill away when the bot no longer has a screen; only a file this module wrote. True when removed."""
    target = profile / "skills" / NAME / "SKILL.md"
    if installed_version(target) is None:
        return False
    target.unlink()
    with contextlib.suppress(OSError):
        target.parent.rmdir()
    return True
