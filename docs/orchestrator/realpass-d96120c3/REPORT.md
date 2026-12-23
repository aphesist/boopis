# Second pass, d96120c3 (CI run 51410035107)

## Verdict: No. One fix away from yes.

Of the 24 first defects 20 are gone, 3 are changed for the better and 1 is still there. I found nothing that loses files. What stops me is old, and he would meet it on the second day.

What he would meet first:
1. **Every Supervised session stops answering after a restart.** Quit, open the app, write in yesterday's session: each message gets "Governed mode runs only on frontier models (…), and this session runs opus, which is not one". Supervised is the default and Claude is his likely model. Build 19 and this morning's build do the same.
2. **Settings, General, "Bots: Run it again" locks the app with nothing to answer in sight.** The question is about 650 px above the visible part. 2 of 2.
3. **"Superpowers", on the Store's first page and recommended by boopis, cannot be installed**: ".opencode/INSTALL.md: this file deletes the home folder".

With 1 fixed I would say yes. 2 and 3 can follow the same day.

## The first report's defects

Stills are `stills/<number>*.png`. Runs are under `pass/`.

| # | Now | Seen |
|---|---|---|
| 1 hidden answer | **Gone.** Three replies in a row 31 px clear of the composer. A reader scrolled up kept the place and got "New messages". A room opened at NEW | `b1`, `last` |
| 2 home folder | **Gone**, by the folder dialog | `s1` 77-88 s |
| 3 Skip after a refused key | **Gone**, 2 of 2, in the app after about 6 s | `skipkey1`, `skipkey2` |
| 4 typing after `@` | **Gone** in chat, room, session, dock; `/` and `$` too; Escape then Enter sends | `b1` |
| 5 engine dies | **Gone** in Full access: Retry sends it, the next message works, a cut turn says why. In Supervised it recovers into new defect N1. A bot's chat has no Retry, and the unsent message is gone after a relaunch | `b2` 346-438 s, `s1` 249-318 s |
| 6 Later, relaunch, Bots | **Gone.** Bots only greets; Sessions and Settings stay free | `g1` 82-88 s |
| 7 dialogs behind Settings | **Gone**, both dialogs | `b1` 364, 367 s |
| 8 Undo without git config | **Gone.** See "Paths" | `s1` |
| 9 made-up key | **Gone.** Refused with the reason, still in the form. The field is emptied, so a typing slip means typing it all again | `b1` 459 s |
| 10 "is replying" | **Gone** within 6 s, Stop too | `b1` 120-138 s |
| 11 cannot change a file | **Changed, as described**: the new-session page, the thread and the menu say it. The app still has no place to set or trust a gate | `s1` 95 s |
| 12 Full access default | **Gone** | `s1` 119 s |
| 13 "Untitled session" | **Gone** | `s1` 109 s |
| 14 ship that wrote nothing | **Gone**: "1 change not written", also after a relaunch | `s1` 166, 234 s |
| 15 stale hand-off line | **Gone** | `s1` 71 s |
| 16 failed connector | **Gone**, one leftover: N6 | `b1` 411-447 s |
| 17 Stop's words | **Gone** | `s1` 188 s |
| 18 install card | **Changed, much better**: readable. "Take care" three times over, and event names such as PreToolUse | `b1` 890 s |
| 19 busy button | **Gone** | `b1` 79 s |
| 20 Skip with no model | **Better**: answers at once, no empty page, 12-13 s to the app | `skip1`, `skip2` |
| 21 bot settings' words | **Gone**: no engine word in the whole sheet | `b1` 719 s |
| 22 Store items for another app | **Still there**: "theme" gives 22 results, 7 of the first 14 named after the engine, first "Hermes Themes Pack" | `b1` 737 s |
| 23 file will not open | **Gone** | `s1` 179 s |
| 24 two panels | **Gone** | `b1` 710 s |

**Rough items**
- Gone: dead dock commands, second theme command, placeholder, Find's marks, empty rule, attachment path, notice over "No microphone found", Undo card out of view, "recommended" on the wrong row, Arguments before Command (that form not opened again; the catalog's form is in order).
- Still there: "Done. applied" after Undo of a team; uneven gaps (wide around "You denied it"); the sidebar's "you" after giving a name.
- Not run again: the look of an archived bot in its group, old messages after a new look, the model menu, a press on Next lost to a reply, a notice that holds the keyboard focus, an installed skill's name.

## New, worst first

"Old" = seen in build 19 or this morning's build, or the code is unchanged since then.

| # | What | Where | Old? |
|---|---|---|---|
| N1 | **A governed session is refused for good after a relaunch or an engine restart.** Both homes I tried on this build, every time. New sessions work. By reading: the plugin knows "opus" as Claude Opus 5.5 only together with the provider, a reopened session has no provider, and the place that fills it in runs after an answered call, which a refused turn never reaches (`hooks.py:253`, `:504`, `frontier.py` `_resolve_alias`). So I do not think it is my stand-in. Not proven with a real Claude | `s1` 281-365 s, `gov-new` 106 s | **Old**: `gov19` 131 s, `gov872` 108 s |
| N2 | **"Bots: Run it again" hides its question.** The greeting goes above a long chat; tabs, list, search and composer row look normal and are held. The composer says "Type your answer". Scrolling up finds it | `b1` 643-664 s, `last` 70 s | Not known: my comparison failed |
| N3 | **Superpowers refused with a frightening, probably false sentence.** The rule looks for `rm -rf ~`, so any `rm -rf ~/.config/…` line counts (`store/stage.rs:570`). I did not see the file itself | `b1` 808 s | Old: rule unchanged |
| N4 | **With no model the app names the wrong cause.** The new-session page shows a model called "smart", then: "Not sent. Supervised is not available." | `nomodel` 51-58 s | Not known |
| N5 | **A bot's name in another bot's coloured bubble cannot be read**: purple on teal, both themes. Hidden until now because no mention could be sent | `b1` 168 s, `t1` | Not known |
| N6 | After a refused switch-on, a connector's switch stands **on** beside "off" until the page is drawn again | `b1` 447 s | Likely new |
| N7 | In Supervised a worker whose change was refused still shows "done" and "add now adds." Only a small "1 call refused" further down says otherwise. (The sentence is my stand-in's; the "done" is the app's) | `g1` 193-374 s | Not known |
| N8 | Install card and Settings say plugin hooks run "once you trust the plugin" or "once approved". **I found no place to do that**, and with the project's switch off no hook ran | `b2` 124-197 s | Old |
| N9 | At 960 px the title pill lies half over the open details pane, with the dock behind it | `t1` | Not known |
| N10 | Raw text left: the connector's review card (configuration lines, one long paragraph, "goes to your keychain" while keys are in an encrypted file); the Store's result ("write the portable plugin"); "for default" | `b1` 409 s, `b2` 30 s | Old |

Smaller:
- "Without containers" is a switch that cannot be turned off and says nothing.
- "Change models" has no way out but choosing one; Escape does nothing.
- Ctrl+F does nothing in a bot's chat, though the keyboard page lists it.
- The Store says "0 installed" and offers "Get" for a connector already added.
- A stopped turn says "Model unknown" after a relaunch.
- A cut turn shows two lines, "The reply was stopped." and the engine's.
- With no model, "How careful" preselects Auto-accept edits; with Claude it preselects Supervised.
- A receipt ("Made kai", "Done. applied") stays below newer messages.
- During the replayed walk the dock is bright while the rest is dimmed.
- After a refused install the page has only "Back".
- The app reads a project's gate once: after it was trusted, the page still said "until you trust its gate" until a relaunch.

## Paths nobody had reached

| Path | Result |
|---|---|
| Mention in a room | Run. **The named bot answered, and only that one** |
| Mention in a bot's chat, a session, the dock | Run: typed, picked, sent. **The open bot or agent answers, not the named one.** The menu says "The bot you name won't see this chat." Passing it on is the model's job; my stand-in does not do it. Shown as plain "@juniper" in session and dock |
| Gate command, Auto-accept edits | Run. **The worker shipped in 2 s**; Undo and Undo of the Undo gave the same bytes |
| Gate command, Supervised | Run three times. **Does not ship**, as you said |
| Undo, no git configuration | Run, hashes compared: change, Undo (my own uncommitted line kept), Undo of that. A hand edit in between: refused, naming the file, nothing touched. After a relaunch: put back |
| Connector, failing `npx` | Run: off, with the reason |
| Connector, working `npx` | Run: 1 tool, off and on again |
| Plugin with a hook | **Half.** hookify installed and removed in a running turn; the session went on. Its hook never ran before the removal, so "stops at the next event" is not shown (N8) |
| Settings | Every switch, choice and page pressed, there and back, except below |
| Maximise, restore, minimise | Run and working, under a small window manager I wrote. His own is not tested |

**Settings not pressed:** the sign-ins (no real accounts); "Other computers can send bots here" (it would turn on SSH here); Download and Delete of the speech model (needs the network); "Restart to switch" and Integrated; "Restore defaults"; WebKit GPU page; Rotate token. "Install Docker" was pressed: this machine cannot ask for a password, and the row then says what to do by hand.

**Sizes and themes:** the main places in light at 1440x900 and 960x640, dark at 1440x900, and a full first run in dark at 960x640. No first run in light.

## Timings

Median (range), number of runs.

| Flow | d96120c3 | Load | 872e784e | Build 19 |
|---|---|---|---|---|
| Fresh start | 1.55 s (1.3-1.8), 6 | 2.2-2.8 | 1.9 (1.4-2.1) | 1.3-1.6 |
| Hello | 9.6 s (9.1-10.9), 6 | 0.2-3.1 | 9.3 | 23.5 |
| Model page, pressed at once | 14.0 s (12.6-15.2), 3 | 0.2-3.1 | 12.3 | 23.3 |
| Model page, after 12 s of reading | 3.8 s (3.3-4.2), 3 | 1.5-3.1 | 3.7 | - |
| Team plan | 3.2 s (2.9-3.6), 6 | 0.2-3.1 | 2.9 | 4.8 |
| One bot's build | 11.0 s (10.5-12.8), 6 | 0.2-3.1 | 10.9 | 39.2 |
| Relaunch alone | 12.0 s (11.1-12.7), 4 | 3.7-5.2 | 11.9 | 14.3 |
| Relaunch inside the pass | 11.7 s (11.7-11.8), 3 | 0.2-3.1 | 10.1 | - |
| Start with no engine running | 10.7 s, 1 | 3.2 | 10.2 | 16.1 |
| Relaunch, connector on and now failing | **20.1 s** (19.3-21.2), 3 | 1.2-1.8 | not comparable | 20.9 |
| New bot from "+" | 10.2 s, 1 | about 1 | 9.4 | 37-45 |
| Skip setup, no model | 12-13 s, 2 | 1.9-2.3 | 13.0 | 15.5 |
| Skip setup after a refused key | about 6 s, 2 | 1.6-1.9 | never | 4 |

Engine commands: Hello 4, Model 1, Plan 0, Build 4, Relaunch 3, whole first run 15. The same as this morning (build 19: 137-139).

60 s untouched, 3 runs: web process 3.8 s of CPU (3.5-3.9), host 1.4 s (1.3-1.5). This morning 3.3 and 1.3; build 19 about 10 and 3. Memory: 123 MB host, 229 MB web, 23 MB network.

I see no slowdown I would call real. The load differed between the runs.

## Motion

- Diagnostics here: "Motion in use: Small moves only. The processor draws this window." With `BOOPIS_MOTION=full`: "Full. Set by BOOPIS_MOTION."
- With full motion, **nothing is broken or left overlapping.** The longest frame of each move was 18-40 ms, 60 for Settings opening and 88 for the Store.
- What I would notice: closing the sidebar or the details empties it at once and then an empty strip shrinks. Settings lets the page show through for one or two frames, so two texts overlap. The Store opens empty and fills about 0.3 s later.

## Only his machine can show

A real Claude's answers (and N1 with it), sign-ins, containers, the system keychain, motion on his GPU, his window manager, a microphone, the Arch package.

## Where my rig could mislead

- The model is a stand-in. Session names, "add now adds." and who passes a mention on come from it.
- After my right-click the test driver stopped sending real presses, so two holds on "Hold to install" did nothing. After a restart the same hold worked. Not a defect. The bot row's right-click menu is therefore not tested.
- I trusted the gate by writing to the trust store, since the app has no control for it.
- Starting this morning's build on a home of this build sent it back into setup, so N2 has no comparison.
- Hook runs were looked for by sampling processes ten times a second and in the engine log.

## Watch first

`pass/s1` (sessions, Undo, N1), `pass/b1` (bots, mentions, Settings, Store, N2, N3), `pass/g1` (the gate), `pass/small` (first run at 960x640), `pass/motion`. Each has `pass.mp4` and `sheet-*.jpg`, one frame a second.

All test homes are deleted. No process I started is running. The repository is unchanged.
