# Stoppers: what every builder of this wave needs

Read first: `AGENTS.md` at the root of `/home/user/boopis`, the `AGENTS.md` of each area you edit (`apps/desktop/`, `plugins/boopis/`, `crates/`), and `/tmp/claude-0/s/179877145151/scratchpad/briefs/RULES.md` (the owner's rules for agents on this machine). For anything a person sees: `docs/kit/RULES.md` (section 7 is the rule for every word) and `docs/design/v7/COVERAGE.md` (which approved board draws which screen). One rule repeated because every brief must say it: kill only the process ids you recorded yourself, and never one at or below 1.

## Why this wave exists

Today a tester used the packaged app (CI's build of commit 872e784e) the way a person would, for an hour and a half, recorded. The first run is fast and clean now. Past it, the app breaks: an answer nobody can see, a project that refuses every message, text that scrambles while typing. The owner judges by using the real app and has twice rejected work on sight. Nothing else on this project matters until these are gone.

- The report: `/tmp/claude-0/s/179877145151/scratchpad/reports/realpass-872e784e/REPORT.md`. Defects are numbered there; your brief names yours.
- Stills by defect number: `.../realpass-872e784e/stills/`. Recordings: `.../realpass-872e784e/pass/<run>/pass.mp4` and `sheet-NN.jpg` (one frame a second); the report gives the run and the second for each defect.
- The tester's scripts, which drive the real app with a stand-in model: `.../realpass-872e784e/scripts/` (start with its `README.md`). The app it used: `.../realpass-872e784e/app/squashfs-root`.
- The report is another agent's reading. Check a claim against the app and the code before you build on it; where it is wrong, say so.

## What "done" is, for each defect

1. **Reproduce it**, and keep the reproduction as a test that a machine runs (a unit test, a part of the smoke, an end-to-end test), seen failing before the fix. Say why the existing tests did not see it, and close that gap too: the desktop smoke, for one, sets an absolute folder path and so never met defect 2.
2. **Fix the cause**, not the symptom, in the place it belongs (`docs/STANDARDS.md` section 9 lists the shared modules: one implementation per concern).
3. **Show it in the real app**: the same steps a person takes, on a build that has your change, recorded at real speed (an mp4 and stills in your report folder). Look at every still yourself before you say it works. `.claude/skills/verify/SKILL.md` says how to run the app headless; take the smallest form that shows the change, and for anything about typing, scrolling, focus or layers that means WebKitGTK, not only Chromium.
4. **Say what is still wrong on that path.** If a person doing the same thing would still stumble, the defect is not done; say what is left.

## Rules that bite in this wave

- **The owner designs the UI.** The latest approved v7 board decides how a screen looks. For what no board draws, build the nearest thing from kit parts, and list it in your report under "Undecided until the owner has seen it", with a still. No new colour, size, curve or component.
- **Nothing shown is made up.** Several of these defects are the app saying something untrue ("Connected", "Nothing has shipped", "added"). What is unknown is shown as unknown; what failed is shown as failed, with what the person can do next.
- **The engine's name is not shown** to people using the app (ADR-0031). The engine is not patched; the plugin uses only its public plugin API.
- **Permission, policy and gate checks deny when they fail or time out.** Do not make a refusal go away by allowing; make the app say what was refused and why.
- **Shared motion parts belong to another builder this afternoon** (`work/motion-parts`): `kit.flip`, `kit.presence`, the drawer, `dialogPresence`, `kit.scrollFrame`, `core/frame`, `core/morph`, `spring.ts`. Do not change them unless the fault is inside one; then make the smallest change and say so at the top of your report, so the two can be reconciled.
- **Write no code comments**, except what a tool reads and one-line `HAZARD:` notes as the root `AGENTS.md` defines them. `node scripts/check-comments.mjs` must pass; where you delete or rewrite commented code, lower its red list with `--write`. A reason goes in the commit message.
- A comment, a doc line or a test that only encodes an old ruling is not an instruction. If one stands in the way of the better result, do not obey it and do not break it in silence: change it if it is plainly stale and list it, or bring it to the lead if it is heavy.
- Secrets: never open `.env`, auth, token or credential files; no token value is printed or logged. Shots, stories and tests use made-up names and paths.
- **If a guard, a permission or the network refuses something, stop that line of work and say so in your report. Do not get it done another way, and do not try it again in another form.**

## Where and how you work

- Your own worktree and branch, from the local branch `integration` (today's main line): `git -C /home/user/boopis worktree add /tmp/claude-0/s/179877145151/scratchpad/wt/<slice> -b work/<slice> integration`, then `pnpm install --frozen-lockfile` in its `apps/desktop/ui` if you touch the UI. Your brief gives `<slice>`.
- Commit as you go, one defect per commit with its test. Never push, never open a pull request, never create a remote branch. Every commit is the owner's alone; the hook rejects attribution lines. An imperative summary, then why. The repository is public.
- **Four cores, and seven other agents.** Prefix anything heavy with `nice`. One heavy thing at a time. Rust: `CARGO_TARGET_DIR=/tmp/claude-0/s/179877145151/scratchpad/cargo-target` and `-j 2` (builds queue on that folder's lock; that is intended).
- **The packaged app and WebKitWebDriver use a fixed port, so only one such run can exist on this machine at a time.** Wrap every run that starts the app under Xvfb, WebKitWebDriver or the tester's harness in `flock /tmp/claude-0/s/179877145151/scratchpad/locks/app.lock <command>` (create the `locks` folder if it is not there), keep each run short, and never hold the lock while you think.
- WebKitGTK journeys and smoke need `/usr/bin/python3.12` (the system PyGObject) and `xvfb-run`; `apps/desktop/ui/tests/perf/README.md` says how. Chromium is Playwright's and is installed: never run `playwright install`.
- Install nothing from the network beyond what the lockfiles already name.

## How much to check

The tests of what you change, as you go. For a change to the file transaction, the sandbox, the policy, the secret store or the installers: as much as you need. At the end, once: `pnpm typecheck` and `pnpm exec vitest run --reporter=dot` in `apps/desktop/ui` if you touched the UI; the smoke parts that cover what you touched (`pnpm test:smoke <part>`); `cargo clippy -p <crate> --all-targets -- -D warnings` and the tests of the modules you touched if you touched Rust; the plugin's tests of what you touched; and from the root `bash scripts/check.sh`. Do not re-run what passed.

## Report

`/tmp/claude-0/s/179877145151/scratchpad/reports/<slice>/REPORT.md` (create the folder; put recordings and stills beside it). The answer first: which defects are gone, which are not. Then per defect: reproduced or not (and how); the cause, with file and line; the fix; the test and why the old tests missed it; the recording and stills of the real app after the fix, and what you saw in them; what is still wrong on that path. Then: "Undecided until the owner has seen it" (with stills); every word a person sees that you added or changed, old and new; decisions you made alone; anything you touched in a shared part; the commits; each check's output; what is left; what you are least sure of. Your final message to the lead: at most 35 lines, the answer first.

Nobody will answer questions while you work: make the small decisions yourself and list them. If you run out of time, stop at a clean commit and say what is left.
