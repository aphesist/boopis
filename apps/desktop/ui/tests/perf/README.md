# WebKitGTK perf harness

Frame times of the built UI in the engine Tauri really uses on Linux (WebKitGTK), next to Chromium for comparison.
The scenarios are not in CI; the journeys are (Q4, below). Run from `apps/desktop/ui`:

```sh
pnpm perf:webkit                                   # every scenario, WebKitGTK as the owner runs it, WebKitGTK default, Chromium
pnpm perf:webkit -- --engines webkit-cpu --scenarios idle,dock-morph --repeat 3
pnpm perf:webkit -- --variants baseline,orbs-static,no-stage-clip   # one candidate cause off at a time
pnpm perf:webkit -- --engines chromium --scenarios resize --profile resize   # a CPU profile (top self time)
```

Results are printed and written to `test-results/perf/<label>.json`.

## Motion at the display's rate (ADR-0025)

STANDARDS section 6 makes the budget the display's rate: every frame under 8.3 ms on a 120 Hz panel, none over 16.7 ms.
Xvfb cannot run at 120 Hz (its WebKitGTK is on a 60 Hz timer), so the tables carry two kinds of number: frame intervals
(p50, p95, p99, max, the counts over 8.3 and over 16.7 ms; at 60 Hz every frame is over 8.3, so read that column against the
work below) and the work a frame costs.
- `busy/frm`: main-thread milliseconds per frame. Chromium reports its task time (CDP `TaskDuration`, with layout and style
  beside it). WebKitGTK reports none, so `--probe` runs a message-channel ping-pong whose gaps are the time a task held the
  main thread (script, style, layout and what a non-composited renderer paints). The probe perturbs the frame times:
  run it apart from the fps numbers (`--probe`), never in the same cell.
- `dock-morph-load`, `dock-pages-load`, `tab-switch-load`: the same scenarios with a synthetic 30 ms task every 200 ms
  (`__perf.loadMs`, `__perf.loadEvery`). rAF is on the main thread, so these intervals show the stall whatever drives the
  motion; what separates a compositor-driven animation is whether frames are still drawn. In Chromium the run traces viz's
  `DrawAndSwap` and reports `comp>25` (gaps over 25 ms inside an animation) and `compMax` (the longest gap). WebKitGTK offers
  no such trace; there the load scenario is read through the rAF columns only.
- A page on `webkit-cpu` and `webkit-nocomp` is told that the CPU paints it (`paint=cpu`), as the host tells the app, so it shows layout
  moves as short fades; `--motion full` or `--motion dip` forces either form (the app's `BOOPIS_MOTION`), to compare them.
- `--query orbs=main` keeps the orbs on the main thread in a build that can draw them in a worker (`orbs=worker` insists).
  The `-- baseline (orbs worker|main ...)` line says which ran. `--dist DIR` serves an earlier build for the before column.
- A `linear()` easing runs on the compositor in WebKitGTK 2.54 and later and in Chromium, not in 2.44 to 2.52 (the harness
  box has 2.52.6): the dock samples springs into keyframes so it composites on both.

## What the motion work changed (ADR-0025; WebKitGTK 2.52.6 and Chromium 153 under Xvfb, 1800x1125 at 2x, median of 2 to 3 runs)

- The dock morph, page switch and sidebar moves restyled the whole page every frame: the shell's eight animated lengths were
  inherited registered properties on the root (Chromium: style 3.9 to 4.8 ms of a 7.9 to 11 ms frame). They are per-element
  non-inherited copies now: Chromium main-thread work per frame, morph 7.9 to 3.3 ms, pages 7.3 to 3.0, session 10.6 to 2.9,
  tab switch 11.1 to 3.3, idle 2.9 to 0.4 (orbs in the worker).
- Orbs in the worker (`webkit-cpu`): script per frame 3.4 to 0.6 ms in a morph, p95 61 to 45 ms, and the rAF rate rises from 40
  to 65 fps (133 fps in a pointer sweep: nothing holds it at 60 once the main thread is free).
- A control (a pure transform animation, a 30 ms task every 200 ms) draws every frame in Chromium (0 compositor gaps over
  25 ms); the same motion in script has gaps. The dock's morph is not that clean, because the slab's outline is still script:
  with a 30 ms task 70 ms into each animation, Chromium's compositor gaps over 25 ms went from 21 to 10 for the morph and from
  13 to 9 for page switches, the longest from 76 and 56 ms to 29 and 31 ms.
- WebKitGTK's GL renderers under Xvfb run on llvmpipe (software GL at 3600x2250): their frame times (10 to 20 fps) are for
  comparing builds only, and the worker's commits cost there what they save elsewhere. Real GPUs are not measured here.

## What it needs

- `/usr/bin/python3.12` with the system PyGObject and `gir1.2-webkit2-4.1` (`gi` is built for the distribution's Python,
  not for whichever Python is first on `PATH`), `xvfb-run`, and Playwright's Chromium (already installed here).
- The e2e build (`vite build --mode e2e`), which the harness makes when `dist-e2e` is older than the sources. It serves the
  mock provider, so the app is the real one with its data replayed.

## How it measures

- Each cell is one fresh page (an ephemeral WebKit context, a new Chromium context), the app booted, then the scenarios in
  order. Before each, the page is put back to rest (session tab, dock open on Bots, pointer parked).
- Frame time is the `requestAnimationFrame` delta. The columns: p50, p95, max (ms), frames over 16.7 ms and over 33.4 ms
  (with 1 ms of timer jitter allowed), the frame rate, and `js/frame`: how much of a frame is script in rAF and
  ResizeObserver callbacks. A slow frame with little script is style, layout, paint or composite.
- `clears` is how many times a canvas had its width or height assigned (which empties it). `blank` is the number of frames in
  which an orb that should be drawn still owed a redraw after the orb loop had run: the flicker, counted.
  `qualityLog` in the JSON lists the steps of orb2's quality ladder.
- Chromium also reports layout and style-recalculation time per frame and how many of each a frame costs (CDP).

## The engines

| name | what it is |
|---|---|
| `webkit-cpu` | WebKitGTK with `WEBKIT_DISABLE_DMABUF_RENDERER=1`. This is how the owner runs it. In WebKitGTK 2.44 to 2.52 that switch makes the acceleration policy `never` (`webkit://gpu` says so): no GL, the CPU paints every frame. |
| `webkit` | WebKitGTK's default: GL compositing. Under Xvfb the GL is llvmpipe (software), with shared-memory buffers. |
| `webkit-shm` | `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1`: GL kept, frames copied through shared memory. |
| `webkit-nocomp` | `WEBKIT_DISABLE_COMPOSITING_MODE=1`. |
| `chromium` | Playwright's Chromium, headless, SwiftShader. |

`--scale 2` (the default) gives the page a `devicePixelRatio` of 2 (`GDK_SCALE=2` for WebKitGTK), and the default window
is 1800x1125 CSS pixels: the owner's 2880x1800 panel at Hyprland scale 1.6, which GTK3 renders at 2x (3600x2250 buffer
pixels) and the compositor scales down.

## Reading the numbers

Xvfb has no GPU. Absolute numbers are for comparing builds with each other, not for predicting a machine. `webkit-cpu`
is the closest to the owner's path, because there the CPU paints too, but a laptop CPU, memory bandwidth and the
compositor's downscale are not Xvfb's. On a real GPU in the default path the GPU would raster and composite, so the
paint share of a slow frame would shrink and the script share would not.

`webkit-gpu.py` prints WebKitGTK's own `webkit://gpu` page as text (version, acceleration policy, buffer path, GL
renderer): `GDK_SCALE=2 xvfb-run -a -s "-screen 0 3600x2250x24" /usr/bin/python3.12 tests/perf/webkit-gpu.py`.
Try `WEBKIT_SHOW_FPS=1` on any run to have WebKit print its own compositor frame rate to stderr (it exists only when
the accelerated compositor runs, so it prints nothing under `webkit-cpu`).

## On a machine with a GPU (the owner's laptop)

Xvfb has no GPU, so the paths that matter on an NVIDIA laptop cannot be measured here. Run the same scenarios on the real
session, one WebKitGTK mode at a time, and send the printed table (or `test-results/perf/<label>.json`) back:

```sh
cd apps/desktop/ui && pnpm install && pnpm exec vite build --mode e2e          # Arch: python-gobject and webkit2gtk-4.1 provide gi
pnpm perf:webkit -- --display real --python /usr/bin/python --engines webkit-cpu,webkit,webkit-shm,webkit-nocomp \
  --scenarios idle,dock-magnify,dock-morph,resize --label laptop-modes
# the same on the NVIDIA GPU of a hybrid laptop (PRIME render offload), default WebKitGTK path:
pnpm perf:webkit -- --display real --python /usr/bin/python --engines webkit --scenarios idle,dock-magnify,dock-morph,resize \
  --env __NV_PRIME_RENDER_OFFLOAD=1,__GLX_VENDOR_LIBRARY_NAME=nvidia,__EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json --label laptop-nvidia
```

`webkit-cpu` is `WEBKIT_DISABLE_DMABUF_RENDERER=1` (no GL: the CPU paints), `webkit` leaves WebKitGTK to choose,
`webkit-shm` is `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1` (GL kept, frames copied through shared memory), `webkit-nocomp` is
`WEBKIT_DISABLE_COMPOSITING_MODE=1`. A window opens for each run and must stay visible while it runs. In the app itself,
Settings > General > Diagnostics > Measure frames records 5 s of frame times while you move along the dock, and Copy
report puts them in the report.

## A frame grab of the flicker

`webkit-runner.py --grab WxH+X+Y` records that screen region (device pixels) with ffmpeg `x11grab` while the scenarios run,
to `<out>.mkv`. A frame in which every orb of the dock row is gone shows as a drop in the count of non-dark pixels:

```sh
GDK_SCALE=2 WEBKIT_DISABLE_DMABUF_RENDERER=1 xvfb-run -a -s "-screen 0 3600x2250x24" /usr/bin/python3.12 tests/perf/webkit-runner.py \
  --url http://127.0.0.1:PORT/index.html --scenarios idle --scenarios-js tests/perf/scenarios.js --width 1800 --height 1125 \
  --grab 1400x190+1100+2060 --out /tmp/idle.json
```

`--dist DIR` on `run.mjs` serves a `dist-e2e` of an earlier commit with the same harness: build it in a worktree of that
commit (`vite build --mode e2e`) and compare. It mounts what `startServers` does: `/__frames/` (the mock provider's
replays, from the build's own tree when it has `tests/fixtures/frames`, else this one's).

## Variants (`variants.mjs`)

Each switches one candidate cause off after the app has booted, to price it: `orbs-hidden`, `orbs-static`, `orbs-dock-only`, `orbs-not-dock`,
`orbs-q0`, `orbs-q2`, `orbs-sync-q2`, `no-squircle-clip`, `no-stage-clip`, `no-dock-slab`, `no-box-shadow`, `no-mask`,
`no-transitions`, `no-dock`, `no-resnap` (the squircle re-snap pass never runs), `no-sb-alpha` (`--sb-a` held at one value).
`edge-strip`, `edge-mask`, `edge-blur` (`edge-variants.mjs`) are not causes but the three scroll-edge treatments of L-scroll-7, one
configuration on the chat, Settings and the Store; `docs/refactor/questions/scroll-edge` has what they draw and what they cost.
`edge-c` and `edge-c-lite` are L-scroll-10's constructions C and lighter C. The kit ships lighter C alone; the variants stay as the
measurement history `c-vs-a.md` reruns.

## Journeys (`journeys.js`, `journey-rest.js`, `journey-list.js`, `journey-run.mjs`, `journey-report.mjs`)

The journeys J1-J16 of `docs/refactor/PLAN.md` section 5, measured against its section 2 (G1-G4) and section 6 (R1, R5, R10).

```sh
S=../../../docs/refactor/baseline
pnpm perf:webkit -- --journeys --engines chromium --passes timing,rest,sample,reduced,strip --repeat 3 --strips $S/strips --out "$S/journeys-<engine>.json"
pnpm perf:webkit -- --journeys --engines webkit-cpu --passes timing,rest,sample,probe,strip --repeat 3 --strips $S/strips --out "$S/journeys-<engine>.json"
pnpm perf:webkit -- --scenarios j6,j8 --engines webkit-cpu --passes timing --repeat 3 \
  --variants baseline,no-mask,no-squircle-clip,orbs-static,no-resnap,no-sb-alpha --out "$S/journeys-variants-<engine>.json"
node tests/perf/journey-report.mjs $S     # journeys.md from journeys-<engine>.json
```

- Each journey runs in a fresh page, once per pass (and `--repeat` times for timing and rest). It drives the app by clicks, keys
  and wheel input, as a person would; thin mock data is seeded through `__hx.data()` (J4's 60 messages, J15's and J16's room of six).
- `timing`: frame times, `over20`, `pctOver` (frames over 16.7 ms + 1 ms), long tasks (Chromium's observer; unknown elsewhere),
  and the scroll steps (G3, from the first frame that moved to the last).
- `rest`: J15 only. The runner sets `window.__perfRestPass` before boot, and only then does `journey-rest.js` wrap the page's rAF,
  timers, message ports and its orb worker (a blob module that imports the real one). After the recording, 10 s with no harness
  frame: what runs at rest (G4) by source file through the source maps, and the orbs' drawing in the worker. Before that window, 10 s
  of CPU time by thread from `/proc` (`cpu.mjs`, `webkit-runner.py`), with no probe running: the busy probe keeps the main thread busy
  itself (300 ms/s read where `/proc` says 1), so its number compares runs and is no cost. Three times: as the mock leaves the bots
  (most at work), with `orbs-rest` (every bot at rest, which G4's CPU budget of 10 ms/s for main thread and worker is held on), and
  with `orbs-static`. The mock's run is stopped first: with a run live its clock ticks once a second.
- `sample`: an identical run that reads every mover's box once per frame after its paint (a message posted from the frame's last
  layout step), so the timing run is not perturbed. Read before the paint, a `kit.flip` showed its new box for the moment before its
  motion starts, a jump no one sees. A mover with less than 1 px in the window is unseen, as a covered one is, so a drawer that waits
  past the edge neither pops in nor out. In J5 and J16 the movers are what a person watches: the last message before the press, the one
  sent, the replies and the status line; the column's own box grows with every message whatever moves. Their clock, and J10's first
  message's, starts at the press on Send. Per input and mover: intermediate positions, the largest one-frame jump (information), the worst snap (below), the first frame that changed (for J14's resizes, counted from
  the page's resize event), a second burst. It also lists every animated property that is not transform or opacity (R1) and every
  scroller with a mask or clip-path (R5).
- `probe`: WebKitGTK only, the busy probe in its own run; its gaps over 50 ms are the long tasks.
- `reduced`: Chromium only, the sample run under `prefers-reduced-motion: reduce` (R10: animated, dipped or snapped).
- `strip`: about 12 frames from a journey's first marked input as one JPEG (CDP screencast in Chromium; ffmpeg x11grab with
  wall-clock timestamps in WebKitGTK, `--grab-clock`, from before the load for J1, `--grab-early`), laid out by `strip.py` (Pillow,
  for `/usr/bin/python3.12`). J1 spreads its frames over the boot, J15 over a second at rest.
- Wheel input: Chromium through CDP `Input.synthesizeScrollGesture` (a mouse-wheel gesture at the notches' speed, which Chromium
  plays per frame); WebKitGTK through real X wheel clicks (XTest buttons 4 and 5, one every 40 ms).
- J12 opens `?firstrun=welcome` (the e2e build's scripted first run). J14's maximise is a one-step resize: Xvfb has no window manager.

## G2's 24 px limit (`snap.js`)

The lead's reading (4 Dec, PLAN section 2 G2, STANDARDS section 6): "A frame counts as a snap when its displacement is over 24 px and either neighbouring frame moved less than a quarter of it, or when the move takes fewer than 3 frames from start to rest. Continuous motion over 24 px a frame passes only if it rises and settles across at least 3 frames on each side of the peak."

- `snap.js` is a classic script with one copy: `run.mjs` puts it in the page before `journeys.js`, and node imports it.
  `snapFrames(d)` takes each frame's move in px (`d[0]` is the rest before the input) and returns the snap frames; `worstSnap(d)`
  the largest. A move is a run of frames over 0.5 px.
- Per mover the sample pass keeps `snapPx` and `snapAt` (the worst snap and its frame) beside `jump`, the raw max, as information;
  `g2.maxSnap` and `g2.worstSnap` are what G2 and R3 judge. A mover whose jump is over 24 px also keeps `disp`, its frame moves,
  so a stored report can be judged again.
- Covered frames (L-code-36, j12's first-run page): a change between two unseen frames with a cover is no burst but resets the rest,
  and the first frame seen after it is a burst if the mover was never seen or its box moved (`snap.js` `moverStats`, `cover.test.mjs`).
- `node --test tests/perf/snap.test.mjs` (CI: the `checks` job). At 60 Hz over 356 px, Apple's 0.5 s springs peak at 27.3 (Smooth),
  30.3 (Snappy) and 34.1 (Bouncy) px a frame, and all three pass.
- The stored baseline (`docs/refactor/baseline/`, 4 Dec) has only each mover's max jump, no frame moves. Judged again, no G2
  verdict changes (every failing cell also fails on steps, pops or a one-frame snap); R3 on J5 and J16 goes from fail to unknown in
  all three engines (their only cause is an animated mover's 66-84 px jump with 1-6 positions). A report from before the rule
  reads a jump over 24 px as unknown, never a pass; the next recorded baseline carries the snap fields.

## Q4 in CI (`journey-check.mjs`, `journey-ab.mjs`, `journey-verdict.mjs`, `journey-goals.mjs`, `baselines/`)

PLAN section 7 Q4 and section 8 P1. The `journeys` job in `.github/workflows/ci.yml` runs J1-J16 once per engine (`chromium`,
and `webkit-cpu` under Xvfb), one journey at a time, with no strips. It runs when `apps/desktop/ui/` or the workflow changed
(the `changes` job) and on demand. Timing runs three times and each number is the middle run (the harness takes the value at
index floor(N/2) of the sorted runs: of two runs that is the worse one, so CI uses three). The JSON, the verdict
(`q4-check-<engine>.json`, `q4-verdict-<engine>.json`), the A/B's rounds (`ab/`) and a candidate baseline go up as the artefact
`q4-journeys-<engine>-<run>`, and the goals, the numbers, every goal not passing and the A/B's table go to the job summary.

```sh
node tests/perf/journey-check.mjs --dir q4-report --engines chromium --class gha-ubuntu-24.04 --blocking goals   # the first pass: flags
node tests/perf/journey-ab.mjs --dir q4-report --engines chromium --base-dist ../base/apps/desktop/ui/dist-e2e   # the A/B: the verdict
node tests/perf/journey-check.mjs --dir r1,r2,r3 --engines chromium --class local --init                        # record a baseline
node tests/perf/journey-check.mjs --dir r1,r2,r3 --engines chromium --class local --write                       # lower the red list
```

Goals, per journey and engine, each pass, fail, unknown, n/a or error:
- G1-G4 as in journeys.md. R3: no mover snaps, in one frame or over 24 px as `snap.js` reads it (below). R8: the G4 counts at rest, so R8 duplicates G4.
  R9: nothing moves again after it settled. R10 (Chromium): nothing snaps under reduced motion; a run in which the media query
  did not match is an error.
- Not measured yet, printed in every check, each with a LEDGER.md row: R4 (exit frames, L-code-23), R11 (a trace against
  MOTION-SPEC, L-code-24), R10's "never a freeze" half (L-code-26), R10 in WebKitGTK
  (L-code-25).

The red list (`baselines/<class>/journeys-<engine>.json`, `red`) holds every goal that does not pass today, as `journey goal`:
- A goal not listed must pass. A new fail or unknown is a finding.
- An `error` is a finding unless the entry itself is `error`. An `unknown` where `fail` is listed prints a note.
- `na` lists the cells that are n/a (J1 has no sample, only J15 has a rest pass). An applicable goal that reads n/a is a finding:
  a pass is missing.
- A listed goal that passes is `stale`: a warning, never a failure, because one lucky run proves nothing. `--write --dir r1,r2,r3`
  lowers an entry only if its goal passed in every one of the K runs given, and is refused while any run has a finding.
- `flaky: <reason or LEDGER id>` marks a goal that passed in some recorded runs and failed in others. `--init` writes the evidence
  as the reason (`passed in 2 of 4 runs`); a bare `flaky` is a finding. A flaky goal is still measured and printed with its state
  every run; only its blocking is suspended. When it fails, the A/B judges it like a new fail: real only if the A/B says so.
  `--write` removes it once it passes in all K runs. P5 needs zero flaky entries.

Numbers (`numbers`): p95, frames over 20 ms, % over budget, G3's largest step over the median, and G4's count at rest.
- A number regresses when it is more than 10% over the baseline AND more than its noise floor: one frame (16.7 ms) on p95,
  2 frames over 20 ms, 1 point of % over budget (or two frames' share of a short journey), 0.5 on G3's ratio, and nothing on
  G4's count (exact: any growth).
- `webkit-cpu` scroll journeys (J4, J8, J13; L-code-30) are held by p95, p99 and the time over budget (the milliseconds past
  16.7 summed over the frames that missed it), each with a one-frame floor, and G3. Frames over 20 ms and % over budget are
  reported there (printed each run beside the baseline, in the summary, and recorded by `--init`), not held: WebKitGTK's rAF is uncapped under Xvfb, so cheaper frames mean more frames. A baseline without p99
  and the time over budget holds p95 and G3 only until `--refresh`.
- The maximum frame and the long tasks are judged by G1 only: one stray frame moves them more than any floor.
- A baseline from another engine build (a new Chromium or WebKitGTK) prints a warning, and its numbers are reported, not held,
  until `--refresh` re-records them.

The A/B (`journey-ab.mjs`, rules in `journey-verdict.mjs`, L-code-27). Absolute numbers and a rerun on the same runner do not
separate a change from the runner's noise; a base build measured beside head in the same job does.
- The first pass flags items: a goal finding (a new fail or unknown), a flaky-listed goal that failed this run, a number
  regression. An error or a missing pass (n/a) is the harness's fault: real at once, never rerun. Only hard items: no base build.
- Base: the `q4_base` dispatch input (a full SHA or `origin/<branch>`; one that is not a commit warns and is ignored), else the head the last judged run stored with the
  clean-run count (`q4-streak/<engine>.json`, `head`), else the push's `github.event.before`, else `HEAD^1` (on a pull request
  that is the base branch's tip). The job builds it in a worktree into a second `dist-e2e`. The base is worked out on every run,
  flagged or not: when base and head have the same `apps/desktop/ui`, or the last judged head is HEAD itself (a dispatch of the
  same commit; base then falls back), the summary says which, and the clean-run count holds: no increment, no reset (lead,
  5 Dec). Its findings are still reported, and a real one still resets the count.
- The stored head moves only on a run that judged everything it flagged (not a broken, no-baseline, no-base-build, short,
  past-cap or hard-item run). A number's stored baseline counts as older than base unless a base commit that resolves lacks the file.
- The flagged journeys run base, head, base, head... five rounds each, one run per round (`--repeat 1`), each round a fresh
  `run.mjs` (`--dist` for base), with only the passes the items need (G1 also takes `probe` in `webkit-cpu`).
- A goal is real only if head misses it (fail, unknown or error) in at least 4 of 5 rounds and base in at most 1. The states come
  from `journey-goals.mjs`, as in the first pass. A base round that errored, or rounds missing, cannot clear an item: it stays real.
- A number is real only if head's median of the five rounds is over base's by 10% AND by the floor above. The lead's one-frame
  floor for frames over 20 ms in the A/B was replayed against known noise (same build on both sides) and called 8 of 192 Chromium
  pairs real (J2, J9, J14; 3 with two frames), so the 2-frame floor stays.
- `fails on base too`: both sides miss a goal in 2 rounds or more, or base and head are both over the stored baseline number.
  Real for an unlisted goal (it must pass), for a listed flaky goal that passed in no round (L-code-32: a failure, not flaky), and
  for a number when the stored baseline file was already in base (or that is unknown); a flaky goal that passed somewhere is
  noise, as listed. Never clean. The summary names the red-list row to add (`"j6 G1": "fail"`, or `flaky: passed in n of 10`).
- The goal rule's limit: an intermittent single-frame cost (~30 ms in about half the runs) is below what the hosted A/B can
  resolve; the local A/B harness covers it. If one of these ever gets through, the upgrade is 9 rounds per side with a one-sided
  Fisher test (p < 0.05).
- Everything else prints as `noise (A/B)` with both sides' values. The job summary has a table: item, first pass, base, head, verdict.
- At most 4 journeys are rerun: the worst first (most goal findings and regressions, then the largest regression, then flaky
  goals). Past the cap, a goal finding or regression stays real, unjudged; a flaky goal keeps its allowance. No base build (it
  failed, or `q4_record`) or `--deadline-min` reached: the unjudged items stay real.
- Time: the base build is a few minutes. The A/B step has its own timeout (35 minutes for Chromium, 70 for `webkit-cpu`). Before
  every round the A/B stops at whichever comes first: 50 or 75 minutes after the job's start (`--start`, `--deadline-min`), or
  the step's timeout less 10 minutes (`--step-timeout-min`). A round is killed after 20 minutes or 2 minutes before that stop.
  Every path writes the summary and `q4-verdict-<engine>.json`, and the job stays in its 120. A not-clean count is written before the rounds start, so a
  run killed mid-A/B never keeps the last clean count.
- The count is restored before the journeys run (a failed step cannot skip it), and each attempt saves its own cache key.
- A baseline from another engine build holds no numbers: the run reads "numbers not held" and is not clean on numbers. A broken
  first pass (no `q4-check-<engine>.json`) resets the count.
- Locally: run the journey with `--variants slow-row-long` and check it with `--variant slow-row-long`; `journey-ab.mjs
  --base-variant baseline` runs the fake on head only (real), without it on both sides (`fails on base too`: J3's G1 is unlisted, so it is real). `node --test
  tests/perf/journey-verdict.test.mjs` holds the rules (CI: the `checks` job).

Baselines are per runner class: a developer box is not a CI runner.
- `local` is the box that recorded it, from four runs. Its `webkit-cpu` baseline covers J2 and J8 only. CI's class is
  `gha-ubuntu-24.04`, recorded on CI: run the workflow by hand with `q4_record`, which runs each engine twelve times, on separate runners so that one machine's speed does not set the labels, and has the
  `journeys-baseline` job merge them with `--init` into the artefact `q4-baseline-gha-ubuntu-24.04`, for a maintainer to commit.
- A class with no baseline warns and leaves the candidate in `<dir>/baseline/<class>/`; it fails only above `report`.
- Fewer than three runs flake: on the box that recorded `local`, three unchanged Chromium runs flipped G1 on six journeys (one
  frame over 20 ms or not) and moved J2's and J14's p95 from 16.8 to 50 ms.

What fails is `Q4_BLOCKING` (`--blocking`): `report` (the default: nothing fails), `goals` (goal findings fail), `all` (number
regressions too), for every engine or per engine (`chromium=goals,webkit-cpu=report`).
- Only an item the A/B finds real can fail the job: goals in `goals` and `all`, numbers in `all`.
- The phase-in goes up a step after a set count of clean runs, never by date: `report`, then `chromium=goals` after 5 clean runs,
  then `goals` for both after 5 more clean `webkit-cpu` runs, then `all` once the numbers have had 5 clean runs (judged by the A/B).
- A clean run is one where the A/B finds no real goal item (for numbers, no real item at all). A `q4_record` run leaves the
  count as it was (`--record`: neither counted nor reset; the summary says "record run, streak unchanged"). The job summary prints how many clean
  runs in a row this one makes, counted per engine from a cache the job keeps (`q4-streak`). Caches belong to a branch, and a pull
  request starts from its base branch's count; read the count of the branch the step is decided on (`develop`).
- The streak resets when the baseline changes: the count stores `baseline`, the sha256 of the canonical JSON (keys sorted, no
  whitespace) of the baseline file's `red`, `na` and `numbers`, or null when the file is missing. A different value, or a count stored
  before 5 Dec with none, starts it from 0 before this run counts, and the summary says why; formatting edits keep it (lead, 5 Dec).
- `--variants slow-panel` adds 30 ms of busy script to every title-pill click (J6), `slow-row` to every sidebar-row click (J3),
  `slow-row-long` 60 ms (a long task) to every row click. 30 ms shows as a frame over 20 ms in only some single Chromium runs
  (head missed 0 of 5 in a local A/B), so the A/B reads `slow-row` as noise; `slow-row-long` misses in every run and reads real.

## Scenarios (`scenarios.js`)

`idle` (10 s, every orb live), `dock-morph`, `dock-magnify`, `dock-pages`, `dock-keys`, `dock-session`, `create-bot`,
`tab-switch`, `resize`, `idle-bots`. They drive the app through the e2e build's `window.__hx`.
Stale for the v7 dock: `dock-pages`, `dock-pages-load` and `dock-pages-stall` call the removed `goPage` (so `dock-pages` is out of
the default list), and `dock-morph`, `dock-morph-load` and `dock-morph-stall` ask for `minimal`, which the v7 dock treats as `normal`.

## What it found (WebKitGTK 2.52.6, `webkit-cpu`, 1800x1125 at 2x)

- Frame cost with the CPU painting is about the area repainted, not the number of orbs: the dock's 11 orbs alone, or the
  sidebar's 14 alone, hold 60 fps; together they ran at 20, because past ten changed rectangles WebKit repaints their
  bounding box (`orbs-dock-only`, `orbs-not-dock`).
- orb2's quality ladder steps every few seconds and empties every canvas when it does; the next frame is painted before
  orb2 redraws, so the dock row is blank for two frames (the grab above).
- `getComputedStyle(...).getPropertyValue(...)` in the dock's frame (the slab path read the smoothing token every frame) and
  in its layout handlers was a quarter of a morph's script time (Chromium CPU profile, `--profile dock-morph`).
- A `mask-image` over the scrolling conversation, whose edge moves with the dock's lift, doubled the frame time of every
  dock morph (`no-mask`).
