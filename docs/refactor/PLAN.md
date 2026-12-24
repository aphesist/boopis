# The light pass

The plan for making boopis light, smooth and consistent, built on our own material, while the remaining features land.

**Status:** written 4 December 2026; approved by the owner the same day ("plan approved, go ahead with phase 1 when ready").

## 1. Why this pass exists

- **The rules exist, but nothing enforces them.**
  - The rules are STANDARDS §6 (only `transform` and `opacity` animate, the display's full rate, no layout reads in a frame), the repass's rules (now in `apps/desktop/AGENTS.md`), and `docs/kit/RULES.md`.
  - None of them is checked on the real app's journeys. The perf harness (`apps/desktop/ui/tests/perf`) is not in CI. Its six scenarios are idle, the dock, tab switch and resize, with no scroll, panel, sidebar or dialog.
- **So each builder made local choices.**
  - `session.css` measured that a mask on a scroller costs twice the frame time and replaced it.
  - The same mask stayed on every other scroller and on the Settings page.
  - The owner's recordings show the result:
    - Settings scrolls at 8–10 fps.
    - The bot panel opens with a one-frame snap, a 170 ms blank, then a second jump (`evidence/`).
- **Agents decided things no source covered**, recorded as "decided (the lead)" and "derived". That stops (section 4).
- **The code grew by accretion.** The UI is 50k lines of TS and 4k of CSS, the host 111k lines of Rust, the crates 56k, the plugin 60k of Python. Its comments narrate history.

## 2. The goal

Done means all of these hold, measured by the checks in section 6.

### Feel
| | Target |
|---|---|
| G1 frames | Every journey (section 5) runs at the display's rate on the owner's machine (STANDARDS §6). In CI (Chromium, and WebKitGTK under Xvfb at 60 Hz): no frame over 20 ms, at most 5% over budget, no long task over 50 ms during a journey. |
| G2 no snap | Everything that moves shows at least 5 intermediate positions, with no one-frame jump over 24 px. The first visible response comes within one frame of the input. Nothing pops in after its surface opened. |
| G3 scroll | The scroll position changes on at least 90% of frames while scrolling, and no step is over twice the median step. |
| G4 rest | Nothing runs while nothing changes on screen: no rAF, no timer, no infinite animation. CPU stays under 1% at rest with six bots in view. |
| G5 start | Interactive in under 800 ms; host plus UI under 250 MB of private memory at rest (STANDARDS §6). |

Note on G2, how the 24 px limit is read (lead, 4 Dec 2026): "A frame counts as a snap when its displacement is over 24 px and either neighbouring frame moved less than a quarter of it, or when the move takes fewer than 3 frames from start to rest. Continuous motion over 24 px a frame passes only if it rises and settles across at least 3 frames on each side of the peak." Read as (lead, 4 Dec): at least 3 moving frames (over 0.5 px) on each side of the peak, not a strictly monotonic rise and fall. Reason: the owner's Smooth spring peaks about 27 px a frame on the 356 px details pane; the measured faults were single-frame jumps of 157-700 px. The harness applies it in `apps/desktop/ui/tests/perf/snap.js` (G2 and R3).

### Code
| | Target |
|---|---|
| C1 one way | One implementation per concern (AGENTS.md invariant 7). The reuse registry (STANDARDS §9) gains the UI primitives: scroll edges, flip, presence, the layout scheduler, live patching. |
| C2 no dead code | knip (TS), cargo-machete and the unused warnings (Rust), and vulture (Python) all run clean. `legacy/` is deleted, and so is every v6 part a v7 one replaced. |
| C3 duplication | At most 3% duplicated lines per language (jscpd). The baseline is recorded at P0. |
| C4 one shape | One file layout per kind: kit component, screen module, host service, plugin tool. It is written once in STANDARDS and checked by a structure lint. |
| C5 comments | Code carries no comments beyond what a tool reads, licence lines, doc comments a generator ships, `SAFETY:` and one-line `HAZARD:` notes (the owner, 23 December: "ban most if not all code-commenting"; asked to confirm, "sure"). A rule lives in a check or in the instruction files with its reason. Until an area is swept its count sits on the red list. |
| C6 smaller | Every area pass reports lines removed and added. The total goes down. |

### Features
| | Target |
|---|---|
| F1 | Every COVERAGE row is `matched` or owner-approved. Every 0.2.0 and 0.3.0 row works, every control is wired, and nothing is shown before it works. That includes the bot's computer, feedforward and the rest of the in-app functionality. |

## 3. The base: what decides, highest first

1. **The owner's words.** `docs/refactor/OWNER.md` (today's directives, verbatim), `docs/design/v7/DECISIONS.md` (his UI decisions, one list), the `decided` rows in COVERAGE, and the owner decisions in `docs/DECISIONS.md`.
2. **The kit.**
   - `apps/desktop/ui/src/components/v7`;
   - `docs/kit/RULES.md`, `STATE.md`;
   - `styles/tokens.v7.css`;
   - `docs/design/v7/DESIGN-SYSTEM.md` on `origin/w31/design-system-v7` (the written spec: the boards and the owner's decisions outrank it).
3. **The boards:** `origin/w33/boards-archive`, as `docs/design/v7/COVERAGE.md` maps them, including which board wins where two draw the same part.
4. **The owner's motion references:**
   - `docs/refactor/MOTION-SPEC.md`, measured frame by frame from the reference clips the owner recorded: details panel, sidebar toggle, settings tabs, palette, modal, the bot's states, new bot, approvals, streaming, voice, the bot's computer;
   - the owner's recordings of boopis, analysed in `docs/refactor/evidence/`.
5. **Engineering:**
   - `AGENTS.md` invariants, `docs/STANDARDS.md`, `docs/DECISIONS.md`;
   - `docs/specs/*` (with `origin/w32/session-specs`);
   - `docs/research/120hz.md`.
6. **The plans:** `docs/PLAN-0.2.0.md`, `PLAN-session-waves.md`, `PLAN-w31-foundations.md`, all on `origin/notes/parked-work`.

The higher source wins. A gap, or a conflict between two sources at the same level, becomes an owner question (section 4).

**23 December 2026 (the lead).** Items 2 and 3 are read together. The kit is how the boards are built: where a kit part and the latest approved board of a screen disagree, the kit is fixed to the board, as the repass's rule 3 said, unless a later decision of the owner changed that part. Told to the owner the same day.

## 4. How work is decided: no agent decides what to do

- **Work exists only as rows in `docs/refactor/LEDGER.md`.** A row holds:
  - the id and the area;
  - what changes;
  - its source: one item of section 3, with the exact file and line, board, clip with frame numbers, or the owner's quote with its date;
  - its acceptance: a named check from section 6, or a board comparison;
  - its state.
- **A builder gets rows, not goals.** It does those rows and nothing else. Review reverts any hunk that maps to no row.
- **A gap becomes a question, not a choice.** If no source says what the person sees, or how it moves, the item goes to `docs/refactor/QUESTIONS.md` and waits. A question row holds:
  - the question;
  - the options, shown as a lab render or a clip frame;
  - what the nearest source says.
  The lead batches the questions to the owner.
- **No new "derived" or lead-decided sources.** Neither is a valid source for anything new. The existing ones go to the owner for approval in batches (COVERAGE list 2).
- **23 December 2026: a gap no longer waits.** The owner was asked whether a screen or state that no board covers still waits for him, with this proposal: build the nearest thing from kit parts and the boards, show it to him in batches, and treat it as undecided until he has seen it; only heavy matters wait. His answer: "didnt quite understood this one. again, do your thing." So the proposal is the rule, and it replaces the two points above for anything new. He decides by seeing it: every such screen goes to him with a picture, and nothing of the kind is released unseen. Heavy matters still wait for him: an invariant, a decision of his, an approved board, the architecture.
- **What is free and what is not.**
  - How a helper is written, under the visible surface and within the contract (section 6), is free.
  - Architecture is not: a new primitive, a module layout, or removing a code path needs a row sourced to this plan or to an owner answer.
- **A row closes with its evidence:** the check's before and after numbers, and a frame strip for anything visible.

## 5. The journeys: the set every change is measured on

| | Journey |
|---|---|
| J1 | Launch to interactive |
| J2 | Sessions and Bots tab switch |
| J3 | Open a bot's chat from the sidebar |
| J4 | Scroll a long conversation (60 messages) |
| J5 | A reply streaming while the bot works (status line, orb state) |
| J6 | Open and close the bot panel from the title pill |
| J7 | Collapse the sidebar to the rail and back |
| J8 | Settings: open it, scroll every page, switch pages, close it |
| J9 | Menus, popovers, tooltips, the command palette |
| J10 | The New bot dialog through to the first message |
| J11 | Dock: open, expand, pages, minimise |
| J12 | Onboarding from start to finish |
| J13 | Store: scroll and open an item |
| J14 | Window resize and maximise |
| J15 | 60 s at rest with six bots in view |
| J16 | A room with bots replying |

Each journey runs in four places:
- Chromium (CI, deterministic);
- WebKitGTK under Xvfb (CI, the engine Linux ships);
- the real AppImage (the harness);
- macOS (CI, WKWebView).

On the owner's machine, Diagnostics reports the renderer, the refresh rate, reduced motion, and the frame times of the last interaction.

## 6. The contract: every rule has a check

A rule without a check is not a rule.

| | Rule | Check |
|---|---|---|
| R1 | Only `transform` and `opacity` animate; `filter` only on small leaves | Static: CSS lint on transitions and keyframes, and on `animate()` keyframes. Dynamic: an audit of `getAnimations()` properties in every journey. |
| R2 | Durations and easings come only from tokens | Static guard (`kit.guard.test.ts`) |
| R3 | A state change that moves layout uses `flip()` or `presence()` | The journey jump detector (G2) |
| R4 | Every surface that enters also exits; no `hidden` or `display:none` during a transition | Journey exit frames, and a static guard |
| R5 | No mask, `clip-path` or inherited animated custom property on a scroller or a moving element; edge fades are overlay strips, top and bottom alike | A computed-style guard in the lab, and G3 |
| R6 | No layout reads in transition, scroll, resize or observer handlers, except through the shared scheduler | A lint rule, and the long-task check |
| R7 | Live updates patch in place; a mounted region is never re-rendered with `innerHTML` | A lint rule (assignment outside builders), and `stability.interact` |
| R8 | Nothing runs at rest: loops, intervals and infinite animations stop when hidden or idle | The G4 check (rAF callbacks and timers counted over 10 s at rest) |
| R9 | What a surface needs is drawn when it opens; data fills reserved space | The G2 late-pop check |
| R10 | Reduced motion is a short opacity dip, never a snap and never a freeze | A reduced-motion run of every journey |
| R11 | Motion matches MOTION-SPEC where it covers the transition: duration within ±1 frame, the same curve, the same parts moving | A journey trace compared with the spec |
| R12 | Code: tsc strict, clippy `-D warnings`, ruff, pyright, knip, cargo-machete, vulture, jscpd at most 3%, the structure lint, files at most 400 lines (TS) or 600 (Rust) except generated | Q1 |
| R13 | No comments beyond the allowlist (C5) | `scripts/check-comments.mjs`, with a red list per file that only shrinks; the old two-line limit in `check-structure.mjs` stays until its list is empty |

## 7. The QA flow

### Who does what
| Role | Who | Does |
|---|---|---|
| Owner | the owner | Approves this plan, answers questions, approves visible results |
| Lead | the main session | Owns `LEDGER.md`, `QUESTIONS.md` and `LOCKS.md`, runs the feature track, integrates both tracks, sends the owner only verified results |
| Light-pass orchestrator | its own session (Opus) | Turns the phases into ledger rows, runs workers, reviews, merges into `w35/light`, keeps CI green |
| Builders | Opus for primitives, the renderer, the host and anything cross-cutting; Sonnet at high effort for area migrations that apply a primitive to rows | Implement rows |
| Reviewer | a fresh Opus agent per change | Gets the diff and the rows, not the builder's summary. Checks that every hunk maps to a row, the contract, and the deletions. Can only send work back. |
| QA | a Sonnet agent at high effort | Runs the journeys on the real build and reads the recordings frame by frame |

### Gates on every change
A change merges only when every gate is green, in this order:
- **Q1 static:** tsc, the lint rules for R1, R2, R5, R6 and R7, knip, jscpd, the structure lint, clippy, ruff.
- **Q2 tests:** unit and behaviour.
- **Q3 lab:** today's checks plus the board comparisons.
- **Q4 journeys:** G1–G4, R3, R4 and R8–R11, in Chromium and WebKitGTK in CI. Blocking. Baselines are stored, and a regression over 10% fails.
- **Q5 review:** independent; traceability and the contract.
- **Q6 QA:** the real AppImage, with frame strips for anything visible.
- **Q7 owner:** visible changes only, batched, as before-and-after strips.

## 8. Phases

| Phase | Work | Exit |
|---|---|---|
| **P0 baseline** (no app code) | Gather sources (MOTION-SPEC, evidence, OWNER.md). Script J1–J16 in `tests/perf`. Record baseline numbers and frame strips for every journey in every engine, and code metrics: lines per area, knip, jscpd, machete, vulture. Seed the ledger from the evidence, the audit and the metrics. | The baseline report goes to the owner, and the owner OKs this plan |
| **P1 checks first** | Q1 rules and Q4 journeys in CI. Today's violations become a red list that can only shrink. | CI runs every check, and the red list is counted |
| **P2 foundations** | The shared primitives: scroll frame with overlay strips, `flip`, `presence`/`drawer`/`dialogPresence`, the layout scheduler, live patching, and motion tokens for the curves MOTION-SPEC measured. Renderer facts shown in Diagnostics. The orbs' rest policy. | Primitives in the kit with stories and tests; STANDARDS §6 and §9 updated |
| **P3 area passes**, in order of what the owner sees | Scroll everywhere, then the shell layout (panel, title, column, composer, toast), sidebar and tabs, dialogs and palette, chat (streaming, status), dock, onboarding, settings pages, store and mods, reveals, reduced motion. In each area: migrate to the primitives, delete what they replace, remove duplicates, rewrite comments, pass Q1–Q6, close rows with evidence. | Per area: its journeys green, its red rows gone, its line count down |
| **P4 host and plugin** | The Rust host and crates, and the Python plugin, under the same contract. Plus the host events that feed the UI: events per frame, IPC batching, the `hx:state` fan-out. | Q1 clean; the host budgets (STANDARDS §6) in CI |
| **P5 lock-in** | The red list is empty. STANDARDS is rewritten short, with each rule beside its check. `legacy/` is gone. These docs are folded into STANDARDS and DECISIONS, and `docs/refactor` is removed. | Nothing left in the ledger |

## 9. The feature track runs alongside

- **The lead keeps building features on `w33/repass`:**
  - the New bot popup and the team build (running);
  - the guided first run;
  - the bots-at-work feedback (the bot's states, from MOTION-SPEC);
  - the bot's computer;
  - feedforward (`docs/specs/feedforward.md`);
  - the remaining 0.2.0 and 0.3.0 rows.
- **From P2 on, feature work uses the primitives** and passes Q1–Q6. No new code adds to the red list.
- **One track per area at a time,** recorded in `docs/refactor/LOCKS.md`. The light pass takes an area once the feature track is out of it.
- **Merges:**
  - `w33/repass` merges into `w35/light` daily;
  - `w35/light` merges back into `w33/repass` after each area pass, with CI green;
  - releases only with the owner's OK.

## 10. What the owner sees

- After P0: the baseline report, with every journey's numbers and frame strips, the red list and the code metrics.
- After each area: before-and-after strips and numbers for its journeys, and the lines removed.
- Questions in batches, each with pictures and the options side by side.
