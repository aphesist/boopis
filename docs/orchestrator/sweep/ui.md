# Comments out of the UI (`apps/desktop/ui`), one part of three

Rules: `/tmp/claude-0/s/179877145151/scratchpad/briefs/sweep/common.md` (read it first, all of it).
Your part, your worktree, your branch and your report folder are in the message that sent you here.
Make the worktree yourself from the commit that message names
(`git -C /home/user/boopis worktree add <path> -b <branch> <commit>`).

## Why

The owner's rule, in `AGENTS.md`: code carries no comments, because agents followed old comments
as if they were rules instead of questioning them. A rule belongs in a check or a test, or in an
area's guide with its reason; the reason for a change belongs in its commit message.
`scripts/check-comments.mjs` holds the line with a red list (`scripts/comments-red.json`). The
plugin and the Rust crates are done. The UI has 12,624 comment lines in 975 files left; three
agents take one part each, in files that do not overlap. Stay inside your part: another agent is
editing the others right now.

Read before you start: `apps/desktop/AGENTS.md`, `docs/kit/RULES.md` (for anything under
`src/components/v7/`), `docs/UI-LAB.md` for what the lab reads, and `scripts/check-comments.mjs`
itself for what it counts and what it lets stay.

## What to do with each comment

1. **It restates the code, or tells the history of a change** → delete it.
2. **It states a rule or an invariant** ("must", "never", "always", an order, a bound, why a value
   is what it is, what breaks if this moves) → find what fails when the rule is broken: a unit
   test, a guard under `src/guards/`, a rule of the lab (`tests/lab/rules.mjs`), a story's check.
   If something does, delete the comment. If nothing does and a test can hold it, write the test
   (its name says the rule) and see it fail with the rule broken, then delete the comment. If no
   test can hold it: a fact about the platform (WebKitGTK, a browser, the OS, a font) → one line
   `HAZARD:` (at most three a file); a design reason an editor of the area must know → one line
   in `apps/desktop/AGENTS.md` or `docs/kit/RULES.md`, with its reason.
3. **What a tool reads stays**: `@ts-expect-error` and its kin, `/// <reference`, lint and
   formatter directives, `/* @__PURE__ */` and other bundler annotations, coverage pragmas,
   licence lines, generated-file headers, and any marker a script of this repository parses (find
   them by reading the scripts, not by guessing). The check script knows most of them; where it
   counts one that a tool does read, say so in your report and leave the line.
4. **A doc comment that a generator turns into shipped or checked output** stays (a board
   number or a contract the lab reads, a description copied into a generated file). Prove each
   kind by showing the reader.
5. In CSS the same: a comment that explains a value goes; a rule about our own styles is a guard
   or a lab rule; a fact about a rendering engine is a `HAZARD:` line.

A comment that looks like a stale or wrong rule: do not act on it either way. Delete the comment
and list it in the report under "rules that looked wrong", with the file and what the code does.
**The owner designs the UI: you change no value, no word a person reads, no selector, no order of
anything.** If removing a comment makes a tool complain (a formatter wanting to join lines), let
the formatter have its way and nothing more.

## Proof that nothing a person gets has changed

- **The production build is byte-identical.** Build the UI at your base commit and at your head
  (`pnpm build`, into two folders outside the repository) and compare every file. A difference
  in any shipped file is a fault: find the edit and undo it. Give the two commands and the
  result.
- **For files the build does not ship** (tests, stories, the lab, scripts): a small script in your
  report folder that removes comments with the TypeScript compiler (`ts.transpileModule` with
  `removeComments`, no down-levelling) or, for CSS, the project's own CSS parser, and compares
  old and new. The report lists the count of identical files and every file that differs, each
  with its reason (a test added, a `HAZARD:` line kept).

## Checks, once each at the end (and for a folder as you go, if you like)

`pnpm exec tsc --noEmit`; the unit tests of the folders you touched, then the whole suite once
(`pnpm exec vitest run --reporter=dot`; other agents load this machine, so a test that times out
at 5 s under load is rerun alone before you believe it); `node tests/lab/static-scan.mjs`;
`pnpm lab:check --story <id>` for a handful of stories of your part if you touched their files
(CI fails on any screenshot that differs from its golden, and comments cannot move a pixel: if a
story differs, you changed more than a comment); `node scripts/check-comments.mjs --write` then
without `--write`; `node scripts/check-structure.mjs` (`--write` if a listed long file got
shorter); `node scripts/check-q1.mjs knip` and `jscpd`; `bash scripts/check.sh`. `nice` every
heavy command, and never run the app or the lab's full matrix.

The three red lists are shared with the other two agents: lower them only with the scripts'
own `--write`, as your last commit, so that the lead can redo that one commit after merging.

## Commits

One per folder or group of folders, subject like "modules/bots: comments out; the rules they
held are in tests", with a body that says what was carried where. The red lists last, alone.

## Final message, at most 15 lines

Comments before and after per folder; how many rules you carried into tests, guards, lab rules,
`HAZARD:` lines and the guides; the build comparison's result; the second proof's two numbers;
the checks; what you could not check; the two or three "rules that looked wrong" the owner should
hear about. Aim for three hours; if you run out, stop at a folder boundary with everything
committed and say which folders are left.
