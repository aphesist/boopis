# The second recorded pass

You ran the first recorded pass of the packaged app this morning and said "No, I would not put this build in front of him", with 24 numbered defects and a list of rough things (`/tmp/claude-0/s/179877145151/scratchpad/reports/realpass-872e784e/REPORT.md`). Since then eight builders have worked from your report, and everything is merged. **This pass decides whether the owner gets a build today.** You are a tester: you change nothing in the repository. Kill only the process ids you recorded yourself, and never one at or below 1.

## The build

CI run **51410035107** on commit **d96120c3** of `w33/repass`; its artifact `ci-appimage` is the app (`gh api "repos/aphesist/boopis/actions/runs/51410035107/artifacts?per_page=100"`, then `gh api repos/aphesist/boopis/actions/artifacts/<id>/zip > x.zip` into a new empty folder under your report folder). Your report folder: `/tmp/claude-0/s/179877145151/scratchpad/reports/realpass-d96120c3/`. Reuse your scripts from this morning (`reports/realpass-872e784e/scripts/`); copy what you change into the new folder.

## What the builders say they did (claims, not facts: check each in the app)

| Defect | Claim |
|---|---|
| 1 hidden answer | A reply is in view the frame it arrives, in a bot's chat, a room and a session; a reader who scrolled up keeps the place and gets a pointer ("New messages", "Waiting for you"); a room opens at its NEW line when something is unread |
| 2 home folder | The full path travels; a stored `~/…` is repaired; a folder that cannot be opened is named |
| 3 Skip after a refused key (new this morning) | Engine starts take turns; a refused key is never stored; no dead page on any way out of setup |
| 4 typing after `@` | Text stays where the caret is, for `/` and `$` too; Escape then Enter sends; the dock keeps the space after a picked name |
| 5 engine dies | Open sessions pick up by themselves; an unsent message stays with Retry; a turn cut off says so |
| 6 Later, relaunch, Bots | Opening Bots only greets; nothing is held until the person answers. **Known and left:** once they answer, the rest is held, looks usable and has no way out but finishing (the owner has three proposals) |
| 7 dialogs behind Settings | Every dialog opens over what opened it; a dialog is gone the moment it closes |
| 8 Undo without a git name | Checkpoints are boopis's own commits; Undo restores what the files held before the change, uncommitted edits included; a change with no checkpoint says "… cannot be undone" |
| 9 made-up key "Connected" | "Connected" only when the provider accepted the key; else "Saved" with Check; the form says saving restarts the engine |
| 10 "is replying" for ever | Ends when nobody replies; the composer's Stop goes too |
| 11 default session cannot change a file | **Not solved, by design for now**: the thread says so truthfully ("Files can't change in this project until it has a gate command"); "recommended" only where the step can run |
| 12 Full access becomes the default | Only Settings and the first run set the default |
| 13 "Untitled session" | A session keeps its name, place and thread across a step switch and a relaunch |
| 14 a ship that wrote nothing | A failed row, "nothing written", with its reason, also after a relaunch |
| 15 stale hand-off line | Sessions is redrawn after the hand-off |
| 16 failed connector "added" | Says it did not connect, why, and that it is off; Test changes no switch; a bare `npx` is written with the person's full path |
| 17 Stop's words | "The reply was stopped." / "Stopped."; the engine's sentence is never shown |
| 18 install card | What and by whom, what you allow, each command, what was checked, details |
| 19 busy button | Keeps its words, a ring turns before them |
| 20 Skip with no model | Answers at once, no empty page. **Known: still about 17 s to the app** |
| 21, 24 bot settings | Tools, skills and schedules in words; the settings take the details pane's place |
| 22 Store items for another app | 214 entries that only draw in the engine's desktop app are not listed |
| 23 file that will not open | One sentence, inside the window |
| Rough | Palette offers only what does something, one theme command; a notice no longer waits for good; Find's marks; an empty rule says what is missing; the composer's placeholder returns; a sent attachment shows its name |
| Policy and trust | Hooks: a script of any size is checked, a withdrawn plugin's hooks stop at the next event, a damaged list says so and offers "Rebuild it" in the Store |
| Motion | Where the CPU paints (this machine), a layout change is one frame as before; Settings > General > Diagnostics has a row "Motion in use"; `BOOPIS_MOTION=full` forces the full motion |

**Known and not fixed, so do not spend time proving them, only say if they are worse than described:** a Supervised worker cannot ship even with a gate command; after a relaunch an internal note of the engine shows as the person's own message; a connector that was already on and failing still holds each start until Test or its switch is pressed.

## What to do, in this order

1. **Every numbered defect and every rough item of your first report**: gone, still there, changed, or replaced by something else. One line each, with a still. Use the same steps as this morning, then vary them once.
2. **The paths nobody reached this morning.** A mention typed, picked and sent in a bot's chat, a room, a session and the dock, and the right bot answering. A governed session with a gate command you set by hand in the project: does a worker ship, in Auto-accept edits and in Supervised. Undo in a home with no git configuration: a change, Undo, Undo of the Undo, a hand edit in between, across a relaunch, with the files' bytes compared. A connector added with a stand-in `npx` that fails, and one that works. A plugin with a hook installed from the Store, approved, and then removed while a session runs. Every control in Settings this time, including the ones you listed as not touched. Maximise and minimise if you can get a window manager; say so if not.
3. **The whole app again as a person would use it for the first hour**, both themes, at 1440x900 and at the smallest window, looking for what is new: eight builders changed a lot in one afternoon, and what they broke between them is what I am most afraid of. Things that look off count as much as things that fail: the owner has rejected builds on sight twice. For each new thing: what, where (run and second), a still, and whether build 19 has it if you can tell quickly.
4. **The timings table again**, the same flows and counts as this morning, beside this morning's numbers for 872e784e and build 19, with the load at each run. Add: "Skip setup" with no model, from the press to the app.
5. **Motion**: what Diagnostics says on this machine; with `BOOPIS_MOTION=full`, open and close the sidebar, the details pane, Settings and a dialog, and say plainly how it looks here (this machine paints on the CPU, so it will not be smooth; the question is whether anything is broken or overlaps).

## Rules

- Runs of the packaged app take the lock: `flock /tmp/claude-0/s/179877145151/scratchpad/locks/app.lock <command>`. Nobody else should be using it now; say if something holds it.
- Disk: 30 GB free. Delete each test home right after the run that made it, one `rm -rf` with the literal path you recorded, never a variable or a wildcard. Recordings as mp4 at real speed plus one frame a second on sheets, as this morning; stills by defect number. Keep the folder under 1 GB.
- Install nothing from the network. Use test data only: the stand-in model, made-up keys, made-up names. No real name, handle or address in any still.
- If a guard, a permission or the network refuses something, stop that line and say so. Do not get it done another way.

## Report

`/tmp/claude-0/s/179877145151/scratchpad/reports/realpass-d96120c3/REPORT.md`: **the verdict first: would you put this build in front of him, yes or no, and the three things he would meet first if no.** Then the table of the first report's defects with their state now; what is new, worst first; the paths of point 2, each as run or not reached; the timings; motion; what only his machine can show; where your rig could mislead. Which recordings to watch first. Your final message to me: at most 40 lines, verdict first.

Aim for two hours. Nobody will answer questions while you work.
