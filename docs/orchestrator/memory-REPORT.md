# Memory at rest

**Host plus UI is over 250 MB in every state: 354 to 482 MB before, 329 to 419 MB after my one fix.**
Of that, about 170 MB is library and program files, so 250 cannot be reached by cheap cuts.

Branch `work/memory`, one commit `2557000e` on `fe1ceaaa`, not pushed.

## Host plus UI

Pss in MB, median of the runs, single runs in brackets. "Before" is CI's image of `6be29396`; "after" is that image with my
release build of the host in it. Each reading is after 60 s untouched.

| State | Before | After | Host before / after | Page before / after |
|---|---|---|---|---|
| 1. First view, new home, setup skipped | **354** (359, 354, 353) | **340** (345, 340, 340) | 133 / 121 | 198 / 195 |
| 2. Home in use, relaunched, nothing opened | **416** (416, 424, 415) | **329** (329, 332, 318) | 209 / 113 | 184 / 194 |
| 3. Long session open | **459** (453, 459, 471) | **372** (372, 387, 370) | 213 / 118 | 226 / 232 |
| 4a. A bot's chat | **434** (440, 430, 434) | **338** (338, 342, 328) | 209 / 112 | 200 / 203 |
| 4b. The room | **434** (445, 434, 433) | **343** (343, 348, 331) | 210 / 113 | 201 / 208 |
| 5. Every Settings page, then the Store, closed | **482** (561, 482, 471) | **419** (399, 419, 580) | 239 / 172 | 221 / 217 |
| 5, but 6.5 minutes after closing | **460** (one run) | **344** (one run) | 239 / 124 | 198 / 197 |
| 6. State 3 after ten more minutes | **459** (one run) | **372** (one run) | 210 / 118 | 227 / 231 |

The network process is 23 MB in all of them. Every run with `Pss`, `Pss_Anon`, `Pss_File` and `Rss` for each process, the
host's and page's memory by mapping, and the DOM counts: `mem.jsonl`. `python3 scripts/tab.py` prints the medians.

- **State 6 is one run on each build, not three** (the brief asks for three). A run of it on the home before its Store was opened
  gave 388 against 386 in state 3. Ten minutes change nothing.
- **States 2, 3, 4 and 6 depend on whether the Store was ever opened.** Before it was: 331, 386, 337, 340 and 388 (one run each).
  The table's "before" is the home after it, three runs of 2, 3, 4a and 4b, because the catalogue stays on disk from then on.
- **State 5's 580** has 260 MB of private memory in the host. I take it for the leftovers of a source being read again at that
  moment (`base/5/1`, 561, was the first read of them all), but I did not prove it. It should go with the items after five minutes.

### Files, private memory and Rss (medians)

| State | Before: anon / file / Rss | After: anon / file / Rss |
|---|---|---|
| 1 | 169 / 181 / 513 | 158 / 177 / 498 |
| 2 | 240 / 172 / 575 | 156 / 168 / 488 |
| 3 | 286 / 172 / 611 | 198 / 169 / 531 |
| 4a | 256 / 172 / 593 | 164 / 170 / 497 |
| 4b | 257 / 172 / 594 | 169 / 170 / 502 |
| 5 | 304 / 174 / 639 | 243 / 171 / 578 |

## The engine's side

346 MB (state 1), 357 (2), 379 (3), 406 (4), 358 (5): one Python process, plus `hx` at 4 to 8 MB each. Unchanged by my fix. After
40 turns in one sitting it was 533 MB, with four code kernels of 20 MB each. There was no connector program in this home.

## CPU over 60 s untouched

| | Page | Host | Engine |
|---|---|---|---|
| State 2, last view Bots (five runs, both builds) | 2.6 to 3.8 s | 1.0 to 1.5 s | 2.0 to 2.8 s |
| State 2, last view a session (one run) | 0.11 s | 0.06 s | 1.8 s |
| State 6 (three runs) | 0.14 to 0.17 s | 0.08 to 0.09 s | 2.3 to 2.5 s |

**With Bots in view the page uses 4 to 6 % of a core at rest, against the plan's 1 %.** `reports/rest/REPORT.md` found the cause on
an earlier head: the boopis mark glances and blinks. I did not trace it again. The runs after the fix are at the high end (page
3.1 to 3.8 s against 2.6 to 3.5); nothing I changed runs then, but I did not look into it.

## The five largest holders

1. **Library and program files, about 170 MB.** The page maps 43 MB of WebKit and 17 of its script engine, the host 12 and 5 more,
   the network process 11. The boopis binary is 25.
2. **The Store's catalogue in the host, about 90 MB at rest and up to 180 after a visit. Fixed.** 38 MB of JSON, 17,780 items, read at
   every launch once the Store had been opened, and never let go.
3. **The page's own private memory, 100 to 150 MB.** Its script heap is about 25 MB of it (20 page, 5 orb worker, from the script
   engine's own log with the long thread open). The long thread adds about 40 MB for 5,000 elements. I could not split the rest.
4. **The software graphics driver, about 50 MB** (LLVM 22 + 18, Mesa 7 + 3). This machine has no GPU. What his driver takes is unknown.
5. **Settings and the Store stay built after closing: about 35 MB in the page after a minute, about 15 after 6.5.** 2,826 of 3,128 elements are
   then hidden.

Not worth work: no images are loaded, and 5 of the 8 font files are, all in use.

For the engine: its code is about 170 MB once imported, and its list of every model (7.4 MB of JSON) about 48 MB each time it
is parsed (both weighed outside the app). At each start it registers 9 image, 4 video, 11 web and 3 browser providers; its log then
says that image, video, speech and browser-control tools are unavailable.

## What I changed

- The host keeps, for each source, only when it was read, how many items it has and what was taken down. The items are read when the
  Store is used and let go five minutes after their last use. An install reads the source's own record from the file.
- The allocator returns free pages 30 s after the start and when the items are let go: 12 MB in state 1 (46 to 34 private, one run
  with only that).

**One cost he could notice: the first opening of the Store in a launch, or after five idle minutes, reads the file.** Time until its rows
show: 343, 281, 410 ms after, against 280, 281, 492 before. Later openings: 151, 147, 119 against 213, 151, 308.

**Same screen.** I walked the front page, four searches, two items and one install review on both builds: every text is identical and
the dialog's pixels match to 99 to 100 % in the three pictures I compared (`pass/vn3`, `pass/vo3`). I did not try an actual install or a
refused item in the app; the unit tests cover both.

Checks: `cargo test -p boopis-host --lib` 1,668 passed, 2 ignored (they need a running engine or an ssh server); clippy is clean and `scripts/check.sh` passes. No UI file changed, so no UI tests beyond that script's.
The timings and the after column come from a build of the same code; only comments changed between it and the commit.

Tried, no gain: WebKit's smallest cache model (page 187 and 236 MB, against 184 to 186 and 217 to 236).

## Proposals, not done

| What | Expected gain | Risk |
|---|---|---|
| Drop the closed Settings pages and Store from the page | about 15 MB once settled, after they were used; not measured alone | They open slower and forget scroll and typed text |
| Draw only the part of a long thread near the view | most of about 40 MB with 40 turns | Find, selection and scrolling must keep working; large change |
| Let the boopis mark rest | no memory; most of the CPU at rest with Bots open | A visible change, his to decide |
| Upstream: keep the engine's model list as an index, load media providers on first use | up to 48 MB for the list; providers not measured | The engine's to do |
| Restate the budget as private memory (`Pss_Anon`) | none; a number the code can move | He has to agree. After the fix it is 156 to 243 |

## How it was measured

- **The home:** the first run was played through with the stand-in Claude (which made kai), then 10 sessions, Juniper and a room with
  kai and Juniper. Three bots with boopis. The long session has 40 turns: 40 messages, 40 step folds with 120 steps, 40 answers, 80 code
  blocks and a card of 80 changed files with their counts. That card stands for the diff; no line-by-line diff was open.
- **Processes** were found by walking down from the app's own process, plus those the harness recorded that had left the tree.
- **The harness draws without compositing.** One old-build run with compositing on, in software, gave 677 MB in state 2 and 781 in state 3,
  almost all of it in the page. What his GPU does to these numbers is unknown, and it could be large.
- Other agents were building at the time (load 1 to 8, 12 once).

## Things to know

- I ran `scripts/setup-hooks.sh` though the clone was already set up. It writes the documented identity and hook path to the clone's
  configuration; its last step failed because I was in a subfolder. My attempt to read the setting back was refused: "Permission to use
  Bash with command ... has been denied." I did not look it up another way. The commit carries his identity.
- The harness stops any process whose command line names the test home, including a queued run of the same home. It ended three of
  my own waiting scripts. My copy passes the home in a variable instead (`HOMEDIR`).
- Everything I started has stopped. The test homes, both copies of the app and my release build are deleted.
