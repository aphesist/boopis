# Walking the first run in the real app (WebKitGTK)

## An installer build (AppImage)

    python3 -I /tmp/claude-0/s/195936416478/scratchpad/realapp/walk.py <boopis_X_amd64.AppImage> [--paths a,b|all] [--jobs 3] [--out DIR]

Exit code: 0 means every path works. 1 means something failed: the last line names the first failure, and every failure is listed with its screenshot. 3 means a prerequisite is missing.
Screenshots of every step go to `<out>/<path>/NN-step.png` (default out `realapp/shots/walk`), and `<out>/report.json` holds failures, notes, page errors and host-log errors. The host's log is in `<out>/<path>/logs/driver.log`, the engine stack's in `stack.log`.
Set `HX_REPO=<worktree>` to use that tree's `tests/e2e/serve_stack.py` and `plugins/boopis` for the engine stack. The default is `/home/user/hx-wt/w33-repass`; use the merged tree for the next build.

## A local build of a worktree (no CI)

    /tmp/claude-0/s/195936416478/scratchpad/realapp/local.sh <worktree> [walk.py options]

It copies the worktree's tracked files to `realapp/src-<name>`, so nothing is written into the worktree. It builds the UI as the release does (`pnpm build:desktop` → `apps/desktop/ui/dist` = `frontendDist`), then builds the host with the UI embedded (`cargo build -p boopis-host --bin boopis --features tauri/custom-protocol`, debug, `CARGO_TARGET_DIR=realapp/target`, offline). Finally it runs walk.py on `realapp/target/debug/boopis` with `HX_REPO` set to the copy.
The local binary uses the system's WebKitGTK (2.52.6 here). The AppImage bundles its own (2.50.4 in d730a46c).

## The full pass, current first run (pass2.py) — use this one

    python3 -I /tmp/claude-0/s/195936416478/scratchpad/realapp/pass2.py <boopis.AppImage | AppRun> --out realapp/pass/<build>-<variant> [flags]
    python3 -I /tmp/claude-0/s/195936416478/scratchpad/realapp/upgrade2.py <old AppRun> <new AppRun> --out realapp/pass/<build>-upgrade [flags]

It covers the first run as it is from f2366d09 on. Hello (its stages); the model and its wait page; Try it (the draft timeline, live or recorded, every mark opened with its readings, a reading picked, then the chosen action); the Sessions tour (each beat timed, its lit part and the mark's place recorded); how careful (its countdown, or every row picked then Use); the hand-off; the boopis bot's chat (greet, goals ×3, place, name, the team card's every control: the store row, Change it, Hold to build, Hold to try again, Just you and me); Done. Then, after Done: the sidebar, open a bot, message the boopis bot, relaunch on the same home, and replay the tour by asking the boopis bot.

Flags:
- `--try primary|other|skip`
- `--poke`: click the locked things during the tour, and pick every careful row.
- `--greet yes|what`
- `--place later|here`, with `--docker S`: a stand-in docker whose image takes S s.
- `--name offered|typed`: typed goes into the composer.
- `--fail-enable N`: the engine's `plugins enable` fails N times per new bot home (a wrapper in the test home), so the retry is exercised for real.
- `--way-out`
- `--relaunch`
- `--replay`
- `--hold`

Output per run:
- `pass.mp4` (real speed, 10 fps).
- `sheet-NN.jpg`: 1 frame per second, 6×5 per sheet = 30 s, 480 px per frame, time-stamped; sheet NN covers (NN−1)·30 to NN·30 s.
- `events.jsonl`.
- `report.md`: problems with video times; waits over 2 s and what showed; presses with no reaction within 1 s; cuts and still stretches from cuts.py.
- `host.log`, `fake-claude.jsonl`, `hermes-calls.log` (with --fail-enable), and `NN-*.png` stills.

The stand-in model (`fakeclaude/serve_fake.py`) answers four things:
- the propose with one bot (kai);
- Try it's reader with two marks;
- "…tour again" with `house_replay_onboarding`;
- "hello boopis" with a line.

Before a CI build exists: build the host from a copy of the tree (`git archive <sha> | tar -x -C realapp/src-<sha>`, `pnpm build:desktop` with node_modules linked, `cargo build -p boopis-host --bin boopis --features tauri/custom-protocol` into `realapp/target`). Copy an earlier build's extracted AppImage to `realapp/pass/appimage-local<sha>/`, then replace `usr/bin/boopis` with the new binary and `usr/lib/boopis/plugin/boopis` with the tree's `plugins/boopis` (without tests). Run pass2.py on that `AppRun`. The bundled engine stays the earlier build's.

## The full pass (the app as a person gets it)

    python3 -I /tmp/claude-0/s/195936416478/scratchpad/realapp/pass.py <boopis_X.AppImage> [--out DIR] [--place here|server|yours|later] [--docker SECONDS] [--wrap-hermes] [--hold]
    python3 -I /tmp/claude-0/s/195936416478/scratchpad/realapp/cuts.py <DIR>/pass.mp4          # cuts and long still stretches, with their times

What it runs, and what it does differently from walk.py:
- **The bundled engine.** There is no `BOOPIS_HERMES`. A fresh HOME and XDG dirs are made under `/tmp/hx-pass-*`. The app unpacks its own runtime, plugins and gateway, as on the owner's machine.
- **A model through the real model step.** A stand-in `claude` (`fakeclaude/claude`) is on PATH at `~/.local/bin/claude`. It answers `--version`, `auth status` (signed in, max) and the stream-json turns of the engine's `claude-subscription-directsdk` plugin. Each turn becomes an OpenAI request to the repository's fake model (`tests/e2e/fake_model_server.py`, started by `fakeclaude/serve_fake.py` with the onboarding and interview scripts). A tool call comes back as `tool_use` `mcp__hermes__<tool>`. So "Claude Code, signed in" is found, "Use Claude" is pressed, and the propose turn really calls `house_propose_team`. Each turn is logged to `<out>/fake-claude.jsonl`.
- **Optionally containers.** `--docker S` puts a stand-in `docker` on PATH. It answers `version` and says the image is absent until a `pull` has run for S seconds. Note: build 9 shows "Start your containers, then check again" without ever calling it; that is still unexplained.
- **The whole X display is recorded** to `<out>/pass.mp4` at 10 fps, with a still per step (`NN-*.png`). Times in the report are seconds into the video, within about 0.5 s.
- **Real pointer presses and holds**, timed by a person's measure. Every press records whether something visible happened within 1 s and what. Every wait over 1.5 s records what the screen showed meanwhile (the text, and any spinner, progress or status). Try it is watched for 25 s: the draft as typed, wipes and retypes, and "could not read".
- **What it presses:** Hello (Let's start), the model's Use, Skip the example, Add a project (the real GTK dialog), each careful row and Use, greet Yes, three goals and Next, the place (`--place`, default This computer; when it does not go on in 60 s, Later), name, Hold to build (1.2 s). On a failed build, "Hold to try again" is held twice. Then reach, and "Done with this".
- `--wrap-hermes` wraps the unpacked engine's `bin/hermes` launcher, in the test home only. Every `config`/`plugins` call and every failing call is logged with its exit code, HERMES_HOME and stderr tail to `<out>/hermes-calls.log`. That is how the concurrent prepares were seen.
- `--hold` keeps the app up at the end for poking (`poke.py <out>/state.json …`); `touch <out>/stop` ends it.
- Output: `<out>/report.md` (broken or shoddy, with times, then every event), `events.jsonl`, `host.log` and the stand-ins' logs. The engine's own logs stay in the test home: `/tmp/hx-pass-*/home/.local/share/dev.aphesist.boopis/engine/logs`. The plan reports are in `…/house/plans/*.json`. The test home is kept after the run; delete it by hand.
- `upgrade_pass.py <old AppRun> <new AppRun> <out> [--hold]` runs the owner's upgrade path with the bundled engine. The old build goes through setup into Sessions, the app quits with its gateway left up, and the new build starts on the same home and plays the first run through to the end.

Limits, plainly:
- **The model is a stand-in.** Only the owner's machine shows his real Claude Code account: real latency and real answers (for example whether the Try it read parses), rate limits, and the CLI's real stream-json details.
- **Containers.** There is no Docker daemon here: "This computer" either offers to install Docker or says start your containers. A real image pull and bots in containers are not exercised.
- **The desktop.** Xvfb with no compositor and no D-Bus (no keyring: the file store is used), a GTK dialog answered by typing its path, and software rendering. Arch packages (the .pkg) are not exercised, only the AppImage.
- **Timing.** The pass runs on a loaded 4-core container, so waits are longer than on a desktop. Compare runs with each other, not with the owner's absolute numbers.
- **The failure is intermittent.** Each run gives one sample of the team build race; a pass that builds the team does not prove the race is gone.

## Paths (default: all but early-bots; `--paths all` adds it)

| path | what it asserts |
|---|---|
| `untouched` (A) | Hello → (model) → Try it → O-S01 → Add a project. The real GTK folder dialog is answered with xdotool. → How careful: each of the four rows is clicked in turn, and the chosen row and "Use …" must follow every click. It ends on Auto-accept edits and presses Use → Ready → the hand-off comes by itself, with no `Later` → Bots opens by itself → greet → goals → place (Later) → name → hold "Hold to build this team" → `Built at …` → reach (no `rules` step may come) → "Done with this". The record must then read sessions done, bots done. After that, the tabs switch and Settings opens. |
| `no-folder` (B) | "Not now" at O-S01 → careful → Use → Ready → hand-off → the bot's part to the end. |
| `no-folder-wait` (B) | nothing pressed at O-S01: How careful must come by itself within 20 s. It continues to the bot's greeting. |
| `skip-setup` (D) | "Skip setup" on Hello leads into the Sessions steps (O-S01, locked). |
| `resume-ready` (E) | the walk reaches How careful, then the record is set to `{met: true, sessions: ready, bots: todo}` and the app is relaunched: it must go on to Bots by itself, and the bot's part runs to the end. A pick-up question, if one comes first, is pressed and noted. |
| `resume-careful` (E) | the same with `sessions: careful`: How careful, then Use → hand-off → the bot's greeting. |
| `relaunch-sessions` (F) | a relaunch at How careful resumes there, still locked. It continues to the bot's greeting. |
| `relaunch-bots` (F) | a relaunch in the bot's part at goals resumes there, still locked. It continues to the end. |
| `early-bots` | for build d730a46c: if the Bots tab can be used during the Sessions steps (a lock FAIL), the walk opens it and comes back, then requires the hand-off after Ready all the same. |

The lock checks (C) run at every Sessions step and in the bot's part. During the Sessions steps, none of these may take a click (topmost at its centre, not inert, not `pointer-events:none`) or focus: the Bots tab, new session `+`, search, Settings, Store, the sidebar toggle, the composer. During the bot's part, none of these may: the Sessions tab, `+`, search, Settings, Store.

## Time

One path on its own takes about 2 min (skip-setup) to 5 min (to "Done with this"). The build of the team alone takes about 60 s with the fake model. Every path has its own engine stack, home, Xvfb display and driver port, so `--jobs N` runs N at once; the first wave starts 20 s apart. With 4 cores, `--jobs 3` runs the 8 default paths in about 12 to 15 min. See the last line of a run, "all paths took".

## Notes

- WebDriver's own screenshot hangs in WebKitGTK on the Bots view: `GET /screenshot` times out, though the page answers scripts and the screen shows it drawn. Screenshots are grabbed from the X display with `ffmpeg -f x11grab`.
- The folder dialog is answered through its location field (ctrl+L, the stack's work folder, Enter).
- `mock_probe.py` is the fast loop on the UI's mock journey (`dist-e2e`, `?firstrun=journey`) in the system's MiniBrowser. `harness.py` + `poke.py` keep one app up for exploring by hand: `python3 -I harness.py <AppRun> state.json &`, then `python3 -I poke.py state.json state|bots|probe <css>|tap <css>|hold <css> <s>|js <script>`.
- Needs `xvfb-run`, `WebKitWebDriver` (`apt-get install -y webkit2gtk-driver`), `xdotool`, `ffmpeg`, `uv`; for local.sh also `pnpm` and `cargo`.
