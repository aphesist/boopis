# Baseline of build 19: where the time and the jank are

App: AppImage of release run 49731238782 (sha256 dd49d794...), extracted, run on 23 Dec 2026, 06:03-06:44 UTC.
UI frame numbers: CI run 49789789990 (HEAD b5307e9d). All paths below are under this report's folder unless they start with `apps/` or `docs/`.

## The answer

**The waits are engine command-line starts, run one after another, and engine restarts. They are not drawing.**
One `hermes config get` costs 0.6-0.7 s, and the host runs one per settings key. Hello runs 19 engine commands, the model page 16, one bot's build 34.
A relaunch takes 14-22 s because the engine is always restarted and the page waits for everything.
**The jank is mostly one-frame cuts**, not a low frame rate: opening a chat, "Done with this", and closing Settings, Store and the palette replace the view in one frame. Presses themselves react fast.

## Conditions (read before using a number)

- 4 cores shared with other agents. Load average was 2-9 before 06:23 and 5-12 after 06:33. It was never a quiet machine.
- The lead's cargo build ran 06:23 to 06:33:42. Taken during it: the end of pass p3 (video from about 154 s: the last part of its team build and everything after), `lat1`, and the first `cli_bench`. **Re-taken after it:** CLI cost, plugin import, press latency, relaunch (`launch-warm3`), and a full pass (`p4-retake`). The retakes ran under *more* load from other agents than the originals, so they are not cleaner; both are shown.
- The rig: Xvfb, no GPU, `WEBKIT_DISABLE_COMPOSITING_MODE=1`, 1440x900 at 1x, ffmpeg recording, a stand-in model that answers at once.
- The AppImage was extracted first (no FUSE), and the disk cache was warm. The cost of mounting the AppImage and of a first read from disk is **not** in these numbers.

## 1. Launch (seconds from the boopis process's start)

| Case | n | Window mapped | First paint | Interactive | Load |
|---|---|---|---|---|---|
| Fresh home, to "Let's start" | 3 | 0.15 / 0.16 / 0.22 | 1.03 / 1.30 / 1.42 | **1.11 / 1.31 / 1.50** | 2.4-2.7 |
| Relaunch, no connector | 4 | 0.11 / 0.13 / 0.15 | 1.43 / 1.58 / 1.94 | **14.0 / 14.3 / 18.3** | 7-9 |
| Relaunch, a connector that cannot connect | 4 | 0.10 / 0.11 / 0.14 | 1.33 / 1.50 / 1.56 | **20.2 / 20.9 / 22.0** | 3.6-5.9 |
| Existing home, no engine running (as after a reboot) | 1 + 1 | 0.30, 0.18 | 1.34, 1.45 | 16.1 (no connector), 18.8 (connector) | 8.1, 2.9 |
| Retake 06:37, no connector: relaunch | 3 | 0.16 / 0.18 / 0.19 | 1.17 / 1.65 / 1.95 | 15.2 / 16.8 / 20.4 | 9-10 |
| Retake 06:37, no connector: no engine running | 1 | 0.22 | 2.26 | 23.1 | 8.7 |

(min / median / max.) Unpacking the runtime is not part of launch: it starts at "Let's start" and takes 1.2-2.2 s.

On screen, fresh home (`launch/cold-2-strip.jpg`, 30 fps): empty dark ground for about 0.65 s; then **"Getting boopis ready" for one frame, then an empty frame, then Hello**. That flash reads as a glitch. It was in 2 of 3 launches' page timelines.
On screen, relaunch (`launch-warm2/relaunch-sheet.jpg`): empty ground to about 1.5 s, then "Getting boopis ready / Waiting for boopis's engine" with no change of words and no progress for 12-20 s, then the whole app at once.

## 2. Where the relaunch's seconds go

From `procs.jsonl` (each process's kernel start and end) and the engine's `agent.log`. Typical run without a connector, 14.4 s:

| From-to (s) | Stage | Whose |
|---|---|---|
| 0-0.4 | window, `hermes --version` | host |
| 0.4-2.0 | `gateway stop --yes`: the running engine is stopped, because it holds the previous run's token (`hermes/lifecycle/admitted.rs:56`, DECISIONS.md:1230) | boopis's design, the engine's cost |
| 2.0-8.7 | `gateway ensure`: the engine boots (67 plugins found, 1.0-1.9 s of tool-server discovery, web server) | engine |
| 8.6-9.5 | a second `gateway ensure` | host |
| 10.1-13.9 | **10-12 engine commands at once** (`config get` x8, `plugins list` x2) fighting for 4 cores: 3-4 s for what takes 0.7 s alone | host |
| 14.4 | the app is shown | |

- In all 10 launches made before 06:23, the app appeared 0.3-0.7 s after that batch ended. The UI's `ready` waits for six reads together (`ui/src/host/live-provider.ts:872`), and one path to the batch is `models_view` (`setup/mod.rs:610`). I did not isolate which read is the last one.
- **A connector that cannot connect holds every engine start for 8.3-9.1 s** (6 starts of 6 after it was added, against 1.0-1.9 s without). The engine tries it three times before it goes on (`gateway/run_bootstrap.py:680`, `engine-logs/p8dkdhq0/kai-errors.log`). The one tested is Context7, which the first run itself offers.

## 3. The first run's waits (seconds)

| Wait | p1 | p2 | p3 | p4 (retake) | min / median / max | Where it goes |
|---|---|---|---|---|---|---|
| Hello | 20.5 | 22.4 | 33.4 | 24.6 | 20.5 / 23.5 / 33.4 | unpack 1.2-2.2; then 19 engine commands in a row: 19.3 of p2's 22.4 s |
| Model page | 18.4 | 23.0 | 23.5 | 34.7 | 18.4 / 23.3 / 34.7 | p2: 16 commands, 9.5 s; engine stop and start 11 s; the check that it answers |
| Team plan | 4.8 | 4.8 | 4.6 | 6.2 | 4.6 / 4.8 / 6.2 | a model turn (stand-in) and `boopis team plan` 1.8 s |
| Build of one bot | 66.5 | 43.1 | 33.5 | 52.1 | 33.5 / 47.6 / 66.5 | 34 engine commands (25 `config`): 40.0 of p2's 41.5 s. "It was prepared" is 29-61 s of it |
| All four | 110 | 93 | 95 | 118 | | |

- p1 also added a connector during the build. p3's build ran partly during cargo.
- Making the bot's profile, the engine's real work, takes 0.8-1.1 s. The rest is `bots/mod.rs` `prepare` (from line 676) reading and writing settings one key per process, then four `hermes -p kai tools enable/disable` runs, 8 s, started from the engine's side.
- **None of this is the model.** The stand-in answers in about 0.3 s. With a real model, the model page's check, Try it's reading and the team plan get longer by an amount I cannot measure here.
- "kai is ready" to "Done with this" in the recordings (about 15 s) is the test driver waiting, not the app.
- The tour and its countdowns take about 37 s (p1: 62 to 99 s) by design, with the app locked. That is pacing, not slowness, but it is time a person waits.

## 4. The UI at rest and in motion

**Bundle** (HEAD's desktop build in a copy; `scripts/bundle.py`, `scripts/modules.mjs`)

| | Files | Size | gzip |
|---|---|---|---|
| JS | 69 | 1,955 KB | 672 KB |
| CSS | 24 | 221 KB | 43 KB |
| Fonts (each as .woff and .woff2) | 68 | 1,200 KB | |
| Source maps, also inside the shipped binary (56 names found in it) | 56 | 6,433 KB | |

`index.html` asks for 34 files, 1,560 KB, before the first view. Largest modules: boopis-logo 77 KB, orb-avatar 69 KB, data/providers 52 KB, noVNC 183 KB in total (loaded later). About 60 KB of mock data (`src/data/mock-*`) is in a chunk the desktop app loads at start.

**At rest, 60 s** (`scripts/rest_probe.py`; p1 after its relaunch / p2 after the first run; one sample each, before 06:23)

| | Value | Budget |
|---|---|---|
| DOM elements | 599 / 702 | none set |
| Host RSS | 189 / 204 MB (PSS 121 / 134) | |
| Web process RSS | 260 / 320 MB (PSS 197 / 256) | |
| Network process RSS | 51 / 51 MB (PSS 23 / 23) | |
| **Host + UI** | **500 / 575 MB RSS; 341 / 413 MB PSS** | **< 250 MB: over** |
| Engine | 349 / 465 MB RSS, about 2% CPU | |
| **CPU, nobody touching it** | **web process 16-17%, host 5%** of a core | none set |

The idle CPU is on the web process's main thread (13-15%), with frames still being produced 60 times a second. The orbs' drift is the likely reason: CI's rest journey has it at 19% of a core in the worker plus 22% on the main thread for 33 orbs. I did not switch the orbs off to prove it in the app.

**Motion, WebKitGTK (`webkit-cpu`), CI's own numbers** (full table: `ci-journeys.md`)

| Journey | p50 | p95 | max (ms) | Frames over 16.7 ms | Worst one-frame jump |
|---|---|---|---|---|---|
| J2 Sessions/Bots switch | 11 | **57** | 96 | 13.2% | title pill 162 px |
| J4 scroll 60 messages | 14 | **36** | 55 | **39.6%** | - |
| J14 resize | 11 | 31 | 55 | 17.9% | pill 240 px |
| J7 sidebar | 10 | 42 | 49 | 12.8% | sidebar 116 px |
| J8 Settings | 10 | 20 | 45 | 11.5% | **dialog 700 px, closing** |
| J6 bot panel | 9 | 38 | 48 | 9.2% | pill 178 px |
| J9 menus, palette | 9 | 16 | 116 | 2.9% | palette 520 px, closing |
| J13 Store | 9 | 17 | 82 | 4.0% | dialog 640 px, closing |
| J3 open a bot | 8 | 16 | 20 | 0.2% | chat column 170 px |

CI's goals: 50 fail, 10 pass on webkit-cpu; 45 fail, 30 pass on chromium. In chromium every journey holds 59-60 fps, and the same one-frame jumps are there: **the jumps are in the code, not the renderer.** No local journeys were run; CI's were enough.

**In the real app at 30 fps** (`motion/key-transitions.jpg`, `scripts/runs.py` on p3)

| Moment | What I saw |
|---|---|
| Open kai, open boopis | whole chat replaced in **one frame** |
| "Done with this" | card gone and thread moved in **one frame**, then a second jump when Undo appears |
| "Let's start" pressed | the button is swapped for the progress line in one frame |
| Try it to Sessions | text gone within about 3 frames, then a mostly empty view that fills over 0.7 s |
| Hello to model, hand-off to Bots, the goals and place cards, build done | real motion, 8-17 frames |

## 5. Press to reaction (`lat2`, after cargo, 5 rounds, ms, measured in the page)

| Control | Press to first drawn change | Click to first drawn change |
|---|---|---|
| Sessions tab | 19 / 24 / 27 | 64 / 100 / 143 |
| Bots tab | 24 / 30 / 32 | 45 / 62 / 74 |
| Open kai | 25 / 26 / 36 | 35 / 54 / 72 |
| Open boopis | 9 / 15 / 18 | 95 / 121 / 204 |
| Settings | 18 / 22 / 27 | 102 / 128 / 156 |
| Store | 11 / 16 / 24 | 72 / 97 / 163 |
| Search | 13 / 15 / 24 | 50 / 72 / 106 |
| New (+) | 12 / 18 / 22 | 35 / 52 / 59 |
| Sidebar, details panel (open) | 9 / 21 / 26, 10 / 16 / 23 | 53 / 67 / 105, 35 / 50 / 87 |

The first drawn change can be a pressed state, and any DOM change on the page counts, so these are lower bounds. In four full passes every press but one reacted within 1 s; the exception, clicking into the composer, only places a caret, which the driver does not look for.

## 6. Plugin import and `hx`

- Importing the plugin package: **12 / 13 / 14 ms** (retake). It is lazy: 1 boopis module loads. Its import plus registration inside the engine's own start is **at most 0.23-0.36 s** in 10 of 14 starts, 0.53-1.01 s in four (first starts or a loaded machine). That window also holds the engine's own work, so whether the 150 ms budget is met in the engine is **not settled**.
- `hx`: benchmarks exist (`crates/hx-pack`, `hx-txn`, `hx-mods`, `tests/perf.rs`), but they need a release `cargo test` build, which the brief rules out while the AppImage is available. **Not measured.**

## Against the budgets (STANDARDS section 6)

| Budget | Measured | Verdict |
|---|---|---|
| Window to interactive, engine running: < 800 ms | 14-22 s; 1.1-1.5 s even with no engine involved | **missed by about 18 times** |
| Attach to a running gateway: < 300 ms | never happens on a relaunch: the engine is restarted | **not reachable as built** |
| Motion: every frame < 8.3 ms, none > 16.7 | p50 8-14 ms, p95 16-57 ms on CI | missed; the rig cannot show 120 Hz |
| Idle memory, host + UI: < 250 MB | 341-413 MB PSS, 500-575 MB RSS | **missed** |
| Plugin import: < 150 ms | 13 ms for the package; registration not separated | unsettled |
| Proxy overhead, `pack`, `ship`, ledger append | - | not measured |

## The ten largest causes, ranked by seconds, then by how often they are seen

| # | Cause | Evidence | Likely fix | Whose |
|---|---|---|---|---|
| 1 | **A bot's build sets up its settings one engine process per key** | 34 commands, 40 of 41.5 s (p2) | read the settings once (`config get --json plugins` already returns a subtree); write them in one step or over the running gateway's `config.set` (listed in PROTOCOL.md:124; whether it takes these keys is unchecked) | boopis; the 0.6 s per start is the engine |
| 2 | **Hello does the same** | 19 commands, 19.3 of 22.4 s | the same; or ship the private home already configured | boopis |
| 3 | **The engine is restarted at every relaunch** | about 8 s: stop 1.5-2.4 s, start 6-7 s | let a gateway survive a relaunch by keeping its token safely across runs. This is a security decision (ADR-0061), not a tweak | boopis's design; the start time is the engine |
| 4 | **The model page restarts the engine and runs 16 more commands** | 11 s + 9.5 s of 23 s | write the model before the engine's first start, so it starts once | boopis; the start is the engine |
| 5 | **One broken connector holds up every engine start** | that step takes 8.3-9.1 s instead of 1.0-1.9 s, 6 of 6 starts | do not leave a connector enabled that failed its test; the engine's retry cannot be changed | the engine, avoidable by boopis |
| 6 | **The relaunch page waits for a burst of 10-12 commands, and for all reads together** | 3-4 s (up to 6 s), then the app 0.3-0.7 s later, 10 of 10 | show the app from its last known state at once and fill in; fewer commands | boopis |
| 7 | **A wait that does not say how far it is** | the same words for 12-20 s on relaunch; "Making kai 0 of 1" for 30-60 s | stages the host already knows, in the page | boopis |
| 8 | **One-frame cuts** when opening a chat, finishing, and closing Settings, Store, palette | real app at 30 fps, and CI in both engines | give these the motion the good transitions already have | boopis |
| 9 | **Heavy frames in tab switch, scroll, resize, sidebar, panel** | p95 31-57 ms; 9-40% of frames over 16.7 ms on webkit-cpu; at most 0.4% in chromium | less repainted area per frame; needs a look on a real GPU first | boopis, made worse by the rig |
| 10 | **First paint about 1.3 s after start, with a one-frame flash of the wrong page; and constant idle work** | 0.65 s of empty ground; 1,560 KB asked for at once; 16-17% CPU idle; 341+ MB | paint a first frame from `index.html`; hold the launch page back on a fresh home; slow or stop the orbs' drift when nobody is there | boopis |

Causes 1, 2, 4 and 6 are the same fault: **107 engine commands in one first run** (p2 and p3, about 95 s of CPU). Fixing how settings are read and written would help all four.

## What cannot be concluded from this rig

- **The owner's absolute seconds.** A faster, idle desktop will run each command faster. The *number* of commands and restarts is the same there, so the ranking of 1-6 should hold; the exact times will not.
- **Frame rates on his screen.** No GPU, no 120 Hz, software painting. The one-frame cuts are real anywhere; the slow frames (9) may not be.
- **Real model time**, a real container image, the AppImage's mount cost, a cold disk.

## Recordings and sheets

- `pass/p1`, `pass/p2`, `pass/p3-30fps`, `pass/p4-retake` (30 fps, with a relaunch): each has `pass.mp4`, `sheet-NN.jpg` (one frame a second), `report.md`, `events.jsonl`, `host.log`; all but p1 have `procs.jsonl`.
- `launch/cold-*/pass.mp4` (30 fps), `launch-warm*/warm/pass.mp4`, `launch-warm2/relaunch-sheet.jpg`, `motion/*.jpg`.
- I looked at p1's sheets 1, 2, 3, 5, 8, p2's 4 and 6, the launch strip, the relaunch sheet and the key transitions. I did not look at p4's.

## Commands

    cd <this folder>
    python3 -B scripts/pass2.py app19/AppRun --out pass/NAME --rest-centre --no-change --plain --relaunch   # PASS_FPS=30 for motion
    python3 -B scripts/launch_bench.py app19/AppRun OUT cold 3
    python3 -B scripts/launch_bench.py app19/AppRun OUT warm 5 <root in a finished pass's state.json>
    python3 -I scripts/show_procs.py pass/p2/procs.jsonl <start epoch> <from> <to>
    python3 -B scripts/rest_probe.py pass/NAME 60            # while a pass is held with --hold
    python3 -B scripts/latency.py app19/AppRun OUT <root> 5
    bash scripts/cli_bench.sh <root> LABEL
    python3 -I scripts/runs.py pass/p3-30fps/pass.mp4 188.9 1.2
    python3 -I scripts/ci_table.py dl

Changes to the copied scripts: paths; homes inside this folder; `probe.js` rewritten, because the notebook's copy is missing it; and `pkill -f` replaced by recorded pids only.
The test homes (2 GB) were deleted at the end, so a warm run needs a new pass first. Their engine logs are in `engine-logs/`.

## Processes

1,409 processes recorded with their start times in `pids.jsonl`; a check at 06:44 found none alive, and every run ended with "pids left: []". Only recorded pids were signalled. `started-top.txt` holds the top-level shells' pids; all are gone.
The recorder adds a process by descent from one I started, or because its command line names that run's own folder.
Left behind: small `xvfb-run.*` folders in `/tmp`. I cannot tell mine from other agents', so I left them.

## Seen, outside the brief

- Context7 failed with "npm: not installed and lazy installs are disabled" although `npm` and `npx` were on the app's PATH. If that also happens on a desktop that has Node, the connector the first run offers cannot work there.
- The desktop build ships its source maps and some mock data.
