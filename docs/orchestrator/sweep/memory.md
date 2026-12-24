# Memory at rest: measure it against the plan's budget, then cut what is cheap and safe

Rules: `/tmp/claude-0/s/179877145151/scratchpad/briefs/sweep/common.md` (read it first, all of it).

**Worktree** `/tmp/claude-0/s/179877145151/scratchpad/wt/memory`, **branch** `work/memory`, made by
you from the commit `fe1ceaaa`. **Report** `/tmp/claude-0/s/179877145151/scratchpad/reports/memory/REPORT.md`.

## Why

The owner asked for an app that is light and fast. The plan he approved says (`docs/refactor/PLAN.md`,
G5, and `docs/STANDARDS.md` section 6): host plus UI under 250 MB at rest. Start-up was measured and
halved this week; nobody has measured memory on this head. No number about it exists yet, so
none is to be repeated from a document: measure.

## Measure (the packaged app, as a person runs it)

The app: CI's image of `6be29396` (run 51524788088, artifact `ci-appimage`; `gh api` REST only),
downloaded into its own new folder under your report folder and unpacked by you. The app code of
`fe1ceaaa` is the same (that commit changed tests and CI only).

States, each after the app has been left alone for 60 s, three runs each, the median reported:
1. first view on a new home after setup is skipped;
2. a home in use: about ten sessions, three bots, one room; the app relaunched; nothing opened;
3. one session open whose thread is long (200 rows or more, with code blocks and a diff);
4. Bots: a bot's chat open, then a room;
5. Settings opened on each page, then closed; the Store opened, then closed;
6. state 3 again after ten minutes untouched.
The stand-in Claude the harness provides is enough to make sessions and bots; say how you filled the home.

For every process the app started (the host, each WebKit process, the engine's processes, each
connector's program, `hx`): `Pss`, `Pss_Anon`, `Pss_File` and `Rss` from `/proc/<pid>/smaps_rollup`,
found by walking the process tree from the pid you recorded, never by name. "Host plus UI" is the
host process plus WebKit's processes; give the engine's side as its own total. Also, in states 2
and 6: CPU time used by each process over 60 s untouched (the app is meant to do nothing at rest).

## Find what holds it

The five largest contributors, each with evidence, for example: what the page keeps mounted
(DOM nodes, rows of sessions not shown, images and their decoded sizes, fonts and weights loaded
against those used); what the host keeps (caches without a bound, buffers, thread stacks: `smaps`
by mapping); what the engine loads at start that a session here cannot use (its log names what it
registers). The engine is not patched: for its side, measure and propose only.

## Cut

Only what is cheap, safe and measured: each fix with the same measurement before and after (three
runs), a test where one can hold it, and **no change to what a person sees** (CI now fails on any
screenshot that differs from its golden). Anything that changes behaviour, a setting's default,
what the engine loads, or a pixel: do not do it; propose it with the expected gain and the risk.

Checks for what you touch, once: the UI's tests for the files changed and `pnpm exec tsc --noEmit`;
`cargo test -p boopis-host --lib` and clippy if the host changed; `bash scripts/check.sh`.

## Final message, at most 20 lines

The table's headline (host plus UI, median, per state) against 250 MB; the engine's side; CPU at
rest; the five contributors; what you cut, with numbers; what you propose, with expected gain and
risk; what you could not measure. Aim for two and a half hours.
