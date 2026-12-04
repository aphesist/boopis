# The light-pass ledger

Every piece of work is a row here before anyone does it (PLAN.md section 4). A builder implements rows and nothing else.

| Column | Holds |
|---|---|
| id | `L-<area>-<n>`, for example `L-scroll-3` |
| area | scroll, shell, sidebar, dialogs, chat, dock, onboarding, settings, store, reveals, motion, idle, host, plugin, code |
| what | the change, in one line |
| source | one item of PLAN.md section 3, exact: the file and line, a board path, a clip with its frame numbers, or the owner's quote with its date |
| acceptance | the check from PLAN.md section 6 (R1–R13, G1–G5, a journey) or the board comparison that proves it |
| state | open, in progress, done (with its evidence: the commit, numbers, a strip), or question (with the QUESTIONS.md id) |

## Rows

Seeded in Phase 0 from `evidence/` (audit = `evidence/motion-audit-1204.md`, rec = `evidence/owner-recordings-1204.md`). Rows from the journey baseline and the code metrics follow once measured. A row whose visible motion no source fixes waits on MOTION-SPEC (`spec`) or a question.

| id | area | what | source | acceptance | state |
|---|---|---|---|---|---|
| L-scroll-1 | scroll | Settings page scroller: drop the bottom-only `mask-image`, make it a `.ui-scroll` inside an overlay-strip frame so it gets both edge fades | owner 4 Dec: "the little fade at the bottom ... no fade at the top"; rec 003924; audit E.1 row 1, E.4 (`dialog.css:34-36`, `dialog.ts:29`) | R5 guard; G3 on J8; top and bottom strips in the J8 strip | open (strip height: Q-1) |
| L-scroll-2 | scroll | Replace the `.ui-scroll` edge masks (`scroll.css:55-79`) with one overlay-strip frame (`::before`/`::after` on the frame, opacity from the existing `data-more-*` flags); every user sets `--scroll-ground` | audit E.1, E.3; precedent `session.css:10-15` (measured: mask = 2x frame time); PLAN R5 | R5 guard (no mask on a scroller); G3 on J4, J8, J13 | open |
| L-scroll-3 | scroll | Store and Keys dialog body (`dialog.css:44`) gets the same strips (no fade today) | audit E.1 last row, E.4; owner 4 Dec (top and bottom alike) | R5; G3 on J13 | open |
| L-scroll-4 | scroll | `--sb-a` scrollbar alpha: not inherited, so a scroll start does not restyle the scroller's subtree | audit C.6 (`scroll.css:14-17`, `scroll-edges.ts:43-62`); ADR-0025 precedent (README: 3.7 of 7.8 ms) | G1 on J4/J8; variant `no-sb-alpha` before/after | open |
| L-scroll-5 | scroll | Squircle re-snap: stop the global `transitionend`/`animationend`/`scrollend` re-snap storm; re-snap on layout events only, once per scroll end | audit C.5, E.2 (`squircle.ts:211-225,279,281`); PLAN R6 | R6 lint; G1/G3 on J8; variant `no-resnap` before/after | open |
| L-scroll-6 | scroll | Dictation wave and heard words: overlay strip instead of a mask; `k7-word-in` without `filter: blur` | audit E.1 (`composer.css:71-76,83`), E.3 last bullet; PLAN R1, R5 | R1 audit, R5 guard | open (look of the word entry: spec) |
| L-shell-1 | shell | Panel toggle starts in the click task: layout computed synchronously, probes cached (resize/theme/prefs only), `data-right-mode` written with `data-right`, `--dur-3` read once | audit A.1 rows 4,5,10; A.3 step 1 (`index.ts:252`, `layout.ts:22-29,62-116`) | G2 first change within 1 frame on J6; R6 | open |
| L-shell-2 | shell | Title pill travels with the panel instead of jumping (FLIP on `.k7-chrome__centre`) | owner 4 Dec: "the title thing there just jumps"; rec 003710 n=171, n=280; audit A.1 row 6, A.3 step 4 (`shell.css:81`, `window-chrome.css:11`) | G2 on J6 (>=5 positions, no jump >24 px); curve and duration: R11 | open (curve: spec) |
| L-shell-3 | shell | The bot pane never changes width: fixed-width drawer that translates in and out; hidden with `visibility`, never `display:none`; built when the bot opens | rec 003710 n=171-188; audit A.1 rows 3,9, A.3 steps 2,7 (`shell.css:144-155`, `details.ts:71-125`, `bots.css:168-169`); PLAN R3, R4, R9 | G2 and R4 on J6; R9 late-pop | open (motion: spec, "details panel" clip) |
| L-shell-4 | shell | Column, composer zone, dock and view shift by transform (one shared FLIP on `hx:layout`), not by width/left/margin | audit A.1 row 7, A.3 step 3, B.1 (`shell.css:46-56,134-141`, `dock.css:14`); STANDARDS §6; PLAN R1, R3 | R1 audit, G1/G2 on J6, J7, J11 | open |
| L-shell-5 | shell | Composer width with the pane open (720 to 600) moves with the shell instead of snapping; 600 stays | board S40 (via audit A.3 step 5); audit A.1 row 8 (`bots.css:156`, `session.css:58-59`); PLAN G2 | G2 on J6 (no one-frame size change) | open |
| L-shell-6 | shell | Notice toast travels with the layout instead of jumping | audit B.4 notice row (`notice.css:28-36`, `shell.css:229-231`); PLAN G2 | G2 on J6 with a notice shown | open |
| L-shell-7 | shell | Header right-hand buttons vanish for n=171-188: find the frame and cause with a frame probe before any fix | rec 003710; audit A.2 last row, A.3 step 8, D.5 item 3 | J6 frame strip in webkit-cpu shows the buttons every frame | open (measure first) |
| L-shell-8 | shell | Narrow-window scrim: v7 easing token and duration token instead of `--ease` and the 260 ms literal | audit B.1 scrim row (`shell.css:168-169`, `layout.ts:85-90`); PLAN R2 | R2 guard | open |
| L-shell-9 | shell | `is-resizing`: transitions off during resize without restyling every element through `*` | audit B.1 last row (`index.ts:303-313,367`); STANDARDS §6 ("no style recalculation of large subtrees") | G1 on J14 | open |
| L-sidebar-1 | sidebar | Sidebar to rail and back by transform/presence, not by `--hx-side-w` width travel over a scrolling list | audit B.1 sidebar row (`shell.css:46,101,125-128`); PLAN R1, R3 | R1, G1/G2 on J7 | open (motion: spec, "sidebar toggle" clip) |
| L-sidebar-2 | sidebar | Sessions/Bots tab lists: one duration set instead of the 100/200/300 mix; no mask on the moving list (L-scroll-2) | audit B.1 tab lists row (`shell.css:112-116`); PLAN R2, R5 | R2, R5, G1 on J2 | open |
| L-sidebar-3 | sidebar | Sessions/Bots segmented selection moves between tabs instead of jumping (thumb) | audit B.4 segmented row (`segmented.css:3-6,11,16`) | G2 on J2 | question (how it moves: spec "settings tabs" or Q-3) |
| L-dialogs-1 | dialogs | One `dialogPresence` for Settings, Store, Keys, New bot: card and `::backdrop` enter together (`@starting-style`), exit waits for the transition before `close()`; one animation, not two | audit B.4 dialog row (`dialog.css:11-12`, `shell.css:183-185`, `dialogs.ts:57,105`), D.1; PLAN R4 | R4 exit frames on J8, J10; G2 | open (curve: spec "modal" clip; New bot dialog locked) |
| L-dialogs-2 | dialogs | Command palette and go-to hint exit with motion instead of `hidden` | audit B.4 palette, go-to rows (`shell.css:178-180,214`); PLAN R4 | R4 on J9 | open (curve: spec "palette" clip) |
| L-dialogs-3 | dialogs | Menu/popover exit timer from the duration token, not a 160 ms literal | audit B.4 menu row (`menu.css:21-23`, `layer.ts:21-35`); PLAN R2 | R2 guard | open |
| L-chat-1 | chat | Status shimmer: no `background-position` steps animation repainting text; same look by a transformed layer | audit B.2 shimmer row, C.8 (`status-line.css:19-21`); PLAN R1, R8 | R1 audit on J5; G1 on J5 | open |
| L-chat-2 | chat | New-message entry: v7 easing token instead of the literal `cubic-bezier(.2,.8,.2,1)` | audit B.2 first row (`room.ts:275`, `group-room.ts:326`, `md-view.ts:53-54`); PLAN R2 | R2 guard | open |
| L-chat-3 | chat | A bot switch swaps the thread in one frame | audit B.2 thread row (`room.ts:155-190`) | G2 on J3 | question (what the switch looks like: Q-4) |
| L-chat-4 | chat | Content under a disclosure, tool row or queue fold appears with no motion while its chevron turns | audit B.4 disclosure row, D.4 step 4 | G2 | question (reveal motion: spec or Q-5) |
| L-dock-1 | dock | Dock `animate()` literals (160, 100, `i*40`, cubic-bezier) to tokens; composer-hide under the dock and the stack cluster off the v6 `--ease` | audit B.3 (`dock/index.ts:550,568,644`, `dock.css:58`, `orb.css:40,63`); PLAN R2 | R2 guard | open |
| L-idle-1 | idle | Per-second clocks and polls run only while visible and redraw only on a change of text | audit B.5 pollers, C.9 (`card.ts:87`, `children.ts:97`, `conversation.ts:389`, `session/new.ts:91`, `host/live/details.ts:199`); PLAN R8 | G4 on J15 | open |
| L-idle-2 | idle | `hx:state`/`hx:layout` listeners act only on the keys they use | audit C.10 (`bots/details.ts:99`, `session/details.ts:281-282`, `dock/index.ts:855-856`); PLAN R6 | G1 on J6, J7 | open |
| L-idle-3 | idle | Ambient orbs at rest | audit C.1 (`orb-runtime.ts:1-30`); PLAN G4, P2 "the orbs' rest policy"; owner standing: an orb is never redrawn | G4 on J15 | question (what a resting orb looks like: Q-2) |
| L-motion-1 | motion | Reduced motion is a short opacity dip for the layout, the sheet and the dialogs, not a 1 ms snap | audit B.6 (`tokens.v7.css:430-432`, `tokens.css:332-334`, `shell.css:206-208`); STANDARDS §8 "reduce, never freeze"; PLAN R10 | R10 reduced-motion run of every journey | open |
| L-motion-2 | motion | Diagnostics shows reduced motion, the renderer policy and the last interaction's frame times | audit A.2 "check first", D.5 items 1-2; PLAN section 5 (last line) | the line appears in Diagnostics; lab story | open |
| L-code-1 | code | Static check R1: transitions, keyframes and `animate()` keyframes animate only `transform`, `opacity` (and `filter` on listed small leaves); today's violations are a red list that can only shrink | PLAN §6 R1, §8 P1 | the check runs in `pnpm test`; red list counted | open |
| L-code-2 | code | Static check R2: every duration and easing in CSS and `animate()` is a token; red list of today's literals and v6 `--ease` uses | PLAN §6 R2 (`kit.guard.test.ts`), §8 P1 | the check runs in `pnpm test`; red list counted | open |
| L-code-3 | code | Static check R5: no `mask-image`/`clip-path` on a scroller or a moving element in the CSS; red list | PLAN §6 R5, §8 P1 | the check runs in `pnpm test`; red list counted | open |
| L-code-4 | code | Lint R6: no layout reads (`getBoundingClientRect`, `getComputedStyle`, `offset*`, `client*`, `scroll*` reads) inside transition, scroll, resize or observer handlers outside the shared scheduler; red list | PLAN §6 R6, §8 P1 | the check runs in `pnpm test`; red list counted | open |
| L-code-5 | code | Lint R7: no `innerHTML` assignment outside builders; red list | PLAN §6 R7, §8 P1 | the check runs in `pnpm test`; red list counted | open |
| L-code-6 | code | Checks R12 (file length: TS 400, Rust 600, generated excepted) and R13 (comment length at most two lines), each with a red list | PLAN §6 R12, R13, §8 P1 | the checks run in CI; red lists counted | open |
| L-code-7 | code | Delete `legacy/` (70 files, 14,888 lines; no importer); point the `hx-pack` redact test corpus at a kept dir | PLAN §2 C2 ("`legacy/` is deleted"); baseline/metrics.md §8 | `legacy/` absent; `cargo test -p hx-pack` green; C6 delta | open |
| L-code-8 | code | knip in Q1 with one tracked config (entries from metrics.md §3, generated files ignored); remove the ~262 unused exports and ~105 unused types it lists in hand-written files | PLAN §2 C2, §6 R12; metrics.md §3 | knip clean in CI | open |
| L-code-9 | code | Remove the 4 unused Rust deps (`hx-mods`: tracing, uuid; `hx-pack`: grep-matcher, tracing); cargo-machete in Q1 | PLAN §2 C2, §6 R12; metrics.md §5 | `cargo machete` clean in CI | open |
| L-code-10 | code | vulture in Q1 with a tracked whitelist for the hook tables; delete the rest of the 102 hits at 60% | PLAN §2 C2, §6 R12; metrics.md §6 | `vulture --min-confidence 60` clean | open |
| L-code-11 | code | jscpd in Q1, at most 3% per language and per area; bring `hx-pack` tests (3.9%) and e2e tests (3.2%) under it; merge the named clones (plugin `__init__` 45 lines, chatgpt/copilot, oauth, plan/hostops) | PLAN §2 C1, C3, §6 R12; metrics.md §4 | jscpd check in CI | open |
| L-code-12 | code | Split the 114 files over the R12 limits (33 TS, 81 Rust), per area during its pass; list in `baseline/files-over-limit.tsv` | PLAN §6 R12, §8 P3/P4; metrics.md §2 | L-code-6 red list shrinks to 0 | open |
| L-code-13 | code | Comments over two lines (TS 601, CSS 65, Rust 1,237, Python 456) and board references in code (927) shortened or moved to COVERAGE rows, per area during its pass | PLAN §2 C5, §6 R13; metrics.md §7 | L-code-6 comment red list shrinks to 0 | open |
| L-code-14 | code | Count and clear `boopis-host` and `boopis-dictation` unused warnings (not measured here: system libs missing) | PLAN §2 C2; metrics.md §5 | clippy `-D warnings` in CI (already) plus `unused` count 0 | open |
| L-code-15 | code | `design/v6` (15,534 lines, served as `/v6/` by the lab's parity tests) | PLAN §2 C2 ("every v6 part a v7 one replaced"); metrics.md §8 | — | question (Q-6) |
