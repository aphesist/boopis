---
name: board-screen
description: Build or change a boopis screen so that it is its approved board. Use for any visible change under apps/desktop/ui (a screen, a kit component's look, a new state), before writing code.
---

The result is the owner's board, working, and proved by a picture he could check himself.

1. Find the row in `docs/design/v7/COVERAGE.md`. Note its board, whether a later board replaced part of it, and the matching rows in
   `docs/design/v7/DECISIONS.md`. If the row is missing, add it. If nothing covers it, it is an open question.
2. Get the approved image from `origin/w33/boards-archive` and open it, dark and light. List what you see: parts, order, sizes, words.
3. Look at what the screen does today and list its controls and states, so none is lost.
4. Build it from kit parts. A look the kit lacks goes into the kit (`docs/kit/RULES.md` section 5), not into the module.
5. Run `pnpm lab:board <board>` and open the sheet. The orbs may differ, and so may what a decision changed; name each other difference.
   A screen with no row in `tests/lab/boards.json` needs a story and a row first.
6. Go through the states the board does not draw: empty, long names, 390 wide, hover, focus, keyboard, loading, failed.
7. If anything moves, record it on WebKitGTK at 30 frames a second and step through the frames. A cut shows as one frame.

Report: the sheet for each theme, every control and what it is wired to, the states you looked at, each difference left with its reason,
and what you could not check (a real engine, a real sign-in, the owner's machine).
