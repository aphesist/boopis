# Full pass on 872e784e (23 December 2026, 12:21 to 13:56 UTC)

App: `ci-appimage` of CI run 51328769623, whose head is 872e784e. AppImage sha256 `2ce4fd29…75ad7`. **The app cannot say its commit**: `--version` prints `boopis 0.1.10 / engine 0.23.2 / webkitgtk 2.50.4`. The link to the commit is the CI run, nothing in the app.
Paths are relative to this folder. A time such as "`early3` 652 s" is seconds into `pass/early3/pass.mp4` (10 frames a second, so frame = seconds x 10). "Same on 19" means I did the same steps on build 19 today (`pass/build19`, `skip19`, `skip19key`), or read it in this morning's stills where I say so.

## Verdict

**No. I would not put this build in front of him.**
The first run is much faster and went through in all six straight passes without a fault. But the app breaks as soon as a person uses it past the first run. In the first five minutes he would meet:

1. **The bot's answer lands under the composer, out of sight.** It happened at the first message after the first run in 8 of 8 passes.
2. **"Add a project" with a folder in his home gives a session that refuses every message.** "Not sent. boopis's engine could not do that."
3. **Typing `@` and a name scrambles the text**, in every composer.

All but one of the serious faults are also in build 19. **One is new: after a refused key, "Skip setup" ends on an empty page saying "boopis could not reach its engine".**

## Timings

Load is the 1-minute average at the start of each run. The machine was much quieter than this morning, but not idle: other agents' browser runs came and went.

| | 872e784e, median (range), n | Load | Build 19 this morning, median (range), n | Load |
|---|---|---|---|---|
| Fresh start to "Let's start" | 1.9 s (1.4-2.1), 9 | 2.9-4.5 | 1.3 s (1.1-1.5), 3 | 2.4-2.7 |
| The same, build 19 today, alternated | 1.75 s (1.4-2.1), 6 | 2.9-3.6 | 1.6 s (1.4-3.4), 6 | 3.0-3.8 |
| Hello | **9.3 s** (8.7-16.8), 6 | 0.9-4.6 | 23.5 s (20.5-33.4), 4 | 2-12 |
| Model page, pressed at once | **12.3 s** (12.2-13.6), 3 | 1.6-2.8 | 23.3 s (18.4-34.7), 4 | 2-12 |
| Model page, after 12 s of reading | **3.7 s** (2.9-5.8), 3 | 0.9-4.6 | not measured | |
| Team plan | 2.9 s (2.5-4.6), 6 | | 4.8 s (4.6-6.2), 4 | |
| One bot's build, press to "Built at" | **10.9 s** (9.4-15.2), 6 | 0.9-4.6 | 39.2 s (36.8-46.5), 3, from the engine report | 6-14 |
| Relaunch to usable, on its own | **11.9 s** (10.7-11.9), 3 | 3.7-4.7 | 14.3 s (14.0-18.3), 4 | 7-9 |
| Relaunch inside the pass | 10.1 s (10.1-13.4), 3 | | | |
| Start with no engine running | 10.2 s, 1 | 5.0 | 16.1 s, 1 | 8.1 |
| Relaunch with a failing connector on | 11.7, 10.7 s, 2 | 1.8-4.5 | 20.9 s (20.2-22.0), 4 | 3.6-5.9 |
| New bot from "+", press to first question | 9.4 s, 1 | | 45.3 and 37.0 s, today | |

**Engine commands**

| Flow | 872e784e | Build 19 |
|---|---|---|
| Hello | 4 | 19 |
| Model page | 1 (0 in one run) | 16 |
| Team plan | 0 | - |
| One bot's build | 4 | 34 |
| Relaunch | 3 | 16-17 |
| **First run with a relaunch** | **15, in 3 of 3** | 137-139 |

**60 s untouched after the first run** (boopis's chat open, 3 runs, loads 1.7, 2.8, 4.1)

| CPU seconds in 60 s | 872e784e | Build 19 this morning |
|---|---|---|
| Web process | **3.3** (3.2-3.7), 5.6% | about 10 (16-17%) |
| its main thread | 2.9 (2.7-3.2) | about 8 to 9 (13-15%) |
| the bots' worker | 0.0 | - |
| Host | 1.3 (1.2-1.4), 2.2% | about 3 (5%) |

Not comparable, or only roughly:
- **All seconds against this morning's:** the load was 2 to 12 then. The command counts are comparable.
- **Fresh start:** the two builds alternated today show no difference I can call real.
- **The failing connector:** mine is a program that does not exist, which fails at once. This morning's was Context7, which is tried three times. My two numbers do not show that case is fixed.
- **The build:** the baseline report's 47.6 s included about 15 s of its driver watching. The table uses the engine report's press-to-"Built at" figure.
- **Idle:** it is a third of what it was, not zero. I did not find out what still uses the main thread. The memory part of my probe failed in all three runs, so there is no memory figure.

Raw: `launch/*/launches.json`, `pass/*/procs.jsonl`, `pass/read-*.rest`, `scripts/flows.py`.

## Defects, worst first

### Stops a person, or loses work

| # | What | Where | Still | Build 19 |
|---|---|---|---|---|
| 1 | **A bot's answer stays hidden under the composer.** Once the chat is longer than the window, sending does not scroll to the reply. It stayed hidden for the 12 s I watched, with nothing pointing to it. "Thinking" is hidden too. | `bots` 258-270 s; the "hello boopis" step of all eight scripted passes | `stills/03`, `03b`, `03c` (all eight) | Same (this morning's p2) |
| 2 | **A project folder under the home folder cannot be used.** The picker returns `~/projects/calc`, `session.create` sends it as it is, and the engine refuses it: "must be an absolute path". The person reads "Not sent. boopis's engine could not do that." Seen in the engine log and in `session-controls.ts:227`. The desktop smoke sets an absolute path, so it does not see this. Everything I tested in Sessions after this used an absolute path that I wrote into the app's storage. | `early2` 77-85 s | `01` | Same |
| 3 | **NEW. "Skip setup" after a refused key ends on an empty page** with "boopis could not reach its engine" and Retry. 2 of 2 tries. It did not clear in the 35 s I waited; Retry did work. The skip starts a stop and several engine starts at once (`procs.jsonl`). I did not trace the cause. | `skip872key` 43 s to the end; `nomodel` 113-137 s | `02`, `02b` | **Not there: went on in 4 s** |
| 4 | **Typing after `@` goes to the start of the text.** "hey @ka" becomes "kahey @". Every composer, with the driver's keys and with real X keys. `/` and `$` are fine. | `bots` 145, 185-225 s | `04` | Same |
| 5 | **If the engine dies, open sessions refuse every message until the app is relaunched.** The engine comes back by itself. New sessions work. Trying to send also removes the "Retry" line. | `early3` 861-924 s, `crash872` 42-58 s | `07` | Same |
| 6 | **After "Later" and a relaunch, opening Bots locks the whole app again.** Back in Sessions, the list, "+", Store, Settings and the composer look normal and do nothing. The way out is to answer in Bots. | `later` 9-29 s | `08` | Same lock |
| 7 | **"Add a server" and "Add a computer of yours" open behind Settings**, in the window's top left corner, where they cannot be used. | `early3` 652, 686 s | `05`, `05b` | "Add a server" the same; the other not tried |
| 8 | **Without a git name and email, Undo is lost, and the app says something untrue.** The checkpoint fails. The app still shows "Checkpoint 1, Undo", then "Nothing to rewind: the files are already as they were then", and "Nothing has shipped in this session", while two files were changed. With a git identity all of it works. | `early3` 226-259 s | `06`, `06b` | Undo the same; the diff panel not tried |

### Misleads

| # | What | Where | Still | Build 19 |
|---|---|---|---|---|
| 9 | **Settings shows a made-up OpenAI key as "Connected".** Setup refuses the same key: "The provider did not accept that key." The form says "Stored in your system's keychain" while the page says "Keys are stored in an encrypted file". Saving also restarts the engine without saying so. | `early3` 707-720, 977-991 s | `10`, `10b` | "Connected" the same |
| 10 | **In a group, "Juniper is replying" never ends**, long after both answered. Stop does not clear it; a relaunch does. | `bots` 143-368 s | `09` | Same after 30 s |
| 11 | **A default session cannot change a file, and the app does not say so.** Supervised needs a gate command, and `dispatch` was refused for that. The row reads "Using dispatch" as if it had worked. "Auto-accept edits" is marked recommended and then needs a gate command too. I found no place in the app to set one. | `early3` 120-164 s | `21`, `31` | Not compared |
| 12 | **Full access chosen for one session becomes the default for all new ones.** Settings then shows it as the default. | `early3` 208, 537 s | | Not compared |
| 13 | **Switching to Full access renames the session "Untitled session"** and puts the old one under "Settled". | `early3` 177 s | `16` | Not compared |
| 14 | **A ship that wrote nothing looks like a normal step**: "3 steps", and inside it only `aborted_before_write`. | `early3` 303 s | `17` | Not compared |
| 15 | After "Later", Sessions still says "One more thing: your bots. Opening Bots in 1 s", without the logo, until "+" is pressed. | `early` 284-292 s | `13` | Same |
| 16 | **A connector that failed is called "added"**, with "It did not connect." third in a list, no reason, and its switch left on. | `bots` 717 s | `19` | Not compared |
| 17 | Stop puts the engine's words in the agent's mouth: "Operation interrupted: waiting for model response (6.6s elapsed)." | `early3` 341 s | `15` | Same |

### Looks broken

| # | What | Where | Still | Build 19 |
|---|---|---|---|---|
| 18 | **The Store's install card is a wall of raw text**: file paths, "Note: … Note:", "runs..", hashes. He would reject this on sight. | `bots` 519 s | `11` | Not compared |
| 19 | **A busy button is a blank white pill.** Its spinner is almost the button's own colour. Checking a key showed this for more than 10 s; "Create" in New bot is the same. | `nomodel` 91-106 s, `bots` 85-95 s | `18` | Not compared |
| 20 | **Skip setup with no model:** 8 s in which the press does nothing visible, then 5 s of empty page. | `skip872` 19-33 s | `30` | Same (15.5 s in all) |
| 21 | **Bot settings shows the engine's insides**: "hermes-agent" by name, against ADR-0031, then emoji tool names such as "🔌 Boopis Blanks", cron text, and a Workspace choice that says it does not apply yet. | `bots` 311-326 s | `12`, `12b` | Not compared |
| 22 | The Store lists third-party items named after the engine ("Hermes Themes Pack", "for the Hermes Desktop"), found by searching "theme". | `bots` 449 s | `29` | Not compared |
| 23 | A file that cannot be opened gives a one-line notice wider than the window, with the raw launcher error. | `early3` 227 s | `14` | Not compared |
| 24 | With the details pane open, the bot's settings open beside it: two panels for one bot, and the chat squeezed to about 380 px. | `bots` 311 s | `27` | Not compared |

### Rough

- "Expand or collapse the dock" does nothing when no bot is asking, and "Minimise the dock" never does anything (`modules/dock/index.ts:891`). `bots` 406-417 s.
- **The palette still has two theme commands**: "Light or dark theme" and "Use the light theme". Your brief says one.
- The composer loses its placeholder once text was typed and deleted (`28`). A notice stays for good while it holds the keyboard focus, and newer ones wait behind it as "+1" (`23`). The "Dictate" tooltip covers "No microphone found" (`22`). Find leaves marks from the first letter typed (`24`).
- Undo of a team opens its card below the visible part, under a notice reading "Its way back is under this chat, to hold." (`25`). It ends as "Done. applied".
- An archived bot gets a different body and colour in its group (`26`). After a new look, old messages keep the old colour.
- The connector form asks for Arguments before Command, and its help says the arguments "go below" (`20`).
- A sent attachment shows its full path, where the composer showed a small chip. An installed skill is listed by its id, not its name.
- How careful: "Supervised" is chosen while "recommended" stands on another row (`31`; same this morning).
- The model menu is mostly greyed-out rows, among them Gemini models from a service nobody signed in to (`21`).
- Saving an empty approval rule does nothing and says nothing. After Archive, Settings, Bots still listed the bot 2.5 s later.
- A press on Next in the goals card was lost when a reply arrived at that moment (`way-out` 86 s). The person's name is asked, and the sidebar still says "you".
- Gaps between bubbles and cards differ, and some touch (`03`).
- Known, not dwelt on: chat opening, "Done with this", closing dialogs, and everything under reduced motion change in one step.

## Tools right after setup

**All four are there.** The first governed session started 45 s after the model check ended (`early3`). It cannot be sooner by hand: the tour locks the app for about 38 s.
- `pack` answered.
- `dispatch` was available, and refused for want of a gate command. No worker ran.
- `exec` and `ship` were refused in the governed session **by role**: there only a worker may use them. In Full access sessions of the same app start, both worked.
- So the early engine start did not cost the session its tools. A worker doing a `ship` was not seen.

## What works that did not this morning

- Hello, the model page and a bot's build are two to four times faster, with 15 commands instead of 138.
- "Restarting boopis's engine" never showed in a plain first run.
- Idle work is about a third.
- The hold's fill is easy to see, and an early release cancels it.
- A new bot is ready to talk to in 9 s, against 37 to 45 s on build 19 today.

Also good: the first run end to end, the build that fails and its retry, "Just you and me", the interview, allow and deny, rewind with a git identity, the diff, the light theme, and the keyboard sheet.

## Reached or not

| Part | |
|---|---|
| First run, straight, six times | Reached |
| First run with no model | Reached: Claude missing, a wrong key, Skip. Not a run to its end without a model |
| `--fail-enable`, retry and way out | Reached |
| Governed session right after setup | Reached, at 45 s and not within 30 |
| Bots: chat, group, approval (held, released early, denied, all this turn), "Done with this", Undo, attachment, settings sheet, new bot, new group, archive and restore | Reached. "Always allow" was not pressed. In the sheet I changed only the look |
| Mention | Tried; broken, so no mention was ever sent |
| Sessions: new, tool rows, details, diff, effort, Stop | Reached, with an absolute folder path |
| Changing the model mid-session | Not reached: only one model can be chosen with this stand-in |
| Frame: tabs, rail, panel, resize to the 960x640 minimum, dock | Reached |
| Maximise and minimise | Not reached: no window manager here, so the buttons do nothing |
| Palette | 32 of its commands run, one by one. "Open changes" and "Find" used separately |
| Settings | Every page opened. General, Appearance and Diagnostics touched almost fully; Models, Approvals and Connectors in part. **Not every control was touched**: no sign-ins, "Run it again", "Other computers can send bots here", "Change models" or "Delete" the speech model |
| Store: open, install, remove, each with its hold | Reached (`store-remove` for the last) |
| A mod's theme card | Not reached: the Store lists no mods |
| Failing connector, two relaunches with it on | Reached |
| Engine stopped under the app | Reached |
| Reduced motion: sidebar, pane, Settings, palette | Reached (`reduced`) |
| Light and dark on three screens | Reached |

## My rig, where it could mislead

- With hand-made split presses, the driver left the pointer stuck in `bots` from 44 s. My first tries at "Hold to install" (520-600 s) failed for that reason, **not because of the app**. It worked with a clean press.
- At 669 and 683 s in `bots`, Settings closes because my click missed the dialog.
- In `early`, two file dialogs were open and one path was mistyped. Use `early2` for defect 2.
- At "Larger" and "Largest" my clicks landed off target; the sizes themselves work.
- I run as root, so the app offers "root" as the name.
- `BASELINE-build19.md`, named in the brief, is not in the notebook. I used `reports/baseline/REPORT.md` and the engine report.

## Only his machine can show

A real model's speed and answers, real sign-ins, containers and Docker's install, a system keychain, his GPU and screen at 120 Hz, maximise under his window manager, a microphone, and the Arch package.

## Files

- `pass/<run>/`: `pass.mp4` (real speed), `sheet-NN.jpg` (one frame a second, 30 to a sheet), stills, `events.jsonl`, `host.log`. The scripted passes also have `report.md`.
- To watch first: `read-2` (a clean first run), `early3` (sessions, settings, crash), `bots` (bots, Store, connectors), `skip872key` against `skip19key`.
- `stills/`: the defects by number. `logs/`: the engine's error logs of five runs. `scripts/`: everything used.
- I looked closely at all sheets of `now-1` except the last, and at stills of the other runs. I did not open every sheet.
- The test homes are deleted. All 1,803 recorded processes are gone; only recorded ones were stopped. Nothing in the repository was changed.
