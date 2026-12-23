from __future__ import annotations

import contextlib
import os
import re
import tempfile
from pathlib import Path

CHOICES = ("Take over", "Skip")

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
    try:
        found = _MARK.search(path.read_text("utf-8"))
    except OSError:
        return None
    return int(found.group(1)) if found else None


def install(profile: Path) -> bool:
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
    target = profile / "skills" / NAME / "SKILL.md"
    if installed_version(target) is None:
        return False
    target.unlink()
    with contextlib.suppress(OSError):
        target.parent.rmdir()
    return True
