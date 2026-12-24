# Comments out of `crates/`

Rules: `/tmp/claude-0/s/179877145151/scratchpad/briefs/sweep/common.md` (read it first, all of it).

**Worktree** `/tmp/claude-0/s/179877145151/scratchpad/wt/sweep-crates`, **branch** `work/sweep-crates`,
made by you from the commit `fe1ceaaa` (`git -C /home/user/boopis worktree add <path> -b work/sweep-crates fe1ceaaa`).
**Report** `/tmp/claude-0/s/179877145151/scratchpad/reports/sweep-crates/REPORT.md`.

## Why

The owner's rule, in `AGENTS.md`: code carries no comments, because agents followed old comments
as if they were rules instead of questioning them. A rule belongs in a check or a test, or in an
area's guide with its reason; the reason for a change belongs in its commit message.
`scripts/check-comments.mjs` holds the line with a red list (`scripts/comments-red.json`): 5,441
comments in 205 files under `crates/` are still on it. The plugin was swept earlier. You do `crates/`.

## Scope

Everything under `crates/` (sources, tests, examples, benches, build scripts, the crates' own
`Cargo.toml` files) and the root `Cargo.toml` for the one lint below. Nothing under `apps/`,
`plugins/`, `tests/`, `scripts/` (except the two red lists, through `--write`).

## What to do with each comment

1. **It restates the code, or tells the history of a change** → delete it.
2. **It states a rule or an invariant** ("must", "never", "always", an ordering, a bound, a reason a
   check denies) → find the test that fails when the rule is broken. If one exists, delete the
   comment. If none exists and a test can hold it, write that test (its name says the rule) and
   show it fails when you break the rule, then delete the comment. If no test can hold it:
   a fact about the platform (a kernel, a file system, an OS call's behaviour) → one line
   `HAZARD:` (at most three a file); a design reason an editor of the area must know → one line in
   `crates/AGENTS.md` or `crates/hx-sandbox/AGENTS.md`, with its reason.
3. **`SAFETY:` on an `unsafe` block** stays.
4. **A doc comment that a generator turns into shipped output** stays: the `///` lines `clap`
   turns into `hx`'s help, anything a build script or macro copies into a generated file, a
   schema or an error catalogue. Prove each kind: the output is byte-identical before and after
   (`hx --help` and every subcommand's `--help`; the generated files).
5. **Every other doc comment** goes. The workspace lint `missing_docs = "warn"` (root `Cargo.toml`)
   demands them and so contradicts the rule: remove that lint, and the `allow(missing_docs)`
   attributes it made necessary. Do not narrow or widen any item's visibility for it.
6. **What a tool reads** stays (`// SPDX`, `#!`, `// @generated`, `rustfmt::skip`, lint
   directives are attributes, not comments).

A comment that looks like a stale or wrong rule: do not act on it either way. Delete the comment
and list it in the report under "rules that looked wrong", with the file and what the code does.

**The sandbox, the file transaction (pack, ship, rewind) and anything that decides allow or deny**
are where a lost invariant costs most. There, every comment of kind 2 gets a line in your report:
the rule, and the test, `HAZARD:` or guide line that now holds it.

## Proof that only comments changed

Write a small script in the report folder (not in the repository) that removes comments from a
Rust file the way `scripts/check-comments.mjs` finds them, and normalises whitespace. Run it on
the old and the new version of every file you touched. The report lists: files whose stripped text
is identical (a count), and every file where it is not, each with the reason (a test added, the
lint removed, a `HAZARD:` line kept). A file changed for any other reason is a fault: undo it.

## Checks, once each at the end (and per crate as you go if you like)

`cargo fmt --all --check`; `cargo clippy --workspace --all-targets -- -D warnings` (the host
included: removing the lint must leave it clean); `cargo test` for each crate under `crates/`;
`node scripts/check-comments.mjs --write` then without `--write`; `node scripts/check-structure.mjs`
(`--write` if a listed long file got shorter); `bash scripts/check.sh`. The sandbox's own tests
need what `crates/hx-sandbox/AGENTS.md` says; what cannot run here, name it.

## Commits

One per crate (or per group of small crates), subject like "hx-pack: comments out; the rules they
held are in tests" with a body that says what was carried where. One for the lint.

## Final message, at most 15 lines

Comments before and after per crate; how many rules you carried into tests, `HAZARD:` lines and
the guides; the proof's two numbers; the checks; what you could not check; the two or three
"rules that looked wrong" the owner should hear about. Aim for three hours; if you run out of
time, stop at a crate boundary with everything committed and say which crates are left.
