Start by reading `/tmp/claude-0/s/179877145151/scratchpad/briefs/stoppers-common.md`: it holds the rules, the evidence, what "done" means and the report format, and everything in it binds you (the local branch `integration` is the base; the second recorded pass's report, `/tmp/claude-0/s/179877145151/scratchpad/reports/realpass-d96120c3/REPORT.md`, replaces the first where they differ). One rule repeated here because every brief must say it: kill only the process ids you recorded yourself, and never one at or below 1.

**You are a builder. Your slice is `next-start`** (worktree `wt/next-start`, branch `work/next-start`, report folder `reports/next-start`). Your area is how long a person waits before the app is theirs: the first run, "Skip setup", and a relaunch (`apps/desktop/src-tauri/src/setup/`, `hermes/`, `bots/`; `scripts/build-runtime.sh` and `packaging/` for what the runtime archive holds; read `docs/HOST-NOTES.md` first).

## Where the time goes today (measured today on this machine, which is slow and shared; compare a run only with another run here)

| | Now | The build the owner has |
|---|---|---|
| Hello (press "Let's start" to the next page) | 9.3 s | 23.5 s |
| Model page, pressed at once | 12.3 s | 23.3 s |
| One bot's build | 10.9 s | 39.2 s |
| Relaunch to usable | 11.9 s | 14.3 s |
| "Skip setup" with no model, press to app | about 17 s | 15.5 s |

Three things are known about what is left, none of them proven by a trace:
1. **"Skip setup": about 5 s pass after the engine is up.** The builder of the setup slice suspects that the boopis bot being made slows the app's first reads (`/tmp/claude-0/s/179877145151/scratchpad/reports/stop-setup/REPORT.md`, defect 20). The owner cannot be shown an empty wait of 17 s after he has said he wants to skip.
2. **The runtime archive holds no compiled Python**, so the engine compiles its modules at its first start: about 3.5 s of Hello, by this morning's estimate (`reports/baseline/REPORT.md`). If the archive carried them, would they be used (paths, the Python's version, the archive's reproducibility and its recorded checksums, the installers that verify it)?
3. **A relaunch restarts the engine**, about 10 of its 12 s, because the engine of the last run cannot be vouched for without something kept between runs. Whether to keep a run token in the OS keychain is the owner's decision and is not yours to build. What is yours: everything else in those 12 s. What can the app show, truthfully, from what it kept (the last state, marked as last known), and what can start earlier or in parallel without one more engine start?

## What "done" is

- **A trace first**: for each of the three flows (Hello to the app; Skip; relaunch), a timeline from the process record and the host's and engine's logs that accounts for every second: what runs, what waits for what. The tester's scripts do this (`reports/realpass-872e784e/scripts/`, `show_launch.py`, `show_procs.py`, `flows.py`). No change before the trace says where the time is.
- Then the changes the trace justifies, each measured before and after, three alternated runs each, with the load at each run. A change that saves nothing measurable is taken out again.
- **One engine start has one owner** (`hermes/lifecycle/turns.rs`, today's rule): no new start, stop or restart outside it. Permission, policy and gate checks are not made faster by being skipped.
- Anything in the archive or the installers is the installers' territory ("check as much as you need to"): the archive's checksum, `scripts/verify-runtime.sh`, the Arch package's `smoke.sh`, and CI's installer jobs must still pass, and you say exactly which recorded checksums change and why.

## Showing it

The three flows in the real app, before and after, recorded, with the table. A sentence on what a person now sees during each wait.

Rust builds queue on the shared target folder. Aim for three hours; the trace alone is worth handing back if the rest does not fit.
