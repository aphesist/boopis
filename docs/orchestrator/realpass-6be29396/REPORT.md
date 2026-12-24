# Fourth pass: yes, send it

Build `6be29396` (CI run 51524788088). Compared with `0736ccf1`, the build he has. Stand-in Claude throughout.
When I finished, 29 CI jobs were green, 2 were skipped and 1 was still running. Wait for that one.

Nothing I met loses or writes a file without a yes. The one new thing he may trip on: **quitting while a worker's question is open makes the next start take 41 s instead of 11.**

Recordings: `pass/<run>/pass.mp4`, `sheet-*.jpg` (one frame a second). Stills: `stills/<item>-*.png`.

## 1. His first minutes (`up1`, 27-50 s)

A home made and used with `0736ccf1`, its engine still running, then this build over it. Load about 1.

| Second | What he sees |
|---|---|
| 1.3 | "Getting boopis ready", then "Unpacking boopis's engine" with a percentage |
| 3.6 | "Starting", 7.2 "Restarting boopis's engine", 15.6 "Checking that boopis answers" |
| 19.7 | The app, "Updated the engine to this version." |
| 21.4 | I write in yesterday's Supervised session |
| 23.0 | **Answered**, once in the thread and once at the model. No Retry |

No first run, nothing held, kai and the long chat are there. As before, no word during the wait says that it is an update.

## 2. A Supervised worker (`up1`, from 185 s): works, and it is clear what he allows

The row names the file, shows the lines removed and added, and says "Waiting for you". The sidebar puts the session under "Needs you". File hashes compared each time.

| What I did | Files | What the thread says |
|---|---|---|
| Hold to allow once | Changed, only after the yes | "Allowed once 06:33", worker "done", Undo |
| Deny, button | Same | "Denied", "You denied it." |
| Deny, by typing | Same | My words quoted on the row, and answered |
| Stop while it waits | Same | "stopped", "It was stopped before you answered." |
| Stop during a 14 s gate | On disk, then put back, same bytes | "It was stopped before its change was kept." |
| Nobody answers | Same | Ends at exactly 300 s: "Nobody answered in time." |
| Always allow this session | Changed | The next file change is not asked. **Running code is still asked.** After changing the step and back, a change is asked again |
| Three files, one of 400 lines | All three, 400 lines written | Each file on its own; the long one folded, readable to its last line |
| Quit and relaunch | | Every outcome reads the same |
| Auto-accept edits | Changed | Not asked; its code still is |

The question also holds together in the light theme at 960x640.

What could be better:
- After Stop during the gate the row goes on saying "running" until the gate ends (about 12 s here). Nothing shows that the press was taken.
- After Stop or no answer, the question's card reads "asked during the turn, lapsed, Change calc.py?" and the diff is gone. An odd contrast with the clear words under it.
- Nothing in the thread says that the gate ran and passed.
- "add now adds." after a denial is my stand-in's fixed sentence, not the app's. How a real Claude words it is not known.

## 3. The first run (`new0`, `sknew`, `first`)

Clean to the end, no problem reported by the script. "Skip setup" at the model page leads to the app with no model, and a message then says so. After "Use Claude" and "Later", a message sent the moment a session could be written in was answered in 1.9 s. It was not refused.

## 4. The rough list (`r1`): all fixed

- **"Bots: Run it again"** asks at the end of the long chat, in view. Scrolled away, "Waiting for you" brings it back.
- **Superpowers** reviews and installs. The two folders it deletes are named first. I installed the listing by Anthropic that the search puts first; the recommended card I opened as far as "Hold to install".
- **A mention in kai's coloured bubble** is readable, in the bubble's ink.
- **A connector's switch** says "testing", ignores a second press, and moves when the answer is there.
- **The title at 960 px** ends at 551, the pane begins at 604.

## 5. The rule by name (`up1`, about 700 s): holds

In kai's rules, deny `terminal(shuf *)`. Both `shuf` and `/usr/bin/shuf` are refused: "refused. A rule blocks it." The rule was written into kai's configuration file, since the app has no form for it. In a coding session there is no terminal tool, so the same rule there was not tested.

## 6. Nothing else broke (`r1`)

Ship on Full access, Undo and Undo of it (same bytes); Find; the palette; all nine Settings pages; the engine killed under a session, Retry sends once; a room with a mention, answered by the named bot; a connector added and tested. All good, one run each.

## 7. Timings, one sample each, load 0.1 to 1.3

| | 6be29396 | 0736ccf1, same morning | 0736ccf1, last night |
|---|---|---|---|
| Hello | **6.2 and 7.6 s** | 13.6 and 9.3 s | 9.1 s |
| Use Claude, pressed at once | **7.0 s** | 14.3 s | 13.5 s |
| Skip setup | **7.5 s** | 13.5 s | - |
| One bot's build | 11.6 s | 10.5 s | 8.7 s |
| Relaunch | 10.1 to 10.8 s | - | 11.4 s |
| The update over his home | 19.7 s | - | 45-50 s, from build 19, busier machine |

The first run is about half as long. A relaunch is not faster.

## New or bad, worst first

| # | What | Against 0736ccf1 |
|---|---|---|
| 1 | **Quit with a worker's question open: the next start takes 41.4 and 40.6 s** (2 of 2), against 10.6 s. "Waiting for boopis's engine" all that time. The engine's log shows it waiting 30 s at its stop for that worker. Nothing is written; the thread then says only "stopped" | **New to meet**: a worker could not wait for him before. The engine's 30 s wait is probably old |
| 2 | No sign that Stop was taken while a gate runs | New |
| 3 | "lapsed", "asked during the turn" on a stopped or unanswered question | New |
| 4 | The Store's review of Superpowers says "28 more findings are not shown" and also "they are listed with the plan". Further down "Check of its files" is a wall of file names | Partly new: it could not be opened before |
| 5 | The new-session page names the model "smart" for a tenth of a second on each start | Not compared |
| 6 | At 960 px the hint "Your words decline the request" is cut off | New |
| 7 | After a relaunch a bot's refused command is gone from its chat; only its answer stays | Not compared |
| 8 | A connector just tested as connected still says "not connected yet" | Old |

## Not reached

- The question's masked text, a long deletion, and a change too long to be asked about.
- A rule on a command in a project's Claude permission rules.
- An engine killed while a question is open.
- A first run in the light theme.

## Only his machine can show

What a real Claude does after a denial; a gate that takes minutes; the update's time on his disk; sign-ins, keychain, GPU and window manager.

**Watch first:** `pass/up1` from 185 s (the worker), then `pass/r1` from 10 s.

Test homes and my copy of the app are deleted. Nothing I started is running. The repository is unchanged.
