# Orchestrator's memory: the v7 rebuild of boopis

This file is the lead's notebook (the owner: "keep updating that file every time something happens"; the owner does
not need to be sent it). The lead reads it at the start of every working turn and after every context summary, and
writes in it every time something happens: a decision, a report, a finding, a change of plan. Builders read `docs/design/v7/REPASS.md` on `w33/repass` (their rules);
this file holds the wider picture: the goal, what went wrong, the plan, the guards and the current state.

Last updated: 23 December 2026 (section 13, the repass; section 12 is the hand-over; sections 1 to 11 are as they
stood on 4 December).

## 1. The goal (the owner's words)

"The fully functional boopis app, fully refactored, with our new UI-kit design system fully applied on all the
screens, and all the features we were planning to add onto the 0.2.0 and 0.3.0 release."

"It needs to use the boards as a full base, but the boards didn't draw every single screen possible, or every state
that exists in the system."

## 2. What happened (so it is not repeated)

| When | Event |
|---|---|
| 23 Nov | The owner approved the v7 design in this session: about 330 boards (v7 system, Bots, Session tab, dock, onboarding, the bots' look, the notch), and many decisions in words. 0.1.10 released. PLAN-0.2.0 agreed. |
| 23–25 Nov | Wave A (base merge) and wave B (lab checks, the v7 kit, orb3) built. Wave C started: five builders, one per surface. |
| 25 Nov | The owner rejected the wave C build: it looked nothing like the boards. About 8 hours and, by the owner's count, 25% of a weekly limit were wasted. |
| 25 Nov | Repass started: boards archived in the repo, `pnpm lab:board` built, boards 11, 17 and S17 matched and wired. The owner: "much better, should've been looking like this since the start." |

**Why it failed (the lead's mistakes):**
1. The boards and their source were only in the scratch folder. Briefs pointed builders at the written spec.
2. The lead accepted screens that still held v6 parts (composer, session screens, dock) and sent a build anyway.
3. "0 lab findings" and green CI were treated as proof. They check spacing rules, not whether a screen is its board.
4. The lead did not put a screen beside its board before sending it to the owner.
5. The owner's decisions were spread over several files and the chat; a later decision (the K02 sidebar) was missed.
6. Work was split by surface among parallel builders who each left "v6 remains" for someone else.

## 3. What is true, in order of precedence

1. **The owner's latest words** in this session.
2. **The owner's recorded decisions:** section 9 here; `docs/PLAN-session-waves.md` ("Owner decisions", "Owner picks",
   "Owner on onboarding and the bots' look"); `docs/PLAN-w31-foundations.md` ("Owner answers" and later);
   `docs/PLAN-0.2.0.md` ("Owner decisions"); `docs/design/v7/REPASS.md` on `w33/repass`.
3. **The latest approved board** of a screen. Boards live on `origin/w33/boards-archive` (images and sources) and in
   `docs/design/v7/boards/src/` on `w33/repass`. A later board replaces an earlier one for the part it redraws:
   - **K02** (`bots/K02-*-main44-*`, source `bots/src-k02/`) replaces boards 11, 12 and 13's **open sidebar**: the
     Sessions / Bots switch on top, the boopis bot at 44 under it, rows as K02 draws them, "Groups".
   - **room12 / bot11 / bot17** (`botscreens.js`, Grok parity) are the threads of boards 12, 11 and 17.
   - **Dock K01–K08** (second set, one dock component) replace board 16's dock.
   - **Onboarding round 3** (`O-P*`, `O-S*`, `O-H*`, `O-B*`) replaces rounds 1 and 2.
   - **S17–S41** (session-boards) replace the earlier Session cards S1–S20 where both draw a screen.
   - **S20–S23 replace boards 10 and 13** for a started session (thread, title pill, composer line). Boards 10–16
     were approved at 06:25 on 23 Nov, the Session boards at 08:11–09:06 with the owner's picks. The lead briefed
     the session builder with board 10 first and corrected it mid-step when the coverage map showed the conflict.
   - The order boards were sent in is in `scratchpad/sent-files.json` (every file sent to the owner, with times).
4. **The written spec:** `docs/design/v7/DESIGN-SYSTEM.md`, `SESSION-TAB.md`, `ORBS.md`, `ONBOARDING.md`,
   `docs/specs/*`. Where text and board differ, the board wins and the difference goes to the owner.
5. **What v6 did.** Behaviour that worked is kept unless a decision removed it.

When two sources disagree and no later decision settles it: ask the owner, keep the nearest drawn state meanwhile.

## 4. How a screen is built (every step)

The builders' rules are in REPASS.md: it matches, it works, it is the kit, it is a component with all its states,
it is readable, nothing invented, the board wins over a lab rule. In short:

- The real app screen, on the board's content, is compared with the board by `pnpm lab:board` (dark and light).
- Every control works wherever the app can do the job; nothing v6 did is lost; a missing feature means a disabled
  control with a reason, on a list.
- Looks live in the kit (`src/components/v7`); screens compose and place. The registry `docs/UI-COMPONENTS.md` is
  kept true. The v6 code a screen replaced is deleted.
- Each component has lab stories for its states and behaviour tests.

## 5. Screens and states no board draws

The boards draw the main screens, not every screen or state (example: the mention capsule in the composer).

1. **The coverage map** (`docs/design/v7/COVERAGE.md` on `w33/repass`, built in phase 1): every screen, dialog, menu
   and state the app has (from the modules, the v6 lab stories and the feature list) in one table, each row marked
   **board** (which one), **decided** (an owner decision describes it), or **derived**.
2. **A derived screen or state** is composed only from kit components, tokens and the patterns of the nearest
   boards (the same-component rule, the corner and row rules, the calm rules). No new look, size or colour.
   If it cannot be composed that way, it needs a design: 2–3 options rendered for the owner.
3. Derived screens are rendered in the lab, checked by the lead against the nearest boards, and sent to the owner in
   **batches** (one contact sheet per area) for approval. Work continues meanwhile; nothing derived is released
   unapproved.
4. Once approved, a derived screen's render becomes its reference image (`boards.json`, marked "derived, approved").

## 6. What could go wrong, and the guard

| Risk | Guard |
|---|---|
| A screen that doesn't match is called done | `lab:board` numbers in every report, and the lead looks at every sheet in both themes before the owner sees it |
| A mock-up instead of the app | The lead checks the story boots the real app with provider data (no board HTML in `src/modules`) |
| Looks right, does nothing | The report's control table (wired to what, or why disabled); behaviour tests; the lead spot-checks |
| A v6 feature lost in a conversion | Before converting, the builder lists what the v6 screen did; the report accounts for each item |
| A one-off screen instead of kit components | The lead reads the diff's shape: kit files and registry change, module CSS holds placement only |
| A stale board used | Section 3's replacement list; the coverage map names the one reference per screen and region |
| An owner decision missed | Every decision is added to section 9 the turn it is made, and to REPASS.md when it binds builders |
| Builders collide or leave gaps | One builder at a time on anything that touches the kit; steps sized to finish; parallel only on disjoint areas after the kit settles |
| A builder runs out of room | Steps of one or two screens; "stop at a clean commit and report what is left" |
| Usage wasted | Proof before volume: a new kind of screen is proven on one case first; no full CI or long runs until a phase gate |
| Container restart or scratch wipe | Everything worth keeping is committed and pushed; boards are in the repo |
| Regressions as screens convert | `lab:board --all` in every report; unit tests; full CI and a real-engine pass at each phase gate |
| The lead forgets after a summary | This file |

## 7. The plan

Each phase ends at a gate. The lead does not start the next phase's volume work until the gate holds.

**Phase 0: the repass's base (done).** Boards archived, `lab:board`, the rules, boards 11, 17 and S17.

**Phase 1: the map and the shared parts.**
- Board 12 with the K02 sidebar: the group room, the sidebar as one component (open, rail, both tabs). In progress.
- The coverage map (section 5) and one owner-decision register folded into REPASS.md.
- The composer as one complete component: mentions as capsules with the "@" menu, attachment chips, the line and its
  quick menu, held and queued messages, the bot, room, session and dock variants.
- Gate: boards 11, 12, 17 and S17 match and work; the map exists; the owner has seen the first derived batch.

**Phase 2: every screen that exists today, on the kit.** One step at a time, in this order:
1. A started session: conversation, tool rows, AskCard, the finished turn, the composer (10, 13, S20–S23, S33–S38).
2. The dock (16, K01–K08), including the two small differences left on S17.
3. Settings, Store, Connectors, the palette, dialogs and menus (14, 15, S39, S40 and derived).
4. Onboarding, the one continuous first run (O-*), with its motion.
5. Everything else on the map: bot settings, new bot and new group, forms and cards, mods, sign-ins, errors, empty
   states, narrow widths.
- Gate: no v6 component, token or stylesheet is left in the app (`ui.*` and `tokens.css` deleted); lab rules and
  goldens reconciled with the boards; full CI green; a pass on a real engine; a test build the owner accepts.

**Phase 3: 0.2.0's remaining features.**
- Wave D foundations, each with its UI on the kit: host protections, the rules engine and its UI (this enables
  "Allow all this turn" and "Always allow"), team ops, feedforward live, blanks inline.
- Wave E: the macOS notch helper: **moved to 0.4.0 by the owner (26 Nov)**. The dmg ships unsigned (owner decision).
- Already in the base: governed bots, local API 0.2, macOS, Session S0 (launch settings, the permission scale,
  rewind, sessions stay live).
- Gate: every 0.2.0 feature works on a real engine; installers for Linux, Windows, macOS; the owner's OK to release.

**Phase 4: 0.3.0, the Session waves.** Each feature is built with its screen (boards S18–S40), so nothing is drawn
before it works.
- S1: session metadata and search, worktrees, follow-ups (steer, queue, stop), the session inbox.
- S2: commit, push and PR; diff review; the terminal and the tabbed right panel; plan turn; fork and side chat.
- S3: notifications, usage limits, the context tick, **the keymap and palette (the owner's "keybind pass")**, the
  settings cascade, history paging, the CI checks, the replay profile.
- Gate: as phase 3, for 0.3.0.

Until a 0.3.0 feature exists, its control on a 0.2.0 screen is disabled with a reason (open question 1 below).

## 8. How the lead works

- **Builders:** one at a time on kit-touching work; a fresh builder per step, briefed with REPASS.md, the exact
  boards, what v6 did there, and the report format. A builder that knows the area is continued only while it has room.
- **Every report is checked before it is believed:** the sheets (both themes), the control table, the diff's shape,
  the test counts. Anything unproven is said to the owner as unproven.
- **To the owner:** side-by-sides (board left, app right), what is not done, and questions with the current choice.
  Work does not wait on a question unless the answer changes what is being built.
- **Commits:** the owner's identity only, no attribution lines, never to develop or main, no PRs, no tags or
  releases without the owner's OK. orb2 pushes need the owner's OK each time.
- **Machines:** commit and push often; no full lab locally; full CI by dispatch at gates; the disk is tight.
- **The stop hook's "uncommitted changes" notice:** when the changes are a running builder's work in progress in
  its worktree, the lead does not commit them from outside (it would break the builder's build or collide with its
  commits); the lead says so and checks that its own files are committed. The lead commits them only if the
  builder has stopped.
- **Before briefing any step:** look up the screen in COVERAGE.md and in section 3's replacement list, and check
  the order of approval, so the brief names the latest reference. Two stale references were briefed on 25 Nov
  (board 12's sidebar, board 10's session thread); both were caught mid-step.
- **This notebook is written at every event,** in the same turn: an owner message with a decision, a builder's
  report, a finding, a question asked or answered, a change of plan, a CI result.

## 9. Owner decisions since the rejection (25 Nov 2026)

- The app must look exactly like the approved boards; the boards are the base for everything.
- Components are real: functional, built on the UI kit (kit fixed only where it was not correctly implemented),
  with a readable, standardized, organized structure. Not screen mirroring.
- Rail "+N": the triangle cluster stays; "+N" is a small filled chip on the right, clear of the bots, about half a
  bot tall, smaller on the compact rail.
- The Sessions / Bots switch is in the open sidebar (both tabs). On the collapsed rail a button is possible:
  options to be rendered for the owner's pick.
- Mentions: "@" opens a menu like the skills menu with the mentionable bots of the session or group; the choice
  becomes the same capsule (icon and name) in the composer as in the chat.
- Attachments: chips ("probably"); a crop goes to the owner to confirm.
- A stale board was caught: board 12's final render draws the Bots sidebar without the switch; K02 (later) is the
  reference for the open sidebar. The builder was corrected mid-step.
- **The lead may make design decisions** where no board decides ("you're on fable so make design decisions on your
  own, keeping the theme and design philosophy we are aiming for"). So: for derived screens and states the lead
  decides, records the decision here and in REPASS.md, and shows the result to the owner in the next batch; work
  does not wait. Options go to the owner only for something large or a real change of direction.
- Collapsed rail: the tab switch upright (option B): Sessions over Bots, two ghost 28s in a vertical track.
- "@all" capsule: gold (the attention amber), not the plain text colour.
- Huddle fold, "to nina" line, presence tool words: left out ("if those features make no sense in the newer design").
- Stop stays, and voice stays too. The lead's design: Stop is a 28 tinted circle with a filled rounded square, at
  the left of the composer's right cluster ([stop] [mic] [primary]); positions never shift; no red.
- (Lead, after step 4) The composer's primary circle is always present. With no voice feature it shows the send
  arrow, quiet when the composer is empty and inverted ink when there is text; the voice glyph returns when voice
  exists. A session turn gets the same hover actions as a bot's (copy, more). Talk-while-held dictation and a working
  undo come back in the composer step. Receipts say "Denied". Undo under a turn rewinds to before that turn;
  "Checkpoint N" counts kept ships.
- Member name colours: the kit's contrast-safe ones. File chips: the bare file name (lead's decision, unanswered).
- Keybinds get their own pass. Ctrl+Enter steers with the queued message in a running session (S06).

**The lead's dock decisions (26 Nov, after step 5; to show the owner in the batch):**
- K02: a hovered bot at 52 or 46 drops the 1.25 face scale, as the board's still draws.
- The Well inside an ask follows the boards' corner (10), per rule 6 (the board wins over a lab rule).
- The ask's words sit 6 above the Well in the dock as K03/K04 draw; other cards keep their own boards' 8.
- A card with no messages keeps the composer at the foot of the card, over the row; the space above stays empty.
- Row order stays needs-you, working, the rest; K05's still contradicts its own rule and is not followed.
- "Always for staging": the label names the scope when the rules engine supplies one ("Always for <scope>"),
  otherwise "Always allow"; both hidden until the rules exist (phase 3).
- ctrl J for the compact row goes to the keys pass.
- Removed with the v6 dock (spec 21.4 and "bots ask only through approvals"): a form answered from the dock,
  `[` `]` pages, up/down for size, the minimised pill, the session part.

**Owner, 26 Nov (after the model switch):** "yes, run the host-only parts in parallel, that's fine. we can add the
macOS notch integration futurely. leave that for a possible 0.4.0 update. right now i want the basics. just don't
run screen-building for those. want to maintain the same level of consistency fable was giving me, where the boards
were a base but the model itself did some choices (it has to, not every screen is done, neither is every submenu)."
So: host-only work runs beside the kit builder, never screens; **the notch moves to 0.4.0** (phase 3 no longer
holds it); screen steps keep the board as the base and make the derived choices themselves, on Opus at high effort,
recorded and shown to the owner in batches.

**Owner, 26 Nov:** "can't we run opus on medium, with you on high making the decisions that are out of its
scope?" Agreed. **The rule from now:** builders on Opus at medium (Sonnet at medium for close-outs and CI). The lead
decides the derived screens before the brief (COVERAGE's derived rows for the step: layout, which kit parts, copy),
so the brief says what to build; the builder makes only small choices and lists each one with its pick; the lead
checks the sheets and corrects in the next brief. The host builder already running stays at high (security work,
mid-run); the next host builder runs at medium.

**The lead's transcription follow-up decisions (26 Nov):** the kit takes one trailing final after the mic is off;
the Unlicense is accepted for whisper-rs and whisper-rs-sys (public-domain dedication; told to the owner); the
AppImage relies on the system's libasound (it is on the AppImage exclude list).

**The lead's fates for the v6 details panel (26 Nov, COVERAGE conflict 14; to show the owner):**
- The collapsed context strip goes (the context is on the composer's line).
- S40's pane: head (title, folder, branch); Session (Model, Effort, How careful, Workspace) with the menus that
  exist; Use (Context, Cost, Pull request hidden until 0.3.0).
- Context: its row opens the breakdown by parts with "Compact conversation" (kit Disclosure in the pane; derived);
  `/compact` stays a command.
- Cost: its row carries "Change cap" (derived).
- Tasks (the agent's todo list): the Steps card in the thread, as board 17 draws a working bot's steps.
- Changes: "Open diff" opens the right panel on the diff as S24 draws its Diff tab, alone (no tab strip until a
  second tab exists; review features are 0.3.0).
- Output: a command's output lives in its tool row in the open work line (kit Well); the panel's Output goes.
- Governed and the ladder: the model menu already says them. The project's "no plugins and hooks" switch, the
  per-session connector switches and Environment detail (sandbox, runtime, harness, gate) move to Settings
  (step 7: project policy, Connectors, Diagnostics); the pane keeps one "Environment" section of plain rows.
- Pin, Settle, Fork: whatever works today stays reachable from the session row's and the title's menu.
- A mod's pane stays a tab; the overlay under 900 px stays; palette commands are re-pointed.
- Model menu: S19's two-line rows (nothing cut). "Fix and retry" sends the fix request as the next message.
  The engine line under a bot's chat and a room stays. Partial dictation text stands as plain text.

**Owner, 26 Nov (after the transcription finding):** "the microphone button is simply a transcription button. it
reads your voice and transcribes it into text. that is simple and should already exist. the 'talk' button, meaning,
talking to the bots themselves, don't come from the microphone button." So: the mic is plain speech-to-text and must
work in the live app, with no setup screen and no link to voice; talk is the voice circle only. The lead's "mic shows
a setup Notice" below is **withdrawn**; the proposal "transcription as a 0.2.0 feature" is answered: build it now.

**Owner, 26 Nov (later):** "you can just use a real transcribing open source system that already exists, like
voxtype or something. no need to actually build one." Checked: voxtype is MIT, Rust, whisper.cpp plus cpal
underneath, a Linux-first daemon/CLI (partial macOS, no Windows, no embeddable crate), so it cannot be shipped
as-is; the builder was told to reuse existing crates and adapt voxtype's code (notice kept) and write only the glue.
The owner also asked how many steps remain; answered with the count in section 7 (about 9 to 11 builder steps to
the phase 2 gate and a test build, 7 to 8 for 0.2.0's features, 12 to 15 for 0.3.0; about 2.5 hours a step).

**The lead's transcription decisions (26 Nov):** local and private (no key, audio never leaves the machine, never
on disk); native capture in the host (cpal), not the web view; whisper.cpp (whisper-rs), multilingual base
quantized (about 57 MB) fetched on first use with a pinned hash and progress; recording only from the person's own
press (no local API, mod, bot or deep link); seam `start(onEvent): stop` with preparing / listening / partial /
final / error; UI adapter in one file `host/dictation.ts`. Kit side (states drawn with existing parts) by 6b.

**The lead's decisions after 6a (26 Nov):**
- (WITHDRAWN by the owner the same day, see above.) The mic with no speech model behaves as the voice circle does: shown, a press starts nothing and opens a Notice
  ("Dictation needs a speech model", "Set up voice") leading to Settings > Models. Capability-driven.
- (ANSWERED: build it now, see above.) Proposed to the owner: build transcription as a 0.2.0 feature in the same voice section, a local
  model on the person's hardware first (no key, private) and a provider key as the other option.
- K04's bubble: the kit's derived fill stays (one rule for every bot colour); the board's value was typed by hand.
- A pasted file with no path: a Notice asks to save it and add it with "+" (copy to be read in the copy pass).
- S33's cost on the live line reads tokens until a price table exists in the UI.
- S37's buttons open Settings > Models filtered to that lab (the sign-in lives there).
- Session composer placeholder is "Message" (the session boards' default), not v6's "Describe the change".

- **Lead, 6e (27 Nov):** council = S19 Menu form, running Block "Council · N models" with member ToolRows, "combining" shimmer, done = agent message "council of N" with stacked marks and Disclosure "Answers (N)"; children = ToolRow + Disclosure transcript in a Well + Stop while running; escalation = SystemLine (capped: amber StatusWord); failed turn = S38 Block; teammate/schedule = AskCard question; rewind = Dialog form with FilesCard rows, disabled with Tooltip, S33 line with Undo; find = floating search bar top right, "3 of 12"; edit-before-approve = ghost Edit opens mono Field, "Hold to approve edited"; Always allow receipt "exception drafted" with Open (rules list is step 7); team plan = O-B06 block as kit part (+ ~ − rows, Hold to apply, Change it with words, Undo receipt); parked step = AskCard "<bot>'s step waited for you", rule and tool only.

- **Owner, 28 Nov:** live talking to bots (the voice circle) goes into **0.3.0** with the rest of the session features. 0.2.0 ships the voice settings (provider, key, local server) and the circle's "arrives in a later update" Notice.

- **Owner, 28 Nov:** approved the kit structure and docs plan (Effect UI's article as the model: terms, one folder per component with a contract, props down / events up, where state lives, Story/Scene/Play tests plus the board check, one teaching article with live examples). Runs right after 7a, before 7b.

## 9b. The coverage map and the lead's resolutions (25 Nov)

`docs/design/v7/COVERAGE.md` (branch `w33/coverage` 6507482d, to be merged into `w33/repass`): 427 rows in 19 areas:
191 on a board, 37 decided, 197 derived, 2 unknown; 17 derived review batches; 34 conflicts. Top derived items: the
command palette, everyday composer states, the bot settings sheet, New bot and New group, the form cards, the
Settings pages no board draws, models and sign-ins, session parts with no board (council, menus, the rewind sheet,
the details sections), the Store beyond its front page, narrow widths and failure screens.

Resolutions the lead made (by the precedence of section 3 and the owner's leave to decide):
- A started session follows S20–S23, not boards 10 and 13 (conflicts 1, 6). The Sessions sidebar is S17's inbox (2).
- No bots in the Sessions tab outside the dock (3). The collapsed rail on Sessions holds the toggle, the upright
  switch, "+" for New session, Store and Settings; nothing else (derived, lead's design).
- The hand-off line is a SystemLine variant, shown when the provider reports a hand-off (4). K02-11's thread is not
  a reference; board 11 is (5).
- "+" in a session opens the add menu (attach as a chip, folder, mention a file, commands); in a bot's chat and a
  room it opens the file picker. A click on the composer's line opens its quick menu (8, pick S05).
- Keys: the owner's pick S06 stands (Ctrl+Enter steers, Enter while running queues); the keybind pass settles the
  rest (9). The default step is Auto-accept edits (10, pick S02).
- One word for refusing everywhere: "Deny" (11). A session's answers are S20's; a bot's are boards 11 and 12's.
- Bots ask only through approvals; a bot's question on dock K03 is stale content (12).
- Rewind takes S23's CheckpointBar look; "Undo" is the rewind with its dry-run sheet (13).
- **A control whose feature does not exist yet is hidden, not disabled** (24): built against the capability map,
  shown in the lab with the capability on. This replaces "disabled with a tooltip" and closes open question 1.
- Settings nav follows the latest board, O-X02: General, Models, Connectors, Approvals, Sessions, Bots, Appearance,
  Keyboard; Diagnostics inside General (15, 16). The open dock is one fixed size, 640 × 432 (20).
- Still to decide when their step comes: the session details pane's sections (14), what General holds (17),
  Settings > Sessions' Worktrees and Git groups (19), the dock's order without pins (21), where a floating notice
  sits (31: currently the top of the work), where mods draw in v7 (32), first run's extra states (27).
- For the owner in the next batch, not blocking: "you" in the Sessions foot (28), the Store's item marks (30: the
  owner's brand tiles of 23 Nov against board 15's grey tiles; the lead keeps the brand tiles), light contrast (33).

## 10. State

| Thing | Where |
|---|---|
| Repass branch | `w33/repass` (worktree `/home/user/hx-wt/w33-repass`), from the shell branch, with session S0 and the dock branch merged |
| Boards | `origin/w33/boards-archive`; sources also in `docs/design/v7/boards/src/` on `w33/repass` |
| Builders' rules and step table | `docs/design/v7/REPASS.md` on `w33/repass` |
| Done | Boards 11, 17, S17: match (0.05–0.19%, live orbs and the dock's half pixel) and wired |
| Done (7d41b42f) | Board 12 thread (0.02–0.04% outside orbs), the K02 sidebar (0.00%), the held strip (0.00%); the room on the kit composer; "@" menu and capsules; attachment chips; a room details pane (derived); v6 presence, huddle, glance, mentions deleted. The lead looked at 12-room dark, K02 sidebar light, the rail options and the chips crop |
| Done (0376447f) | A started session: S20 (0.16–0.17% outside orbs; the differences are "Deny" and the Stop button, both decided) and S23 (0.06%). v6 conversation and session composer deleted. Stop button, upright rail switch, gold @all, "hidden until it exists" (capability-driven) built. Coverage map merged. The lead looked at S20 dark, S23 light and both crops |
| CI on 7d41b42f (run 45702861490) | **desktop-smoke failed, ui smoke failed, lab-orbs 29 errors ("the state never finished drawing")**; other jobs green; lab still running. Regressions are accumulating: the next step starts with health |
| Note | The owner stopped step 5's builder by accident (25 Nov evening) and asked for a restart; a stopped builder cannot be resumed, so a new builder was started on the same brief, told to review the 16 uncommitted files the first one left, with the voice decision added |
| Done (2890ee9a, 26 Nov) | Step 5 by the restarted builder. **Health:** smoke 447/448 (the one is a 2 ms frame budget, green on CI), unit 1944, `dock_webkit.py` 25/25, lab:orbs clean on the touched stories; CI run 45736911632: every non-lab job green (ui, desktop-smoke, lab-orbs, e2e, appimage, installers). **Voice:** the circle is always shown; with no voice model a press opens the Notice "Voice needs a voice model" with "Set up voice" (Settings > Models); `DataProvider.voice` is the capability, no provider sets it. **Dock K01–K08:** K01, K07 0.01%; K08 0.11%; K02 0.20% (face scale); K05 0.40% (order rule against the board's own drawing); K06 0.66% (owner's Stop); K04 1.8% ("Always allow", Well corner); K03 10% (moss's question drawn as an approval, by the owner's "bots ask only through approvals", plus the order). Orbs drawn at their shown size; dock on the device pixel; "Compact dock when idle" setting (off). The lead looked at all eight boards in both themes (crops in scratchpad/repass/crops, sheets dock-K01-K08-{dark,light}.png) and the voice notice: they match as reported |
| Not proven at 2890ee9a | **The full lab:** no completed report since 0376447f (1146 blocking findings in 35 stories then; three causes fixed but unconfirmed). Run 45736911632's lab job was still running when the builder stopped. README images not regenerated; goldens for new states not regenerated; kit/dock stories not extended; `components/composer.ts` and `mentions.ts` (v6) still in the tree, used only by their own stories and tests |
| Done (ca44785a, 26 Nov) | **Step 6a.** Lab report of 2890ee9a read by cause (1109 blocking: 622 handled, 394 inherited by later steps, 93 small listed); v6 `components/composer.ts` and `mentions.ts` deleted with stories, CSS and 157 goldens; kit/dock stories; the lead's dock decisions built (K02 0.20, K03 10.24, K04 1.69: the bubble's fill, board hand value #d42746 against the kit's derived #e2284e). **Composer:** hold-to-talk (400 ms), own undo/redo across chips, drop and paste of files in every composer, one kit HoverBar (bots, rooms, session answers: copy, more), effort and model changed mid-session with the S33 line (0.00%), quick menu and the fold under 900 px, S37 (0.03%), S41 composer (0.00%). Unit 1997; smoke 447/448 (frame budget, machine); CI run 45754565610: all non-lab jobs green, lab running. The lead looked at S33 dark, S37 light, S41 dark and the five derived shots |
| **Found in 6a, verified by the lead** | **Transcription does not exist in the live app.** `host/live-provider.ts` has `dictation: { start: () => () => undefined }`; nothing on main or develop hears audio; only the mock writes a transcript. The owner believed it worked ("at least transcription is supposed to be a thing already"). Told to the owner 26 Nov with a proposal (below). REPASS.md's "works already" is wrong and is corrected in 6b |
| Seen by the lead on 6a's sheets (to fix in 6b) | S41: with no sessions the app's sidebar loses the Sessions / Bots switch and the "+" (the board keeps them) and the title reads "New session" for the board's "Sessions". The model menu is about 160 px wide and cuts its rows' text ("Picks a …", "Not on …"). At 880 px wide the sidebar covers the thread and the title pill collides with the search hint: narrow widths are not done (phase 2 step 5) |
| Not proven at ca44785a | The full lab (in progress); effort/model change against a real engine (fake gateway only); a pasted file, hold-to-talk and undo in WebKitGTK (Chromium only); `dock_webkit.py` flaked once in nine runs (24/25, check not captured) |
| Done (bb32bb41, 26 Nov) | **Step 6b, items 1 to 6 of 8.** S41 (0.63/0.47%; chrome, sidebar, composer 0.00; the switch was never lost in the app, the fixture sheet misled the lead; the difference left is the hidden "Import sessions"); the model menu as a kit Menu `list` variant, 360 wide (derived; descriptions still cut, with a tooltip); the mic's states in the kit (preparing, listening, partial, final, error) and the setup Notice removed per the owner; S36 engine stopped (line 0.00%, "Start it again" calls the host's real `hermes_retry`; derived under a bot's chat and a room); S38 gate failed (card 0.00/0.01%, kit FilesCard `check`; failed and rolled back are one state in the engine); the open work line to S10's geometry with human words. Unit 2026; smoke 447/448 (machine budget); CI run 45768380782: all non-lab jobs green, lab running. The lead looked at S36 dark, S38 light, S41 light and the derived batch |
| Not done in 6b | **S40** (the v6 details panel, `modules/session/right.ts`, untouched; the builder left an inventory with proposed fates) and **the lab findings** (501 blocking on ca44785a: details strip 105 + panel 27, room details pane 98, `stability.render` 50, inline chips 41, kit Pane rows 15, tool-row head and FileCard tile 14, axe contrast on Steps 14, S23 foot at 390 7, small kit 12, bots stories 17, pages/window 9, screens still v6 90) |
| **Intermittent, real** | `dock_webkit.py` failed once on CI (run 45765615125, 23/25): "the asks fold" and "and as they fold": nina and kai's orbs blank (under 12 lit pixels) in the first frame after the panel folds, on WebKitGTK. Passed on the re-run. A paint defect, not a test problem: first item of 6c, by cause |
| Seen by the lead on 6b's shots | The model menu still cuts its descriptions; a failed step reads "terminal failed" (a raw tool name) |
| Dictation seam (final, from 6b) | `DictationSource.start({ botId }, onEvent): cancel`; events preparing {done,total}, listening, partial {text}, final {text}, error {reason: a sentence, retry?}. Sent to the transcription builder, who merges `origin/w33/repass` into its branch |
| Step 6c (stopped 26 Nov by the Fable quota, resets 2 Dec 07:00 UTC) | Committed and pushed before the stop: `3bbba2ab` the dock test now records why an orb is blank (diagnosis only; **the blank-orb defect is not fixed**); `9a98c4ca` **S40 the details pane on the kit Pane (head, Session, Use 0.00% dark and light)**, the v6 details panel deleted, the lead's fates built (context breakdown with Compact, Change cap, Environment and Connectors derived sections, tasks as board 17's steps card, Open diff as S24 alone, command output in the work line, mod pane as a tab, palette re-pointed); `5c03fd4d` lab findings fixed by cause (rail flag and upright switch re-render, S23 foot at 390, FileCard name, pane cards). Not known: item 3 (model menu two-line rows, failed step words). Health suite not run. Worktree was clean |
| Merged by the lead (26 Nov) | `e5f4c171`: `w33/transcription` (6d6076a2) into `w33/repass`, no conflicts, pushed |
| **Model change (owner, 26 Nov)** | The owner switched the session to Opus 5.5 and said: no Fable subagents; pick models and effort levels that fit the goal; do not waste limits. The lead's rule from now: **Sonnet at medium** for close-outs, health runs, mechanical fixes and CI chasing; **Opus at medium** for board-matching and kit steps, with the lead deciding the derived screens in the brief (owner, 26 Nov; was "Opus at high"); one kit builder at a time; parallel host-only work only when the owner agrees (asked 26 Nov, no answer yet) |
| Done (455b64e5, 27 Nov) | **6c closed out** (Sonnet): the model menu was already two-line (kit option Menu, 372 wide), a test added for the new session's; a failed step already keeps its words; the smoke's controls check polls for the fill; a `keys` smoke regression fixed (118/118); dictation wording corrected. Unit 2066; lab:board 22 boards, S40 0.31% (head, Session, Use 0.00). CI 45786440506: all green but `ui` at the WebKitGTK dock step (blank orb; diagnostic: first snapshot after the fold shows the pre-act band where nina and kai moved into what was empty slab; back next frame) and lab running |
| Done (c11b4cd9 6d, 27 Nov; Opus medium) | Dock blank orbs: WebKitWebDriver's screenshot is one frame behind; `Page.shot()` waits two frames, guard `screen_follows()`; 26/26 x5. **Forms on the kit**: `modules/cards/form.ts` draws every kind as `kit.askCard({variant:'form'})`; v6 form markup and CSS deleted; kit additions (AskCard form variant, Field secret/hint/control/inline, OptionRow check, Swatches, `kit.html.steps`, DiffView group). Kinds: credential, permission, approval+note, setup, plan, theme, sign-in, connector, choice, feedback, multi+upload, endpoint, questions (S23 chips or K02-11 letters), askers. States: invalid, submitting, done/later/expired/cancelled receipts, compact, mini. Esc cancels. Lost: x key, Paste button, inline code in titles. 21 builder choices in its report and REPASS. Unit 2082, forms smoke 41/41, boards unchanged (no board draws a form). CI 45805819553: all green but lab (still running). Lab blocking 166 at 455b64e5, none in forms (largest: mod-surfaces concentric 32, shell/menus concentric 28, bots/group contain 20, store/dialog spacing 18, disclosure axe 13) |
| Host foundations part 1 (505dc3ca on `w34/host-foundations`, 27 Nov; Opus high) | Branch from w33/repass e5f4c171 with `w31/specs` merged (`1eff3002`). ADRs renumbered (w31 drafts are 0060 to 0065); **host protections** H1 (more denied reads), H2 (no bot writes governance files), H3 (refused words), H4 (`crates/boopis-peer`: owner-voice local API routes refused from engine processes, `403 owner_surface_unproven`; macOS and Windows refuse every owner-voice route), H5 (CLI `team apply` refused under the engine marker), H7 (asks refused when a profile's approvals are off); 40 plugin tests, each failing without its protection. **Rules engine**: plugin gate (pre-filter, reviewer via `ctx.llm`, card, parking in cron), `crates/boopis-rules` sole writer of `rules.json`, Tauri `rules_*` commands, UI seam (`ApprovalData.rule`, `scope`, capability `approval-rules` only when the plugin says `rules-v1`). Not verified on a live engine. **Gap:** an exact netcat listen line is not caught by the pre-filter (the engine's admission scan rejects the text; a regex form was refused by the permission system and not pursued); engine report written. CI 45791435911 green but `ui` (alt+M smoke, fixed on repass at 455b64e5). Lead's answers: per-bot Allow does not override a global rule; global rules bind bots only; local API answers stay on, refused from bot processes. The lead merged origin/w33/repass into the branch (`9e8ca6fa`) |
| Host foundations part 2 (c26aabfe on `w34/host-foundations`, 27 Nov; Opus medium) | **Host-ops channel** `crates/boopis-hostops` (shared listener, secret channel moved onto it; pinned verbs, forbidden names not found; one answer for refused peer/token/version; idempotency keys written pending before acting, run table `house/ops.json`, audit without text; owner grants 60 s one use; jobs). Host `house/` with `host-ops.sock`, `room.say` through the hold, `bot.say` always a new session. Plugin `hostops/channel.py`, `describe` says `host-ops-v1`. **Team ops** `team/held.rs`: propose, apply by `plan_hash` only (re-plans against the team as it is), undo by snapshot, reject keeps the owner's words; CLI `team plan/apply --hash/undo` (bots exit 2); local API plans/jobs read only. **H6** (`session`/`always` only on rule cards; `always` reaches the engine as `once` and keeps a draft; bots get `approvals.approvers: []`). **Parked steps** (`rule.refused`, `rules.grant` as a plugin RPC needing a redeemed owner grant, one-time grant 10 min for exact tool and args hash; `parked_list`/`parked_answer`). Reviewer cost `purpose: reviewer` from `post_auxiliary_call`. Outside rules changes event. Bot-chat cards send turn/always. `bots.write` approvals/cap and `budget.set` need an owner grant. **netcat:** any `nc`/`ncat`/`netcat` call now asks (program name only; admission scan still passes). Screen seam: `team_plans_list/get/apply/reject/undo`, `owner_grant`, `house_jobs`, `parked_list/answer`, events `plans-changed-event`, `rules-changed-outside-event`. Not built: job stop / stop-all routes, plans/jobs on the stream, `plan` notification kind, ledger lines for parked re-runs, parked `context`. Not verified on a live engine. CI 45804662793: every job green, lab still running (ignored). Deviations: text verbs get their cap plus envelope; plan/run/apply run the binary's own CLI as a child (`room.run`/`bot.run` answer `session_id: null`); `rules.grant` is a plugin RPC. Merge into w33/repass waits until the repass worktree has no running builder |
| Found by 6d (a8baee27) | The dock's "blank orbs" were **WebKitWebDriver returning a stale frame**, not an app defect: the test now waits two animation frames before each snapshot and checks that snapshots follow the page |
| Note (27 Nov) | A notebook edit on 27 Nov (d3a106df) dropped the parallel-builder row by slicing; restored here. Edit rows by exact match, never by range |
| Merged ee29527d (27 Nov, lead) | w34/host-foundations into w33/repass, no conflicts; typecheck clean, unit 2090/2090; CI dispatched |
| Done (7fa7e8da 6e, 27 Nov; Opus medium) | Council (S19 Menu form, running Block, combining, "council of N" with MarkStack and Answers disclosure, none reported + Ask again), children (ToolRow, transcript Well, Stop), escalation SystemLine, failed turn S38 card with Retry, teammate/routine AskCard, rewind Dialog with FilesCard rows and disabled Tooltip, FindBar (CSS highlight API, tokens `--find-hit(-now)`), v6 kinds ship/teammate/escalation/error/schedule deleted, edit-before-approve built behind `approval-edit` (engine's `approval.respond` cannot take an edit), bot card's turn/always fixed (did nothing before), "exception drafted" receipt with Open behind `rules-settings`, TeamPlan kit part + `TeamPlansSource` (`host/live/held.ts`), `ParkedSource` (re-read on focus and each minute: no parked event). Hand-off row not wired: room has no hand-off event. Escalation/error/teammate/routine have no provider today. Unit 2141, smoke 447/448 (corners budget), boards unchanged. CI 45821440744 all green but lab (running). Lead saw sheets: council running Block sets model names in mono (fix in 6f) |
| Done (c9f93098 6f; code c3f63cf2) | Last v6 kinds (approval, blank, connector) deleted with queue/popover/options/fit; `modules/cards` keeps the form-only `<hx-card>` host. Lost: approval queue peeking, blank popover 1–9 keys, teammate tint, v6 mini cards. Council and children in the regular face (ToolRow `text`); reduced-motion running name fixed. **Hand-off wired** from the engine's `room.assignment` (`GroupNote.handoff`, kit SystemLine; engine words "gave this to"). **Lab: the full lab on 6e had 904 blocking (6d/6e never through full lab), now 3** (bots/settings-sheet run-limit menu at 390 → 7a; settings/first-run focus ring → step 8; pages/window long names at 390 → 7a). Board-justified rule relaxations recorded with board names; probe corrections. Unit 2124, smoke 451/452. CI 45864217295 all green but lab 3 |
| Done 7a (`d7153ce2`, last code `9747eaef`) | **Settings on the kit.** Large Dialog, S39 nav order + Diagnostics; every page (General per board 14 incl. Rail size / Show search / Search shows as; Sessions with This device / This project, S04 policy moved here; Bots per-bot caps and tiers with Open; Models + Voice and speech; Approvals in O-B07's look with drafts, rows, edit, outside-change Notice, S33 undo, restore defaults, reviewer; Connectors (full page 7b); Appearance; Keyboard read-only; Diagnostics). `rules-settings` on with `rules-v1`. Voice: ElevenLabs / Fish Audio key via `secret_set` only, or a local URL; circle says the later-update line. Host commands: `dictation_model(_fetch/_delete)`, `rules_discard_outside`, `voice_settings_get/set`. v6 settings + theme customizer deleted (lost: presets, fonts, density, JSON share). Kept in details pane: Environment, per-session connectors (7b). CI 45906824864: all green but `lab`, 1 blocking (settings/first-run focus ring, step 8). Boards 14 nav 1.94% (S39 order), S39 0–1.07%. Unit 2153/2153. Not verified on a live host. **Lead review:** sheets match 14/S39; the Local API story shows the real data-dir path with the bundle id (`dev.aphesist.boopis`): fixture must use a neutral path, and that sheet is not sent. Owner question added: default cap/tiers for Bots page (none exist) |
| Done 7b (`2ced7fe6`, `b8c76d35`; Opus medium) | Store (board 15: all regions 0.43/0.42%, head 0.93, vs approved image 0.19), full Connectors page, kit CommandPalette, wide Dialog (Store, shortcut sheet), v6 menu deleted (account/path/mention menus on kit Menu), pane Environment + per-session connector rows (S40 head/Session/Use 0.00). Neutral store fixtures (`src/lab/neutral-store.ts`). Copy leftovers fixed ("Engine not connected."; Model field label screen-reader only). Unit 2651; smoke 450/451 (corners budget). CI 45997832001: all green but `ui` (dock_webkit.py WebKit driver HTTP 500, known flake, step does not touch the dock) and `lab` 3 blocking: the known first-run ring + 2 `roles` on v7/settings "speech model downloading" (Card raised on dialog; passes locally, unproven). Lost: store tabs, per-source rows on Browse, brand/publisher marks on rows (board 15 draws letters, **owner question, coverage conflict 30**), collection row ways-to-run, "Only <bot> has these". Not deleted: v6 ui.search, html.itemRow, ui.itemMark (no app users). **Lead review of sheets:** match, no leaks; seen: installed "github" tile reads GT while collection reads GH; an "added" collection row still shows Add. Sheets sent to owner. |
| Done step 8 (`07efc670`…`37666fca`; Opus medium) | Onboarding on the kit: SetupPage (O-P01–P04c, 0.12–1.61%), Sessions part (O-S01 1.3%, S03/S04 0.25%), hand-off O-H01 (3 s, Later), boopis bot chat O-B01–B09 (3.4–15.8%: sidebar highlight, "you" foot, O-B07 full rule words), Getting started in Settings › General. v6 first-run deleted (lost: checklist, provider wall in setup, ladder summary, optional Connectors/Store steps, receipt, welcome logo animation). Gates: `drafts` capability (Try it), `DataProvider.onboarding` (no provider has it: the bot part is hidden live). COVERAGE conflicts 35–37 (O-B02 "anything risky" vs rules; O-B04/05 settings that do not exist; model names). 7b leftovers fixed (roles timing, tile letters, added rows, v6 search/itemRow deleted). Logos back (item-mark kept). **CI 46043455852 on 37666fca: every job green including lab** (first since the repass began). Unit 2642. Builder ran `rm *.png` in scratchpad root (copies only). **Lead review:** onboarding sheets fine; **logos incomplete**: letters still on Context7, Playwright, Linear, Firecrawl, Exa, Frontend design, Sequential Thinking, Memory, pane postgres/linear; installed "github" row on Connectors still letters; Supabase black (not green) in light. Mock user "enzo" still leaks into other lab stories. |
| Done logos + step 9 (`0e4c8553`…`b88e76e9`) | One `itemTile` (glyph → brand → letters); installed connectors matched by normalised name; 35 simple-icons marks (CC0, vendor/service-marks/README.md); MCP mark for reference servers; Anthropic mark for Frontend design; brand colour lightness-adjusted to 3:1 (Supabase green in light). **Still letters: Context7, Playwright, Firecrawl, Exa, Slack** (not in simple-icons), Git (CC BY). enzo → you (10). Goldens re-taken for 117 converted stories; CI screenshot diffs 3219 → 840, report-only v7 809 → 715. Deleted v6 itemMark, publisher, presence, group, send, stamp, capacity, pages, steps. `docs/design/v7/V6-LEFT.md` written (six v6 screen groups; order: bot sheet + new-bot/new-group; toast → Notice; selects/listbox → Menu; mods; host bits + v6 gallery). CI 46066334787 all green (lab-orbs once flaky, re-run green). Board 15 0.64% (marks vs board letters, conflict 30). |
| Done: phase 2a (582b364a, pushed) | Logos: Context7, Playwright, Firecrawl, Exa, Slack from official files, Git CC BY; Microsoft and Tavily stay letters (no source). Bot sheet, new-bot/new-group (kit Dialog, no scrim), group board (Card grid), Notice (queue, +N, bottom centre), Menu everywhere; v6 toast/select/listbox/segmented/switch/chip/field/section/ladder deleted. lab:static 425→96; unit 2596/2596; board 15 0.77% (logos replace letters per conflict 30). CI 46089895585: all green but `lab` still running at handback (lead watching). Lead review: sheets clean; notes for 2b: Approvals head meta repeats its hint ('follows your rules' / 'Follows your approval rules'); light-mode white orbs (atlas) near invisible = conflict 33; notice covers the held strip's text. Lost: sheet concave corner, new-bot big name line, board column folding. |
| Running: phase 2b (Opus medium, from 99d77010) | 2a CI 46089895585 fully green: 0 blocking, v7 report-only 715→147, screenshot diffs 840→634. 2b scope: mods per conflict 32 (lead's decisions now spec), host bits, tooltip/empty/badge/code/kbd/refs, variants.ts + v6 gallery, html.ts/index.ts, components.css, kit.css last; fixes: Approvals head repeat, **lead decision:** Notice sits above the topmost composer-stack element (held strip / mod band), never overlapping; the 7 local golden diffs. Goal: no v6 namespace left. |
- 05:55 lead review of 2b shots: host, notice-stack, sheet-approvals, empty/tooltip approved; sent to owner. Sent back to builder: the dock notice covers the mod-asks card's Reject button (2b-mods row 3), and a faded clipped line peeks above the band/strip. Commits so far: 0468e69a, 3fa71e49, 30d1fc48, 2b4d3e43.
- 06:10 owner on 2b-host: startup notice ugly; Settings > Models too much text, hard to read. After clarifying (it is Settings, not onboarding O-P03): keep the layout, add the real coloured provider logos, cut the text. Told 2b builder: no CI; finish, push, report. Next step 2c (after 2b reports, same worktree): providers logos per group + copy cut (group footnotes into an info tooltip, row hints only if needed), sign-in card trimmed to one line + safety line, startup notice as S36's compact line + one short line + muted code. Then ONE CI run for 2b+2c.
- 06:20 owner: add Copilot and Grok sign-ins. They exist (xai.signin, github-copilot.signin, ADR-0039) but sat low or under More providers. 2c adds: every lab with a plan sign-in (Claude, ChatGPT, SuperGrok, Copilot) first and never folded; key-only labs after; tail under More providers.
- 06:35 lead shot onboarding 'Add another' (scratchpad/repass/onboarding-add-another*.png), sent to owner. Bugs for 2c: 'Sign in with Your own Grok program' / 'Your Your own Grok program plan' (name bug); Moonshot and MiniMax each listed twice with no difference shown (regions?); Copilot last with a terminal icon; Z.ai/Moonshot/MiniMax terminal icons instead of logos; plan sign-ins scattered. Fix: plan sign-ins first (Claude, ChatGPT, SuperGrok, Copilot), real logos, dedupe or name the variant, hints cut; nothing-found offer shows all four plans.
- 06:45 owner: the Add another list is broken and its scroll box is not pretty; wants it as clean, tasteful and animated as GrokBot's onboarding. Owner wants a 0.2.0 test build to use and spot things naturally. PLAN CHANGE: when 2b reports -> CI on 2b alone -> test build from that run (release.yml from_run, no tag, no publish) -> send installers. 2c runs meanwhile (same worktree, after 2b's last commit). Lead decision for Add another: no inner scroll; 'Use a plan you have' = four logo tiles (Claude, ChatGPT, SuperGrok, Copilot), 'Or add a key' = compact logo grid of key labs; staggered entrance in the onboarding boards' motion; reduced motion respected; owner sees shots before CI.
- 07:00 2b fixes pushed (thread makes room for a showing Notice; the faded line was the thread under the composer's fade, shots cropped). Lead checked the re-shot 2b-mods.png: Reject clear. CI 46126737847 on eb6ca773 dispatched by the builder; it reports the gate line. Next: test build from that run, then 2c builder (same worktree, after 2b exits).
- 07:05 owner: no build before 2c; one general test build after everything in flight is done. Order: 2b CI (running) -> 2c builder -> 2c CI -> phase 2 gate (engine pass) -> one test build.
- 2b CI 46126737847 (eb6ca773): main gate 0 blocking / 18 v7 report-only / 526 shot diffs (baseline 0/147/634); one step red: inline-baseline on components/inline-chips (6), kit capsules keep the boards' 18 line, up to 2.6 device px off cap band. Builder allowed those states; re-run 46134541621 at b481ab67. LEAD DECISION: board's box stands, check gives way, allowance scoped to those states only; follow-up (not now): the check should measure a capsule's text baseline, not its box. Builder records it in REPASS in its close-out.
- 2b DONE (6b18cf23). CI 46134541621 at b481ab67: lab green, main gate 0 / 18 / 527, inline-baseline 0 blocking both dprs. e2e (non-blocking, continue-on-error) red twice: cascade timeouts, leftover profiles/atlas (4062), empty results; same runtime digest as the green eb6ca773 run, UI-only diff -> flake/load, not 2b. Watch it in 2c CI; if red again, a Sonnet investigator before the phase 2 gate.
- 2c builder launched (Opus medium, a82efcbe): Models logos + less text + plan sign-ins first (Claude, ChatGPT, SuperGrok, Copilot), sign-in card one line, endpoint copy, startup notice as S36 compact line, Add another as plan tiles + key logo grid with staggered entrance, Grok name bug, Moonshot/MiniMax dedupe, offerRows all four. Shots to lead before CI; CI only on lead OK.
- 2c built (ac32ad7c, beb59ce4): local typecheck clean, unit 2580/2580, lab:static 14, lab:check 0 blocking, S36 0.11/0.14, O-P03b 4.64/0.55 (two extra plans, noted). Lead review: startup, Add another, tiles, motion OK. Fixes sent: (1) sign-in safety line must name the module's fixed host, never the URL's (Copilot story showed example.com); host mismatch = error state, not open; (2) SuperGrok row in O-P03b had a generic glyph -> xAI mark; (3) Models lab-head marks 18 px, name at row-title size. Then smoke, re-shoot, push, CI. Logo provenance: only Claude/ChatGPT/GitHub/xAI are the labs' own files; the rest are LobeHub vectors (same set as existing model marks) - tell owner.
- 2c fixes done and re-shot (lead checked: heads 18 px marks + 14 medium names, safety line fixed hosts, mismatch = alert + Try again, never opened). All 2c shots + logo provenance sent to owner. Builder: smoke, push, CI dispatch next.
- 2c DONE (d72cd606, bf1fcc9e). CI 46151455773: all green but e2e; lab 0 / 18 / 586 (+59 shot diffs on re-taken 2c screens, unverified per state, report-only). e2e red 3rd time (b481ab67 x2, d72cd606): no longer a flake. Sonnet investigator launched (a7822a5d): compare green 46126737847 vs red 46134541621 (runner image, deps, clock/TTL), root-cause fix or Hermes write-up; plus setup.ts first-run sign-in path through the card's host check (builder flagged gap). Phase 2 gate waits on it. Open: v7/settings 'general scrolled to Dock' light golden flaky locally.
- Container restart killed investigator a7822a5d before any commit (branch clean at bf1fcc9e, no CI dispatched). Relaunched same brief as aad0b7e6 (Sonnet medium), told to commit+push as it goes.
- e2e FIXED (b93e572e). Cause: engine reads live plugin catalog at each fresh home's start and installs plugins marked default; upstream marked `weixin` default (catalog mtime 15:38 UTC) -> install + config rewrite + venv rebuild raced the suite (AdmissionRefused, turns blocked pre-LLM, atlas ghost dir). Re-run of green eb6ca773 also failed = not our diff. Fix: suite hermetic via engine's documented switches (security.allow_lazy_installs false + HERMES_DISABLE_LAZY_INSTALLS=1 in stack.py and setup_live.rs), plus e2e-engine-logs upload step. Lead check 21:25 UTC: catalog now has weixin default False (upstream flipped back). setup.ts first-run sign-in now via openOnSite (0ffb5bcc). CI 46183403271 all 18 green, lab 0/18/583. Investigator rm'd *.log in shared scratchpad (noted).
- PRODUCT RISK -> owner decision: shipped host also follows live catalog defaults at first start (silent plugin install from upstream). Lead recommends: shipped engine runs with lazy installs off; plugins only via boopis's store. Asked owner.
- OWNER DECISION: turn it off. Shipped engine never installs plugins on its own; plugins only via boopis's store. Sonnet agent a90129f7: HERMES_DISABLE_LAZY_INSTALLS=1 on every engine process + allow_lazy_installs false in the private home (not the user's-own-engine config), ADR note, smoke assertion (no foreign plugin after fresh first start), then CI = phase 2 gate run (desktop-smoke + e2e on real Hermes). Then lead dispatches release.yml from_run for the one test build.
- PHASE 2 GATE GREEN: CI 46194453698 at 0382faa2, all 18 jobs (e2e, desktop-smoke 4/4 setup_live, rust, lab 0/18/583). Lazy installs off: env in Cli::run_with (hermes/cli.rs) + engine sign-in; key in setup BUNDLE_SWITCHES and bots::prepare (private only); existing-engine mode: env only, config untouched. ADR-0023 amended. Open: engine-plugin store route (plugins.manage install) unverified with switch on; ADR-0023's on-first-use Chromium/Node/desktop driver may now be off -> watch in test build, tell owner. Disk was full (113 MB): deleted my scratch runtime copy (scratchpad/w33-session-s0/runtime, 563M); launch-video 1.9G untouched.
- TEST BUILD: release.yml build-only (no tag, no publish) run 46202002209 at 0382faa2. Then verify SHA256SUMS, send installers.
- TEST BUILD SENT (0.1.10, unpublished, run 46202002209 at 0382faa2; all build + smoke jobs green incl. macos-smoke, arch-smoke). Every artifact zip matched its API digest; AppImage matched its SHA256SUMS. Inner sha256: exe 531c6017…, dmg a7c519fc…, pkg 53b9b2ca…, AppImage f948ac55…. Sent all four. Waiting on owner testing. Next after feedback: rest of 0.2.0 (feedforward, inline blanks, installers), then release with owner OK.
- OWNER TEST 1 (onboarding), builder a4dc3e19 (Opus medium, no CI until batch): (1) welcome screen has no entrance -> lead decision: ground, mark fades/scales from 0.92 and opens eyes, title rise, lede, button, skip+glyphs last, <=1 s, once per launch, reduced motion = fade, in the kit; (2) hero eyes ~10 CSS px right of title/button centre (pointer was right) -> find cause; if gaze: hero eyes rest centred, never track pointer; lab check <=1 px; (3) OWNER DECISION: drop the 'Settings boopis needs' consent screen; setup applies the three settings silently; 'Not now' path gone; old declined state gets applied; ADR amended; rule 'only these settings' kept.
- (4) owner: brief blank sandy (v6-looking) frame between the model step and the app -> sent to a4dc3e19: find source (tauri backgroundColor, index.html, v6 fallback), ground = theme v7 bg from first paint at every hand-off, native window bg per scheme, no blank frame; frame check.
- (5) owner: Settings dialog ~70 CSS px above centre -> builder: kit Dialog centred (unless board says otherwise), equal margins, lab check. (6) owner: no in-chat onboarding, no boopis bot. Cause: O-H01/O-B01..B10 UI built at step 8 but hidden (DataProvider.onboarding absent; host keeps no answers, no boopis main bot created). NOT in phase 3's list -> ADD to phase 3 (0.2.0 C host side: create the boopis main bot at first run, OnboardingSource: names, places, answer ledger, setup watch, propose via teamPlans, connector). Depends on team ops (O-B06) and rules engine (O-B07). Interim: builder makes the welcome lede conditional on data.onboarding (no claim).
- (7) owner: Appearance steps to the right edge and drops the scrim = broken. Both settings placements were deliberate (64 px from top per boards 14/S39; Appearance side-step 'today's behaviour, kept'). OWNER OVERRIDES: settings centred; no side-step, scrim kept, live apply stays. Sent to builder + asked for a list of carried-over old behaviours in the modules it touches.
- OWNER: 'too much left from the old build; the redesign on each screen should have accounted for it.' Lead's read: repass verified screens as lab stories vs boards, in isolation with mock data; it kept old behaviour where no board decided ('today's behaviour, kept') and never walked the real app end to end (hand-offs, real-host states, real window). PLAN: after builder batch, a real-app walkthrough: CI job drives the built app on real Hermes + fake model through every flow and state, dark+light, 1440 + narrow, screenshots + automatic flags (off-centre dialogs, colours outside v7 tokens, blank frames, v6 class names, kept-old-behaviour comments); an Opus reviewer lists every leftover against boards and v7 rules; owner sees the list before fixers. Same worktree, sequential (push only to w33/repass).
- OWNER (angry): 'Climb to Fable' hint is 4 sentences; 'how many times... nowhere.' RULES §7 was applied only to screens 2c touched; never app-wide, no automatic check. PLAN (before walkthrough): app-wide copy pass (Opus medium) right after builder a4dc3e19 ends: every user-visible string (hints, ledes, notices, empty states, tooltips, errors, dialogs) to §7; plus a BLOCKING lab:static copy check (hint/lede/notice > 1 sentence or > ~12 words, parentheses, numbers-as-argument, etc.) with a reviewed allowlist only for legal/safety text. Owner sees before/after of the worst offenders.
- Copy pass brief additions (owner, 'looks vibecoded'): Window controls hint 'Hyprland tiles windows, so only close shows.' -> no hint at all; 'Automatic' is the value. Category ban: hints that explain how the app decided ('X, so Y'), name the user's environment/WM/distro/brand of tool, cite benchmarks/sources/prices-as-argument, or justify a default. Also the Fable row: one line.
- OWNER: keep the plan (in-chat onboarding UI comes after); start its engine side now, in parallel. Host protections, rules engine, team ops were already merged (ee29527d, not live-verified). Onboarding host side builder a8155449 (Opus medium) on w34/host-foundations (ff to a752cb76; separate worktree w34-host, CI per branch): boopis main bot (setup's last step, profile `boopis`, not archivable, existing installs get it), OnboardingSource commands + `onboarding-v1` capability + live provider (names local, places only real, answer ledger in house/, setup watch, propose via team ops, connector from store collection), e2e on real Hermes. Lead merges into w33/repass later. Disk 491 MB: no local cargo.
- (8) owner: New bot 'What it does' shows an inner scrollbar -> kit Field multi-line auto-grows (cap ~8 lines), every multi-line field. (9) owner: scrollbars ugly -> one kit scrollbar: thin 6->8 px, overlay, quiet v7 token thumb, hidden at rest, fade in on scroll/hover, out ~800 ms after; WebKitGTK/WKWebView/WebView2; lab check. Lead added: new-bot swatches orphan the last one (pink) on a 2nd row. Sent to builder a4dc3e19.
- (10) owner: appearance options inside General (theme/accent/corners duplicated, dock, window). Lead split (overrides board 14): Appearance = theme, accent, corners, interface size, rail size, grow bots on hover, compact dock, keep dock centred, window controls; General = show dock, sidebar collapse, search, under the composer, getting started. Sent to builder.
- (11) owner: new-bot Name field and dice misaligned (dice outside, ~5 px low; field 32 px short of other fields). Lead: dice inside the field as trailing ghost IconButton, alt R in its tooltip, fields share edges; lab geometry check. Sent.
- (12) owner: collapsed rail misaligned: toggle on the rail axis, pill and bottom buttons ~10 CSS px left. Fix: one centre axis for every rail item, both rail sizes; lab check. Sent.
- (13) owner: right-panel 'show details' toggle offered on views with no details (New bot opens an empty panel). Fix: toggle only where the view has details content, one place in the shell; open panel closes on such views. Sent.
- (14) owner: New bot needs scrolling (second stage under the card: folder sentence, raw profile path, Model, Back/Make) with empty sides. Lead design: one view, two columns >=1100 px (look left; name, what it does, model, Create right), templates as a row of four tiles below, no confirm stage, no path; stacks when narrow; fits 1440x900 and ~1000x625; lab no-scroll check. Sent.
- (15) owner (video): orbs redraw on tab switches etc.; 'zero situations, ever'. Requirement: a visible orb is never re-created/restarted/blinks across tab switch, sidebar/rail, details panel, list updates, theme/accent, Settings, dock states, resize; look changes in place. Keyed reconciliation, worker survives; MutationObserver check in smoke+lab (WebKitGTK too). Sent.
- (16) owner design: dictation listening = composer row of x / scrolling bar wave with side fades / check (like ChatGPT's); transcribed words surface over the wave, obfuscated then resolving. Lead spec sent: kit Composer `listening` state, canvas wave from mic level (add host RMS level event if missing, CI-verified), real partials/finals only, Esc/Enter, reduced motion. Live talking stays 0.3.0.
- (17) owner: bot chat title pill shows the generic bot glyph, not the bot's orb. Fix: bot's own mini orb (group: cluster), no-redraw rule applies. Sent.
  Addendum (owner): switching bot to bot, the pill orb morphs/spins into the next bot in place, reusing the New bot look-change transition; retargets on rapid switches; reduced motion = cross-fade.
- (18) owner: no confirmation after Create bot (button stays grey, no redirect). Lead design: busy spinner -> hand off to the bot's chat; preview orb travels to its sidebar/rail row (draft row becomes the bot in place) and the title pill; composer focused; failure = one line + Try again; no fake success. Sent.
- (19) owner: the dock/notch 'feels bad, looks bad, badly drawn': (a) bots not centred inside it (4 orbs sit left of the notch's centre); (b) the notch shape is sometimes drawn wrong, randomly (bots overflow/overlap, shape cut, wrong width); (c) the composer inside the open dock is a copy of the main composer: should be much simpler and on the notch's theme (darker, simpler); (d) animations not smooth (quick bot switches, open/close). NOT sent to a4dc3e19 (no screen-building in parallel + its queue is long): a FRESH dock builder runs right after the current batch, same worktree. Brief must include: orbs centred on the notch axis with equal side padding at every count; notch geometry computed from content (one shape function, both renderers, no random states; WebKitGTK frame check from dock_webkit.py); a kit `dock` composer variant (black/ink ground per the notch, single line, + and send only or as lead decides, no hints under it); motion: one spring/easing model, retargetable, compositor-only (transform/opacity), bot switch = orb morph like finding 17, open/close = notch grows from its rest shape; 120 Hz smooth; no redraw (finding 15). Owner sees shots + a short video before CI.
- (20) owner: message hover actions overlap the bubble. Lead adds: send failure drawn as an opus reply with chained 'X: Y: Z:' error -> failed-turn card/SystemLine, one line + 'Add a folder'; error chains collapsed (full chain in Diagnostics); Enter with no folder keeps text and opens the picker. Sent to a4dc3e19.
- OWNER: 'should never have passed'; wants a super complete UI/UX/QA pass where the agent runs the program and tries every click/hover/interaction, with things actually functioning. Container HAS Xvfb + WebKitWebDriver + WebKitGTK 4.1 -> real app drivable locally. QA lead a6963071 (Opus medium) launched NOW in parallel (testing, not screen-building; read-only repo, scratch dir scratchpad/qa/): AppImage from run 46202002209 + real Hermes + scripted fake model (tool rows, approvals, AskCard, failures, streaming, groups, dock), every screen/control/hover/keyboard/resize/abuse, automatic invariants + its own visual judgment, frame strips for motion; deliverables FINDINGS.md, gallery/, reusable harness/ (to become a CI gate and the walkthrough). Re-run on each new build as the gate before any owner build.
- Owner test 1 findings 1-7 DONE (head 071a49ea): eyes off-centre was the kit logomark box (72 px grid, mark 111 px wide grew from the left: +19.5 px), fixed with minmax(0,1fr), lab check `centre`; O-P01 0.04%. Sandy flash = body kept v6 --bg-2 (#181715 / #f4f0e8 on every frame), now v7 ground only; smoke `ground` part. Entrance built (eyes open as they arrive). Lead checked shots: good; sent to owner. 8-20 not started yet.
- a4dc3e19 ended after 1-7 (071a49ea); Rust for 3/4 not compiled (CI first), bindings.ts hand-edited (staleness test risk). Its carried-over list: General's extras, Models = old tab on the kit, Appearance size/grow, Diagnostics, Keyboard read-only, keys alias, Store/shortcut sheet 70 px from top. FRESH builder a72268b5 (Opus medium) on findings 8-18 + 20 (+ Store/shortcut centred, guided lede wiring, bindings check). Dock (19) still queued after copy pass.
- QA interim (a6963071): real AppImage runs headless here (real Hermes + scripted fake model); ~45 new defects in first sweep. Forwarded to a72268b5 (in scope): create mangles names/duplicate draft/labels/path; orb churn (hidden Settings>Bots re-renders every 15 s; 383 removals on provisioning); pill stays 'New session'; pill covers Search at 960-1000. QUEUED for a functional-fix batch (after a72268b5, before/with copy pass): bot composer never cleared after send + draft shared across bots; failed tool calls invisible (governed ship/exec refusals, bot write_file refusals: no ToolRow, reply claims done); provider 500s = 'Working 170s+' forever, Stop/ctrl+. don't stop; bot chat renders no ToolRow/FileCard for terminal/write (board 11 has them); bot approval title '<terminal> (plugin approval rule)' + asks twice (plugin rule then engine) + reply above the allow rows; app jumps to Bots tab by itself during 'new teammate' provisioning; last thread line hidden under composer when dock shows; model menu duplicates (deepseek v4 pro x2), no current mark, '@' opens model picker while placeholder says '@ files', '/' and '$' open nothing during a turn; Settings>Models names GNOME Keyring/KWallet + chained errors, 'Claude subscription: Connected' in a clean home (possible mock/fixture leak into live - INVESTIGATE FIRST), 'Model: Welcome'; failure text points to 'Settings, General, Diagnostics' (Diagnostics is its own page); sidebar preview shows raw markdown.
- a72268b5: findings 8-13 DONE (ede23b9d..d8b370e4): scrollbar brown = v6 --bg-4 thumb, now one kit bar 6/8 px --text 24% hidden at rest (registered --sb-a fade); field grows to 8 lines; Appearance/General split + Store/shortcut centred; dice in Field `end` slot + checks centre/edges/apart; rail: chosen size only resized the kit Rail (host + toggle kept media width) -> fixed, clusters 3.8 px low fixed, 0 offset at all sizes; details toggle via provideDetails/syncDetails, smoke `details` 9/9. Lead checked shots: good; sent to owner. Copy pass note: 'Interface size: Applies in the desktop app.' hint to drop. Next 14, 18, 15, 17, 20, 16.
- QA PASS 1 DONE (a6963071): 82 new defects (10 broken, 47 wrong, 10 ugly, 15 polish). Full list: scratchpad/qa/FINDINGS.md (lead wrote it from the report; subagent could not write .md), gallery/ ~190 PNGs, harness/ (run_sweep.sh, sweep.py; caught A1 automatically; 28/29 steps). Worst: G1 first run dead end (Use Claude -> engine refuses Claude subscription, Skip does nothing, relaunch returns: app unreachable); G2 Skip dead on no-engine screen; D1/D2 bot composer; B1 refused tools invisible; B2 provider 500 = silent Working 5 min, Stop dead; B4 / $ @ menus; D3-D6 bot tool rows + approvals; D11/D12 names; A3 self-navigation; A2 pill covers Search; F2 Claude 'signed in' (container's own Claude Code?) then refused; B8/D20 internals shown (incl. 'You are Hermes Agent, built by Nous Research' prefilled); E1 dock hover slides orb away. KEYCHAIN GAP: no Secret Service -> bots get no key -> every bot fails (D9); QA worked around via .env. -> owner decision on a fallback store.
- Sent to a72268b5 as priority: G1, G2, G5, D1, D2 (+ A4->17, B3->20, D16->14, D21 if touched).
- OWNER DECISION (keychain): no keychain -> encrypted file fallback in boopis's own folder (0600, key stored beside it; same protection as gh/Docker CLI), one line in Settings naming the store in use. Goes into the FUNCTIONAL batch (host secrets store; keep secret_set as the only path; ADR amendment).
- a72268b5: 14-18, 20, G1/G2/G5, D1/D2, A4, B3, D16 DONE and pushed (final lab checks running). New bot one view (2 cols from 640 px view), fits 1000x625; draft row becomes bot in place; FLIP orbs; name kept, slug <=32 no trailing hyphen. core/morph: redraw sources = hidden Settings pages on 15 s poll, rail on tab/roster/size, details panes, status line, thread re-pick, pill lead; smoke `orbs` (Chromium only - local has no WebKit in Node; real app QA uses WebKitWebDriver). Pill: layered lead morph, live title, tooltip, Search shrinks first; smoke `pill`. 20: red SystemLine + Add a folder; core/reason collapses chains. Dictation: boopis-dictation Event::Level (cargo test passes), host DictationKind::Level NOT compiled, bindings.ts hand-edited. G1/G2/G5: Skip always lands + remembered; refused model reopens model question; resume. Smoke 487/488 -> fixed. Lead checked shots (new bot, wave, failure line): good; sent to owner.
- a72268b5 FINAL (071a49ea..575866f5). Unverified: host Rust (dictation Level, setup consent removal, window bg) not compiled; bindings.ts hand-edited; nothing run in WebKitGTK. Leftovers: live roster shows profile slug (engine has no display-name param -> plugin record field needed); session drafts per-session unconfirmed; D21; listening x/check tabindex -1; app-story lab goldens (v7/settings Appearance/General, boards with rail/pill) not re-taken. CI 46219830185 dispatched at 575866f5 to compile Rust + bindings check before the functional batch builds on it.
- Functional batch A builder a49f4d26 launched (B1, B2, B4, B5, B7, B9, B16, D3-D6, D8, D14, D18, A3, live display name, session drafts; first fixes CI 46219830185 if Rust/bindings fail; then CI + QA harness on the real build).
- OWNER (video of GrokBot): New bot screen 'too much going on; more like grokbot; keep only the description and the model option'. GrokBot: + creates the bot at once with a random look and a placeholder name and opens its chat; the bot then interviews with choice cards. LEAD DESIGN (queued as the next screen step after batch A): New bot = an empty bot chat, no form: the bot's orb centred with a random look (click it to re-roll, morph), the composer IS the description ('What should it do?'), the model selector on the composer's line; sending creates the bot (name rolled, editable later; description = its instructions) and the bot answers in the same chat; no name field, no colour/shape grid, no templates, no Create button; Esc/back discards. Later option (ask owner): the new bot interviews with choice cards like GrokBot (plugin skill + AskCard forms).
- OWNER: YES to the interview. After the first message the new bot asks 2-3 choice-card questions (what it helps with, tone, how often to check in; each with 'Something else'), then writes the answers into its own instructions (through the host's bots path, not by itself editing governance files: H2). Uses the existing form/AskCard kinds; works with the e2e fake model. Part of the New bot step.
- OWNER: also drop the description from the creator; the bot writes its own description from the interview (like GrokBot). FINAL New bot design: + opens the new bot's empty chat at once: random-look orb (click to re-roll), a rolled name, the ordinary composer with the model selector on its line, nothing else. The bot greets and interviews with choice cards; from the answers it writes its description ('what it does' line in the roster) and its instructions via the host's bots path. Bot is created when the chat opens or on first message (builder decides; no orphan drafts if left untouched).
- ONBOARDING HOST SIDE DONE (a8155449) on w34/host-foundations (447f3539..45375de6, on a752cb76): main bot `boopis` (plugin bots.main + skill boopis-team, refuses archive/delete; host bots/main.rs ensure at every start via Bots form calls, on the root model); house_propose_team via host-ops team.plan (main bot only); onboarding source commands + ledger house/onboarding.json + `onboarding-v1` capability; live provider sets data.onboarding; ADR-0066. Places: only 'This computer' (hx-sandbox confines commands, not bots). Name answer: ledger only (engine user profile = memory USER.md, no API). CI 46213139028: all green incl e2e + desktop-smoke (real AppImage: main bot made, propose plan listed); lab red = 21 `centre` findings from repass's own 2f905d5e/90e30051 (sent to a49f4d26). UI pass must: hide archive/delete for boopis; O-B04 one place; O-B04/B05 feet name nonexistent settings; propose can take minutes. MERGE w34 into w33/repass after batch A ends.
- OWNER: bots work on this computer, plus an option to set up a VPS / other servers (maybe local). Builder aff92182 (Opus medium) on w34/host-foundations: research Hermes's execution backends (local/docker/ssh, per-profile keys, file tools remote?, host keys) from the runtime artifact, then places: this computer; container if engine + docker/podman; server over SSH (add/test/remove, generated or chosen key in secret store, TOFU host key, refuse changed key), per-bot 'works on' via documented profile keys (ADR, extend boopis's settings list), onboarding place answer applies; HARD STOP if plugin gates can't see remote tool calls. e2e with localhost sshd in CI if possible. UI (Add a server form, per-bot Works on, onboarding place card) later in the UI pass.
- WHERE BOTS WORK DONE (aff92182, w34 up to 0f280463; ADR-0067; CI 46223754762 all green but lab pending). Gates: engine calls plugin pre_tool_call before backend choice -> policy.check (H1-H3, H7, tiers, rules) + engine approval gate apply to remote calls; e2e on real Hermes with localhost sshd: approval card fires, 'once' runs over SSH ($SSH_CONNECTION), 'deny' runs nowhere. 'Ungoverned' = governed mode (ship cascade) only; governed bots stay local. Rules engine/H1-3/H7 not exercised remotely end to end (same hook). Places: this computer; container (docker/podman, pinned engine image, layer progress); SSH server (BatchMode, key file or made key: private in secret store + keys/<id> file since engine needs a file; TOFU fingerprint; Test = plain ssh). 7 engine keys added to boopis's written-settings list. GAPS: engine's first connect uses user's known_hosts accept-new (swap window before first engine connect); engine syncs skills back from server (server can change bot skills); engine skips its own dangerous patterns in containers (boopis gates still apply). UI pass: Add a server form, per-bot Works on, onboarding place card.
- QA BATCH A DONE (a49f4d26): 575866f5..89d34629, 27 commits. CI 46245795053 ALL 18 GREEN, lab 0 blocking / 18 / 698. Proven on real app: B1 (plugin.boopis.tool.refused event -> refused rows), B2 (cause: session.interrupt needs execution_generation; Retrying state; ctrl+. stops in 0.2 s), B4 (@ files+bots, / commands, $ skills as /name; new-session @ = bots only), B5, B7, B9, D3-D6 (one approval via approval.respond dedupe in window), D14 (model.options profile_mismatch until gateway restart -> read root providers), display name in plugin record. Tests only: B16, D18, A3, D2, ResizeObserver. D8 left open (only path chip cut; prose cut not reproduced). centre check fixed (logos at rest in stills).
- Merge w34 -> repass: 4 conflicts (ledger.ts, PROTOCOL.md, bots/service.py, bots/store.py); Sonnet merger a4771cdb doing it + CI. Then: New bot GrokBot-style + interview builder.
- MERGED w34 into repass (465238f5, fixes to 87e923a2): conflicts resolved keeping both sides (record has display + main; governed bot refused on non-local place). Smoke fix: prompts starting with '@' now open the mention list (main bot exists) -> smoke types 'go@@reply'. CI 46258122801 ALL GREEN, lab 0/18/698. In-chat onboarding + main bot + places now on repass.
- NEW BOT (GrokBot) builder a8efffa9 (Opus medium) launched: + opens the new bot's chat at once (created on open, removed silently if left untouched), random look (re-roll via orb), rolled name, composer + model only; instant greeting + Q1 card drawn by boopis; Q2/Q3 tailored via host auxiliary call (ctx.llm, purpose interview, strict JSON, 8 s fallback to fixed cards); typing skips; description (<=8 words) + instructions written by the HOST via bots.write from the answers (H2 kept), then the bot's first real reply. Old New bot view deleted. Shots to lead before CI.
- New bot GrokBot built (a3c3d9d3), shots from web mock (fallback cards, template description). Decisions: description+soul via profiles.configure; aux RPC bots.interview (task boopis_interview over the bot's link = its own model, purpose interview); typed message answers the open card and skips; 'Something else' takes composer text; leaving untouched = bots.delete; orb re-roll only while new. Lead review: good; asked to check on real app: new bot row says 'Done'; composer model flips opus -> 'Governed · sonnet 5.5' at first reply. Shots sent to owner.
- NEW BOT GrokBot DONE (a8efffa9; 14df1510..79fc7922). CI 46273092358 all green on 04468e2e. Real app: + opens chat, bot exists ~6 s, row adopted in place, cards collapse, description + SOUL.md saved, bot replies; 'Done' and model/governed flip were mock-only (real: blank row, opus 5.5, Not governed). Fixed on real app: side call outside bot's secret scope; sessionless usage traceback; draft row above boopis bot. Model-written cards proven by new e2e test_bot_home_e2e (harness/smoke fall back because engine side calls ignore the env-var provider address). Open: row shows description only until first reply (K02 rule) -> kept; description always in details + settings.
- FUNCTIONAL BATCH B builder a73b8c54 (Opus medium): keychain encrypted-file fallback (owner decision; remove GNOME/KWallet copy; prove bot replies without .env workaround), F2 Claude offer matches engine capability, B8/D20 internals out (details pane, engine soul prefilled, model named 3 ways, sheet scrim), A6/A7 focus-visible, A10 v6 colours + static check, B11 message actions + A8 tab stops, C1 placeholder, D21 archive confirm + no archive/delete for boopis bot.
- QA BATCH B DONE (a73b8c54; up to 1a2eba1d). CI 46293905114 all green. Beyond brief, found on real app: NO key set through the app ever reached a bot (host copied masked key refs; fixed); bot made right after saving a key failed (stale model list; re-read); smoke home lacked ladder; focus = any key but Esc. Items: file store secrets/file.rs (ChaCha20-Poly1305 via ring, 0600/0700, sticky choice, migrates to keychain if one appears, Linux only; ADR-0068); F2 offer checks the engine's subscription plugin -> 'Unavailable'; internals out of details pane (to Diagnostics report), engine soul never shown, sheet scrim; focus-visible + smoke `focus`; v6 presets hold v7 palette + lab static `palette.v6`; message actions (user Copy/Edit, More: Copy text/Markdown/Retry; roving focus); placeholder 'Message'; archive in-place confirm + Undo notice, none for boopis bot; description atop details pane. Real app (no keychain): bot replied 42 s after key set via app. Sidebar-row Tab ring proven only on previous build.
- COPY PASS builder aec467a8 (Opus medium) launched: every user-visible string to §7 + blocking copy check (+ allowlist for legal/safety), before/after 25 worst + shots to lead before CI.
- COPY PASS (aec467a8): 6 commits on 1a2eba1d; before/after 25 worst sent to owner (Fable -> 'Top tier for retries, and costs more per task.'; group lede 38 words -> 'A conversation with 2 to 6 of your bots.'; errors drop the Diagnostics pointer). Blocking check `pnpm copy:check` (tests/copy/copy-check.mjs, run via src/copy.test.ts in CI ui job), allowlist 11 (board-drawn ledes/feet, ChatGPT sign-in terms, one programmer error, gate retry message to the agent). First-run ledes drawn word for word by boards O-P01/P03/P05/P06/S01/S02 kept (boards win) -> asked owner. Polish-batch notes: New group lede indented vs Name label (D19), member list needs scroll.
- COPY PASS DONE (12 commits, tip 401eda27). CI 46309401201 all green; copy check blocks in ui job. ~370 strings. Not covered by the check: Rust host strings (swept by hand), local API/CLI messages, plugin governed refusal text (model-facing). G4 banner layout shift left for polish.
- DOCK REWORK builder a84cd1e9 (Opus medium) launched: one shape function (no measurement races, WebKitGTK frame check), orbs centred 1-6, hover grows in place (E1/E2), card switches + morph + real thread (E3), kit Composer `dock` variant (black, one line, field/send/mic), one retargetable motion model at 120 Hz, no orb re-creation. Shots + recording to lead before CI.
- DOCK REWORK shots (a84cd1e9, 33845a4d): WebKitGTK recording + stills sent to owner. Numbers before->after: padding with ask pill 29.9|256.1 -> 154|154; hovered orb shift -10.1 -> 0.0 (E1); items outside notch per frame up to 40/108 px -> none; dock_webkit.py 52/52 with new shape + frames phases. Hover = gentle in-place scale (K02 spread dropped), end slots mirrored (name/state right, 'N more' left). lab:board dock regions now 7-24% (redesign). Asked to prove on real app: open card showed 'No messages yet' for a working bot (E3).
- OWNER caught a bad frame in dock.webm (lead only reviewed stills - lesson: review recordings frame by frame before sending): 6 orbs overlapping, cut at the notch bottom, end pills truncated ('5 m...', 'nina...') - a transition frame. Sent to a84cd1e9: find timestamps, shape+content animate as one from the shape function, frame check extended (orb overlap, vertical containment, truncated labels) across all transitions, re-record and watch frame by frame.
- DOCK misdraw FIXED (a84cd1e9, 62308ec9; CI 46338299815 running): bad frames were 40.87-42.37 s (compact entry/hold/return; broken at rest too) + bot-add frames. Causes: compact orbs never drawn at 24 (grid track grew to 40 in a 24 button, pre-existing); notch (JS spring) vs orbs (CSS transitions) vs size (separate animation) -> one pose interpolated per frame; WebKitGTK late repaint of --x/--k -> whole transform per frame; end slots fixed width -> canvas text metrics; new orb grows from nothing. E3 was the card (now falls back to last words / newest session title; working = activity in head). Pixel scan 2578 frames: 0 overlaps, 0 cut. dock_webkit.py 54/54 with frames + new pixels phase. LEAD watched sheets of adds, open/switch, rapid, close, compact (zoomed): clean. Sent to owner.
- 2 Dec: dock builder a84cd1e9 stopped on the weekly usage limit (reset 2 Dec 07:00 UTC) while watching CI 46338299815 (62308ec9): failed lab + plugin 3.14 (likely substring flake); tip 00c8e164, worktree clean. Owner said 'Try again' -> resumed the same agent (SendMessage) to fix lab, re-run CI, then real-app rerun. NOTE: GitHub MCP retired; use gh REST (gh api / gh run), no GraphQL porcelain.
- DOCK REWORK DONE (a84cd1e9; tip 3f31812e; CI 46833501805 ALL GREEN incl. lab 0 blocking, ui smoke 509/509, dock_webkit.py 54/54). lab failure was real: fit count used canvas text widths that change once fonts load -> estimate from words alone. plugin 3.14 on 62308ec9 was test_register import budget 270 ms (not the substring flake), passed on rerun. Real-app harness on that AppImage: greta/palm/squid + boopis, greta's card shows her thread (240 px); per-frame 2149 frames clean; 63 pixel shots clean. Harness bots can't reply (stack's model link) so real card shows only user lines. Compact not testable on prod build (proven in e2e build). For owner: hover grows in place (46 of 40), 'N more' left slot, name/state right; boards K01-K08 7-24% off (boards put orbs left of centre). LEAD checked real-card-greta, real-strip-open, zz-compact frames: clean. Disk freed 2 Dec (old 0.1.10 AppImage, boopis-w24 binary, lvwork/bench). NEXT: POLISH batch builder.
- OWNER 2 Dec: run the QA work as 2 waves of Sonnet at high effort instead of Opus. Stopped Opus polish builder aaf5852a (no code changes; before-shots kept). Shared brief: scratchpad/repass/polish/BRIEF.md. Wave 1 ac5d8330 (Sonnet high): A5 A9 A12 A13 B6 B10 B12-B15 D7 D15 D17 D19 D22, local checks, push, no CI. Wave 2 (Sonnet high, after): F3 F4 F7-F9 G3 G4 G6-G8 + carry-overs, ONE CI for both, real-app harness QA rerun. Later QA passes: Sonnet high too.
- OWNER 2 Dec (correction): BOTH waves go through the WHOLE app (two full QA sweeps so everything is seen), not split items. Each wave: real-app sweep of everything + all open FINDINGS IDs -> waveN-findings.md -> fix -> one CI green -> harness rerun on that AppImage. Wave 2 sweeps wave 1's final AppImage fresh. ac5d8330 redirected to QA wave 1 (SendMessage); BRIEF.md has the scope section.
- QA WAVE 1 DONE (ac5d8330, Sonnet high; tip deaecf48, 13 owner-only commits, clean). New: W1-01 floating Notice half off-window (fixed), W1-02 boopis orb dark on dark (fixed), W1-08 ResizeObserver notice (flagged). Fixed A5 A9 A13 B10 B12 B13 B15 D7 D10 D17 D19 D22 F4 F7 F9 G3; already fixed A12 B14 D15; flagged B6 (host has no worktree choice -> no chip), F8 (board P1 candidates), G4 G6 G7 G8 (harness first run skipped to app; wave 2 must force a no-model first run), B10 checkpoint row unreachable (gate-less project). Local: tsc, unit 2801/2801, smoke 509/509, copy ok, lab 0 blocking. ci.yml DISPATCH WAS REFUSED by the permission check for the subagent -> surfaced to owner, NOT dispatched by lead (no laundering). Wave 2 waits for CI AppImage.
- Owner OK'd CI dispatch. Run 46909615231 (deaecf48): only rust failed = cargo fmt on wave 1's live_store.rs edit; all else green (lab, ui, e2e, smoke, appimage). Lead fixed with repo cargo fmt (bcfdab38; NOTE: standalone rustfmt --edition 2021 reorders imports differently, use cargo fmt from root). Re-dispatched 46927587769. Next: wave 2 (Sonnet high) on that run's ci-appimage, force a no-model first run (G4 G6-G8), checkpoint row reachable (needs a gated project).
- CI 46927587769 on bcfdab38 ALL GREEN (wave 1 + fmt fix). QA WAVE 2 a65c78f7 (Sonnet high) launched on that run's ci-appimage: fresh whole-app sweep (wave 1 findings unread until own sweep written), forced no-model first run (G4 G6-G8, no-engine, Skip), checkpoint row on a real governed write, dock 1-5 bots, live resize + 960x640; verify B6/F8/W1-08; fix, push, dispatch CI (if refused -> report, lead asks owner), harness rerun.
- QA WAVE 2 DONE (a65c78f7; tip 56fc4404; CI 46952931693 on 5030fd98 ALL GREEN; owner-only commits verified). Dispatch NOT refused this time. Fixed W2-08 (broken: slow bot deleted on arrival), W2-01 launcher text, W2-02 960x640 key field, W2-03 refused key saved, W2-05 notice on new-session hint, W2-06 refusal row, G7 ok, G8 fade. Open: G6 white launch frame (needs theme to host pre-load), G4 56px shift + no checking state, W2-04 engine failure page shows hx.engine.incompatible, W2-07 ghost bot. Checkpoint row reached (Undo works; Edit from here/Fork not drawn: host lacks). Dock 1-5 fine. LEAD checked G8 strip + W2-02 shot: ok, W2-02 list top cut flat -> edge fades. LEAD DECIDED W2-04: no internal codes ever; one sentence + what to do (install+Copy+Check again / Retry), keep the shell; code only in Diagnostics. QA LEFTOVERS a5037c1f (Sonnet high): G6 G4 W2-02 fades W2-04 W2-07, CI, harness. Owner to pick F8 accents (board P1). Then test build 2.
- 2026-12-02 leftovers + model step: leftovers builder pushed G6/G4/W2-02/W2-04/W2-07 (a02b2124..69ba7101), proven only on the stale run 46979441624 AppImage; CI 46989586547 on 69ba7101 left running. Owner rejected the first-run boxed scrolling model list; chose the Add-another tile layout and flagged misalignment (labs grid always 4 cols -> 3 plans short of key grid and off centre; labels inset 4px). New Sonnet-high builder: offer step becomes the tile page (lede, free models, no Back, fits 960x640), kit alignment fix, then one CI run, proof of the model step + all leftovers on its AppImage, shots, REPASS row 'QA leftovers'.
- 2026-12-02 restart: model-step builder lost mid-run after pushing 7225bcd0 (labs columns per tile) + 33ca6a51 (offer = tile page); CI 46995715772 dispatched on 33ca6a51. Relaunched Sonnet-high to commit its COVERAGE edit, run checks, watch CI, prove model step + leftovers on the AppImage, add REPASS 'QA leftovers'. Aligned after shot sent to owner.
- 2026-12-03 OWNER DECISION F8: the accent is Iris, the standard one, no other. Sent to the proof builder: remove the Accent row and the other candidates (keep theme.ts derivation for bot fills), cancel stale CI 46995715772, one new run, prove Appearance with it.
- 2026-12-03 restart 2: accent work pushed before it (f8c866ad, 40cf9fbf; owner-only); CI 47004267443 on 40cf9fbf. Relaunched Sonnet-high proof builder: local checks + accent leftover grep, CI green, AppImage proof (model step, accent, G6, G4, W2-04, W2-07, whole app), REPASS 'QA leftovers'.
- 2026-12-03 leftovers + model step + accent PROVEN on AppImage of green CI 47004267443 (40cf9fbf); REPASS 'QA leftovers' pushed (e03b6347). Flags: primary is neutral ink by board so Iris shows on switches/selected tiles/focus, not on primary; key field closes in one frame; light first-frame needs window_theme written once. Lead fix f4cc799e: short-window actions as equal grid columns (free-models label was cramped). CI 47019051560 dispatched; then test build 2 (release.yml build-only).
- 2026-12-03 OWNER: setup error = plain red text (no bubble); button labels misaligned; wants a button rule always enforced. Sonnet-high builder: SetupPage alert -> centred red text line, out of flow, live region kept; RULES.md Button rule (label centred, never touches padding, never shrinks below content, action groups equal size/aligned, disabled same size) + blocking lab check over every story, fix all findings; cancels stale CI 47019051560, one new run, AppImage shots BTN-*/ERR-*, REPASS row. Test build 2 waits for it.
- notebook: error as text, button rule DONE (w33/repass de0d4d6f; CI 47062235197 green on 446f771a, one lab job rerun for a composer overlay flake, not root-caused). Page error = one red <p role=alert>. RULES §8 Button rule + kit.actions (.k7-acts) everywhere + blocking lab check button.rule (129 found, 129 fixed; proven on the old flex layout). Harness now gets the bundled claude-subscription plugin and strips the sandbox's Claude Code env, so first-run shows four plans like the shipped build. Open: the first run ignores a saved interface size (drawn before wireUiSize). Next: test build 2.
- notebook: test build 2 sent (release.yml build-only run 47096617602 on de0d4d6f, all builds and smokes green, release skipped, no tag). Sent dmg 57b77c26, exe 9291b3de, AppImage f0f28b0d (matches CI SHA256SUMS), Arch 8e8b18e2. Only the AppImage artifact carries a SHA256SUMS; the others are the smoke-tested artifacts as CI made them.
- notebook: owner round 12-04 (on test build 2): (1) New bot must let you name it and pick shape and colour (reconcile with the GrokBot no-form decision: a small popup with name + look, description stays automatic, interview after); (2) first run must guide through the whole app in sequence (Sessions empty after setup, Bots had no guidance); (3) visible feedback whenever something is happening (boopis went silent while building the team); (4) the onboarding prototype's motion is missing (bots redirected when a topic is clicked), the team card lacks planned bots' orbs, it said "kai new" while kai existed, then failed. Also asked: all my leftovers + the remaining in-app functionality. Audit agent a34242c5 (Sonnet high) running on the real AppImage; builders follow one at a time.
- notebook: audit 1204 done (scratchpad/repass/audit1204/REPORT.md). Running in parallel: screen builder a3d68d6d (New bot popup, w33/repass) and host builder a603cd11 (plan looks, per-action progress events, retry failed actions, propose race/timeout, never 'new' for existing bots; w34/host-foundations fast-forwarded to de0d4d6f). Next screen builder after both: guided first run (Sessions step without a folder, hand-off, O-X04), feedback (propose thinking card painted, build busy, model-check words, launch), onboarding motion (goal pick takes a bot, speaker, morph, team assembles), team card continuity (orbs, live marks, retry, history kept, Undo reachable, rules scroll cue); side: boopis row orb overflow, 'Made outside boopis' text on the boopis row.
- notebook: OWNER: feedback for bots must be GrokBot-like and visual: the bot itself works (spin, grid eyes = working), thinking = the bot turns into three animated dots. Reference: scratchpad/grok-package/grokbot-design/GROKBOT-DESIGN.md §5 (state machine: thinking->dots morph, working->Working clips, waiting->orbit, searching->radar, done->happy, failed->blocked) and §4 activity line (16px animated character + shimmering phrase, phrase held >=800ms) with motion/*.mp4 (live-thinking-working-steps, live-new-bot-setup-working, live-first-reply-streaming). Orb engine (vendor orb2 3.0.2) has reactions thinking/compute/working, eyes grid/matrix/bars, spin(), extras dots/orbit; a body->dots morph may need orb2 or a layer. New bot builder told to use the GrokBot New Bot anatomy (488px, 96px preview, name, shapes, colours, Create disabled until named) and the working orb for its waits. The next screen builder does 'bots at work' app-wide.
- 12-04 smooth motion pass (owner, recording 003710): opening the bot panel from the title pill has no motion. The title and column snap in one frame, the panel pops in about 170 ms later, then a second reflow; the app paints at 15-30 fps while idle. A read-only motion audit is running (scratchpad/repass/motion1204/REPORT.md). Then a screen builder does the app-wide pass after the New bot builder: only transform and opacity animate, FLIP and presence for layout changes, panel content drawn synchronously, durations from tokens, and a frame-timing lab check. Also queued: the boopis head row alignment, sent to the New bot builder.
- 12-04 scroll jank (owner, recording 003924): Settings General scrolls at about 8-10 fps, with the position updating every 6-8 frames. Cause: a mask-image fade on the scroller (dialog.css:34-36), the same WebKitGTK cost session.css already fixed with an overlay strip, and .ui-scroll (scroll.css:55-78) masks every scroll area. Also: the dialog fades only at the bottom, never at the top. Fix in the smooth motion pass, first in order: overlay strips in the surface colour, shown by data-more-*, top and bottom alike, plus a scroll-cadence lab check. Sent to the motion audit as section E.
- 12-04 LIGHT PASS (owner): the plan is docs/refactor/PLAN.md on w33/repass (7448275f). It covers the goal, the sources in order, work only as ledger rows traced to a source (no model decides), a check for every rule, the QA flow Q1-Q7 and phases P0-P5, beside the feature track. The orchestrator is a session of its own: session_0186DtGzzp1QVS1AjrMh7m4q, on branch w35/light; it reports to me and owner questions go through me. P0 (baseline, no app code) runs now; P1 needs the owner's OK of the plan. Still to do: MOTION-SPEC.md, being measured from the grokbot clips (a running agent); commit it to w33/repass and tell the orchestrator. Locks: New bot and the team build, and onboarding, stay with the feature track.
- 12-04 HOST TEAM BUILD DONE: w34/host-foundations at a3f9724b, CI green on 47254902944, commits owner-only and verified. ADR-0069 records per-action looks (FNV like lookFor), progress events (plan-progress, plan-successor, propose-progress), the report with a summary and done[], team_plan_retry, kept[], the propose race fixed, the wait cut to 100 s, and stale profile folders moved aside. Not yet verified with a live engine; the cause of 45-60 s per bot is not measured (took_ms is logged now). Merge into w33/repass AFTER the New bot builder ends, so its worktree isn't disturbed. The next screen builder wires the card: actions[].look, kept, events, a Try again button calling retry, follow successor, proposing steps.
- 12-04 Q-2 orbs: the orchestrator found the ambient orbs drift on a sine at 30 Hz (orb-runtime.ts:16-21); I had summarised it as "still". I asked the owner: a) keep the drift, exempt from G4, or b) still at rest (recommended). Waiting.
- NEW QUEUE: a72268b5 (8-18, 20 + blockers) -> FUNCTIONAL batch (B1, B2, B4, B5, B7, B8, B9, B16, D3-D6, D8, D14, D18, D20, A3, F2, keychain fallback per owner, A6/A7 focus) -> COPY pass (H*, F1, F5, G3, G4, B17, D9, D13, D19, F6 + the app-wide rule/check) -> DOCK rework (19 + E1-E3) -> POLISH batch (rest) -> QA harness rerun on a fresh build + full CI -> owner test build 2.
- QUEUE ORDER (single screen builder at a time): a4dc3e19 batch (1-18) -> app-wide copy pass -> dock rework -> real-app walkthrough + ONE CI for all -> owner test build 2. Engine side (a8155449) in parallel on w34.
| Done: orb shade shift (0a0867dd, pushed; CI not yet run on it) | Light Bone #efece6 draws #ddd2bd with theme-ink eyes (11.4:1); dark Ink #1c1c24 draws #42424d; dock draws graphite in both themes. Tokens --look-bone, --look-ink, --look-bone-eye; stored swatch unchanged. Edge contrast still under 3:1 (light 1.37–1.50, dark 1.66–2.12), owner's description won. Unit 2597/2597; lab:check --quick 0 failures. Open for owner: picker chips show stored colour; light Amber/Green/Mint/Pink/Pewter/Clay also under 3:1 by luminance. Sent shade-shift.png. |
| Done: orb follow-up (99d77010, pushed; CI not yet run) | **Owner:** picker shows the shades; every orb's eyes follow the same rule (cut to the surface), no exceptions. --look-bone-eye and R-orb-7 (dark body light eyes) removed; drawnColour() for swatches. Eye contrast now low on the two shifted orbs (sand 1.37–1.50, graphite 1.66–2.12), accepted by the owner's rule. Unit 2598/2598. lab:check 7 golden differences judged unrelated (text moves), not re-taken: check them in the next CI. Sent shade-shift-2.png. |
| Done: kit structure and docs (`5c3f5124`; Opus medium) | 49 components in `components/v7/<name>/` (view + typed `contract` via `defineContract<Opts>`, behaviour.ts where needed, css, stories, test); `events.ts` typed `UiEvents` + `kit.on/emit`; wire.ts a 15-selector registry in the old order; category files removed; barrel unchanged. Contract test: events in the map, tokens in tokens.v7.css (both ways), boards measured from lab regions, every `kit.html` export in exactly one contract. `docs/kit/` TERMS, STATE, RULES; AGENTS/UI-COMPONENTS/UI-LAB/COVERAGE/REPASS routes updated. **No visual change:** same 2119 CSS rules, computed styles of 613 story states equal, boards equal or a hair better. Unit 2153 → 2617. CI 45930510366: all green but `lab`, the same 1 known finding. Local API fixture path neutral. Article: `pnpm kit:docs` → one 1.6 MB file, published to the owner as a private artifact (claude.ai/artifact/2HRFKiy2aKReo1f3yTduWK). Left: v6-area stories with GitHub addresses (device-login card, store sources): real features, out of scope |
| Done 7a+ (`b7673d73`; CI 45946979327 all green but lab's 1 known) | Built as decided, with one correction by the builder: per-bot tiers in the plugin ADD asks (Ask holds every call of the kind; Allow never widens past global rules), so ask = an extra ask, block = may never, allow = nothing shown. **Plugin default `bot_tiers.json` gives every bot 5 asks (deploys, push, people, outside, delete; spend is a protection), so live bots show "5 rules of its own" — contradicts the owner's model; owner asked → **Owner: drop them.** Bots start with no asks of their own; nothing added to the shared list (deploys and ordinary pushes run unless a rule says otherwise). Existing bots: untouched defaults cleared, owner-changed kinds kept. Spend stays a built-in protection.** Approvals: every-bot only + bots line + protections line; bot sheet Approvals section; Bots page orbs, menu Archive/Delete, Archived, New bot, run-limit default read-only (host constant). Routing via rule-route.ts. Tests 2636. Sheets sent. Not verified live. | **Owner:** bot-specific settings belong in the bot's own settings, not general Settings; the Bots page looks bad without orbs and is useless as a plain list, it should hold the usual bot actions (delete, archive…). **Lead's decisions:** (1) Settings › Approvals shows only rules for every bot. Bot-scoped rules and drafts ("kai may…", "For nina") move to that bot's sheet, in its Approvals section beside its tiers, with the same row/draft/edit parts. A 6e receipt or chat card for a bot-scoped rule opens that bot's sheet there. General Approvals keeps one quiet line naming bots with their own rules, each a link to its sheet. (2) Settings › Bots becomes management: each row has the real orb miniature (rail size), name, role, and a status line. Open goes to the sheet. A menu holds Archive (S33 undo line) and Delete (reuses the sheet's removal note + confirm by name). There is an Archived section with Restore and Delete, and New bot. "Bots without their own run limit" is a real default (BotRunLimits default) and goes at the top; no invented cap/tier defaults. **Owner, after 7a: new bots have no spending cap by default; there is no defaults setting.** (3) **Owner's approval model (corrects the lead):** your Approvals list is the only thing that asks. "Ask first" is the default only for what is on it; anything not on it runs on its own (if the list holds just "ask before spending over $50", that is the only ask). A bot asks about anything else only through a bot-specific approval. So the bot sheet does NOT get a per-kind three-way grid. Its Approvals section says "Follows your approval rules" (link to Settings › Approvals), then "Only for <bot>": its own rules, each either an extra ask ("asks before deploying") or a let-through ("may restart the staging services"), with the same row/draft/edit parts. Existing per-kind tiers show as those rules (allow = let-through, block = "may never …"), so no data is lost. The word "tiers" goes from the UI. Bots row status: "Follows your rules" or "2 rules of its own". Host protections (e.g. netcat) are not rules and still ask; say so in one line on Approvals. All of it uses existing BotsSource methods (archive/undo, removal, remove, archived, restore). Built in the new kit structure |
| Done: drop default asks (`71bfb041`, plugin) + copy pass (`1a0880b1`); CI 45970695981 all green but lab's 1 known | (1) Plugin: bot tier default all Allow except spend's protection; idempotent migration clears untouched defaults only; ADR-0050 amended. (2) **Owner: settings text is far too verbose** (example: Cap per run hint, 5 sentences). Lead's copy rules go into docs/kit/RULES.md "Copy": label carries meaning; hint only if needed, one sentence ≤ ~10 words; what it does, not how; no restating, no "empty it to…"; defaults as values; notices one sentence; empty states one line. Sweep: every Settings page, bot sheet, new-bot flow, session launch, settings-like v7 rows. Before/after table in scratchpad/repass/copy-pass.md. **Standing rule for every later builder brief.** | **Result:** bot_tiers default all Allow, spend Ask (never_allow); migration `asks` (bot-defaults.json schema 3) moves only maps equal to the old default, archived bots wait for restore; `lead` preset unchanged. 103 strings shortened (table in scratchpad/repass/copy-pass.md, handle line scrubbed by the lead); rules in docs/kit/RULES.md §7. Kept long: owner's eight rules, board-drawn session text, host (Rust) reasons, protections line, cron order. Unit 2636; v7 report-only findings 1193 → 1173. **Lead review:** concise and leak-free in the sheets; left for 7b: bot sheet shows "Model" twice (section + field label), Models page "boopis's engine is not connected, so the plan cannot be read." Sheets sent to the owner.
| Transcription (76ed01b6 on `w33/transcription`, 26 Nov) | **Built and proven on a recording on Linux, Windows and macOS; a real microphone not tested.** New crate `crates/boopis-dictation` (whisper.cpp via whisper-rs 0.16, cpal, rubato; resampler adapted from voxtype with its MIT notice), CPU only with pinned x86-64 instructions; model `ggml-base-q5_1` (59.7 MB, pinned SHA-256, from huggingface.co, resumable, re-hashed at every load) in `<app data>/speech/`; host commands `dictation_start`/`dictation_stop` (main window only), stopped on close/reload/exit; local API test "nothing reaches the microphone"; `host/dictation.ts` in the kit's shape; new CI job `dictation` on three systems runs the model-backed test on whisper.cpp's public-domain sample. First words about 4 to 5.6 s, last words 0.3 to 1.1 s after the end; +1.7 MB. CI run 45772503012: all green but `ui` (smoke "controlslight: it opens a themed listbox") and the running lab. Merged `origin/w33/repass` at bb32bb41 into itself, no conflicts. The owner's test steps are in `docs/RELEASING.md` "Dictation" |
| Transcription follow-ups (6d6076a2, 26 Nov) | **Done:** the kit composer keeps taking a stopped dictation's events until one `final`, an `error` or 3 s (`988d81c8`; `hostDictation()` always follows; 4 new tests; vitest 2041); macOS reads the authorization status and waits for the person's answer (objc2-av-foundation 0.3.2, MIT, macOS only; type-checked and built on CI's macOS leg, the prompt itself not seen); the record is **ADR-0059** (w31/specs holds 0051 to 0056, w32/session-specs 0057 and 0058). **`ui` still red on the branch, not from this work:** "controlslight: it opens a themed listbox" is an intermittent in the smoke's fixed 350 ms wait (0 of 17 local runs; 1 of 3 on CI); the re-run 45778070936 failed only at the WebKitGTK dock step (the blank-orb intermittent 6c is fixing); every other non-lab job green incl. `dictation` on three systems. Known cost of "do not mix": a new press within about a second of a stop loses the stopped dictation's last second. `data/provider.ts` and UI-COMPONENTS wording ("cancels" now means "stops listening; one last final may follow") left for the repass side. The builder cleaned the shared target directory by mistake (504 MB, its own build; nothing of the other builder's was there). **To do by the lead when 6c finishes: merge `origin/w33/transcription` into `w33/repass`; then the smoke's controls check waits for the fill, not 350 ms** |
| Disk (26 Nov) | Fell to 734 MB; the lead ran `cargo clean` on `/home/user/hx-wt/w33-session-s0/target` (2.4 GB of regenerable build output); 3.0 GB free. That directory never held the host's dependencies (the lead's brief was wrong); a full host build does not fit on this disk: host builds rely on CI |
| Stopped, kept on their branches | `w33/onboarding`, `w33/settings-store` (first-attempt work; logic may be reused, looks are redone) |
| Paused by the owner | The launch film (`w28/launch-video`, uncommitted edits in `w28-launch`) |

**Not verified at 7d41b42f (superseded by the 2890ee9a rows above):** smoke tests updated blind; the reworked bots stories not run; no real engine.
**Known gaps:** the sidebar does not resize (the spec says 88–400; the app never had it); no drop or paste of files
in the Bots composers; a room's cost and room-level approvals have no provider data yet.
**Dropped by the board 12 step because no board draws them (asked of the owner):** the huddle fold, the "to nina"
line, presence detail (tool-in-use words, the needs-you row).

**Lost or changed in step 4, to restore or confirm:** talk-while-held dictation (gone); the composer's own undo
(gone, browser undo may break when marks redraw); the hover copy button on a session turn (gone); "Open PR" and the
ship verdict unreachable (they belong to S2); the assumptions row replaced by the mark's menu; every form kind but
approvals is still the v6 card; tasks, council, find and the details panel are still v6.
**Tests at 0376447f:** unit 1918 pass; smoke mention 16/16, boot 3/3, live 9/10, forms 27/33, keys 102/114 (the
failures are the dock's API, bot settings, the account menu); not run: owner, mods, controls, store, corners,
concentric, dock, axe, the Python e2e; stale and known to fail: concentric.mjs, corners.mjs, mods.mjs.

**Open questions for the owner**
00. (Answered 25 Nov, corrected by the owner the same evening: transcription, the mic's dictation, is supposed to
    work already and must be verified in the live app at the phase gate. **The voice button is not hidden**: it is
    shown as the boards draw it and does not work until the person sets up a voice model: an API key for a voice
    provider (ElevenLabs, Fish Audio) or a local model on their own hardware with live voice. Until then a press
    opens "Set up voice" leading to Settings > Models. It is the one exception to "hidden until it exists". The
    lead's "send arrow when empty" decision is withdrawn. To build: the voice section in Settings (step 7: provider,
    key through the host's secret store, local option); live voice itself is a feature with no release yet: to be
    placed in the plan with the owner.)
0. (Answered 25 Nov: rail switch B, @all gold, dropped room features stay out, Stop and voice both, readable
   colours. Sent to the session builder as kit items.)
1. (Closed by the lead: hidden until the feature exists; told to the owner.)
2. The rail's orb size: board 11 (matched) against the recorded "rail 36".
3. From the first repass report: no attention dot on the Sessions / Bots pill; no "you" in the Sessions sidebar
   foot; short model names ("sonnet 5.5"); where a bot's role is shown.
4. Text contrast in light mode (quiet text under 4.5:1 on some boards).
5. The refund request for the wasted usage is the owner's to send to Anthropic support; the lead offered a summary.


## 12. December 2026: the demo builds and the hand-over (written 23 December)

Written by the lead that ran 9 to 17 December, for the lead that takes over on 23 December. This file was not kept
between 4 and 23 December: that lead's notes were in a scratch file that does not travel, and this section is what
survives of them. The lead after this one keeps the notebook here again, as the top of this file says.

### What happened

| When | Event |
|---|---|
| Until 14 Dec | Work went on on `w33/repass`: the first run, the boopis bot's chat, places, connectors, rules. |
| 15 Dec | The owner recorded himself using build 9 and rejected it (his points are below). The lead had sent it after a scripted walk on a test rig, which he does not accept as a full pass. |
| 15–16 Dec | Builds 10 to 19, each through the real pass (below). Sent to the owner: 13, 14, 16, 17 and 19. On the owner's word the branch's history was rewritten so that every commit is the owner's alone; commit ids from before are gone. No further force push without a new OK from him. |
| 16 Dec | Build 19 sent: CI run 49731238782, commit e3fb832d. The one commit after it, b5307e9d, changes only the lab's tests. CI run 49789789990 on b5307e9d is green in every job, the lab included. |
| 17–22 Dec | No work on boopis. The owner has not said what he thinks of build 19. |
| 23 Dec | The owner asked for a full repass of the whole app, a new lead in its own session, and a release film. |

### The owner on build 9 (15 December)

- The animations are bad, most of all in the bots' part.
- There was no onboarding in Sessions at all.
- In the bot's part each step wiped the earlier answers from the chat.
- Try it did not read with his real Claude ("boopis could not read just now and shows a recorded example"): it
  typed, tried, then typed again as the recording.
- Loading was shown by tiny things, and the boopis bot had no thinking treatment.
- The team build failed on his machine (`hx.bots.prepare_failed`), and "Hold to try again" did nothing.
- The onboarding must not ask for a folder.
- A full pass means going through the whole installed app as a person does, every button and every error path, and
  judging the quality. A scripted walk on a rig with a fake model and an engine that was already running is not that.

The promise made to him then, and still binding: **no build goes to the owner without a recording of a real full
pass that the lead has watched.**

What the causes turned out to be, so they are recognised next time:
- Two processes prepared the same new bot at once (the team apply child and the app's roster watcher). There is now
  one lock across processes, `<root>/boopis/bots.lock`.
- A place's cleanup asked the engine whether a key was set and got the engine's default back, so every prepare with
  "This computer" failed. Presence is now read from the bot's own `config.yaml`.
- On WebKitGTK the status line's words were transparent (the shimmer clipped the text away). That was the missing
  thinking treatment. Words are now always painted and the glint is additive.
- Arrivals, card folds and the hand-off from Sessions to Bots were one-frame cuts on WebKitGTK. Motion has to be
  checked at 30 frames a second on WebKitGTK, never only in Chromium.

### The real pass

The tooling is on this branch under `docs/orchestrator/realpass/`. Read its `README.md` first.
- `pass2.py` is the current driver and `passapp.py` its app wrapper; `upgrade2.py` plays the upgrade path;
  `cuts.py` finds cuts and still stretches in a recording; `harness.py` and `poke.py` keep one app up for poking by
  hand; `run_set.sh` and `run_set19.sh` are the last full set.
- It runs the CI AppImage with its bundled engine on a fresh home under Xvfb, drives it through WebKitWebDriver and
  xdotool with real presses and holds, records the display with ffmpeg, and writes a report with video times.
- The model is a stand-in `claude` on PATH (`fakeclaude/`) that answers through the repository's fake model
  (`tests/e2e/fake_model_server.py`), and Docker is a stand-in. Only the owner's machine shows his real Claude Code
  account, real containers, the ChatGPT sign-in and the Arch package.
- The paths inside the scripts are the old scratch folder's. Change them before the first run.
- It needs `xvfb-run`, `WebKitWebDriver` (`webkit2gtk-driver`), `xdotool`, `ffmpeg`, `uv` and Pillow.
- A brief to an agent that runs it says: kill only the process ids you recorded yourself, and never one at or
  below 1. (An agent once sent SIGTERM to PID 1 while cleaning up a display.)

What a delivery to the owner held: the primary recording (the whole first run untouched, 30 frames a second,
recorded alone on a quiet box), a short table of the runs in Portuguese, what is still bad, what only his machine
shows, and the install commands for fish.

### Where build 19 stands

Known and not fixed:
- Settings > Connectors shows an installed connector's whole run line (`npx -y …`).
- After Test in Settings the row's word stays "not connected yet" instead of the reason.
- The result of an add still says "governed sessions reach it only through exec".
- At the hand-off to the bot the composer arrives about 0.3 s after the view.
- A relaunch takes about 16 s behind "Getting boopis ready", because the engine is restarted. Keeping the gateway up
  across runs would need its token kept in a file, which ADR-0061 forbids. The lead kept the invariant. It is the
  owner's decision.
- The host's probe lock was never seen waiting (`waited_ms` was always 0), so that path is untested.

Measured on the rig, a loaded 4-core container (compare runs with each other, not with a desktop): Hello 16 to
24 s, the model's wait page about 20 s, a bot's build 36 to 52 s, a fresh launch to "Let's start" 0.8 to 1.1 s.

Parked for the owner's look, not merged: `docs/orchestrator/parked/copy-pieces.patch` (commit bb45ff2e, made on
73eb792f). It turns about ten glued strings outside the first run into whole sentences, teaches the copy check to
read concatenations as the one string a person reads, and adds a "Switch anyway" control. It rewrites two pairing
lines next to lines the owner approved on 11 December, and its move dialog differs from
`docs/specs/bots-computer.md`.

### How builds are made

- Release: `gh api -X POST repos/aphesist/boopis/actions/workflows/release.yml/dispatches -f ref=w33/repass`.
- CI: `gh api -X POST repos/aphesist/boopis/actions/workflows/ci.yml/dispatches -f ref=w33/repass -F 'inputs[desktop_image]=true'`.
- A push does not start CI on this branch. CI cancels a run in progress when a new one is dispatched, and the lab
  job takes 1.5 to 2 hours: do not dispatch again while it runs.
- The owner installs the Arch package from the run's artifact `boopis-arch-x86_64-pkg` and starts the app with
  `boopis 2> ~/boopis.log`, so a log exists when he reports something.

Gates the lead ran before every push to `w33/repass`:
- UI, from `apps/desktop/ui`: `pnpm exec tsc --noEmit`, `pnpm exec vitest run --reporter=dot`, `pnpm copy:check`,
  `pnpm tokens:check`, `node tests/lab/static-scan.mjs`, `pnpm test:smoke` (557 steps at build 19).
- Root: `node scripts/check-structure.mjs` (its red list only shrinks), `bash scripts/sync-shared-data.sh --check`,
  `node scripts/check-q1.mjs knip|jscpd|vulture`, `sh scripts/check-commit-identity.sh 5b9b9a0e..HEAD`.
- Rust: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test -p boopis-host --lib`, `cargo test -p boopis-hostops`.

### The owner's standing rules for the lead (December)

- Pushes go only to `w33/repass`, to `notes/parked-work`, and for engine and host work to `w34/host-foundations`.
  No pull requests. No tag, release or push to `develop` or `main` without his OK and green CI.
- The lead never uses a question dialog. It asks in plain text, and only what is his to decide.
- He is sent only what is necessary.
- Secrets: never read or attach `.env`, auth or credential files or token stores; keys go only through the host's
  secret store; no token value is printed or logged.
- No real name, handle, address or provider name in shots, stories or code. Third parties' frames and the owner's
  own recordings are never committed.
- The engine is never patched, the plugin admission scan is never worked around, and a carried plugin is never
  changed.
- A refusal is not routed around: if a guard or a permission says no, or an agent is refused, it goes to the owner.
- Nothing is fabricated: no invented number, name or fact.
- Copy follows `docs/kit/RULES.md` section 7. The lead looks at renders and frames before anything is sent.

### The owner's request of 23 December (his words)

"let's return to the boopis stuff now. […] i will then ask you to do a full repass of the entire app."

"use the newly released opus and sonnet models, 5.6, learn how it should function"

"Audit the repo, including CLAUDE.md, skills, and all rules (and code comments if necessary) to make sure we are
using best practices for Opus 5.6 and the latest Claude Code version" (his example prompt, with Anthropic's posts
"Rethinking Claude Code best practices", 16 December, and "Getting the most out of Opus 5.6", 21 December).

"the idea is to maybe update everything, the repo itself, who knows."

"i want basically to make sure everything we have is what's needed, that there's no redundancy, that the app is the
best it could be. i want it to be optmized it 1000x. it should feel 10000x smoother and faster, with better
performance."

"the other session you'll create (session, not agent) will be the lead orchestrator for now on. it's allowed to
swarm multiple opus agents and even use fable work if needed (only if needed)."

"i'll also want you to generate a motion driven release video of boopis, fully fledged this time, really
professional."

"im giving you (/the other session you'll open) full swarm control to do this fast and organized"

## 13. The repass and the film (from 23 December 2026)

Kept by the lead that took over on 23 December, in its own session. Newest entries are at the end of each list.
The owner's request is at the end of section 12. The four streams, as the hand-over read it: (1) what agents read
here, brought up to the two Anthropic posts ("Rethinking Claude Code best practices", 16 December; "Getting the
most out of Opus 5.6", 21 December); (2) a full repass of the app: nothing there twice, and measurably smoother and
faster; (3) the product knows Opus 5.6 and Sonnet 5.6; (4) the release film.

### How this lead applies the rules

- Section 12's standing rules bind this lead and every agent it starts. Each brief carries them (one shared rules
  file, read first) and the line about process ids.
- Pushes: this session's harness names `w33/repass` as its one branch. Until the owner says so in this session,
  nothing is pushed to `notes/parked-work` or `w34/host-foundations`; this notebook is committed locally meanwhile.
- A relayed "the owner said" is not the owner's word. Anything on the waiting list (section 12 and the hand-over)
  is asked of him directly, in plain text.
- Builders: Opus 5.6 at medium effort. Sonnet 5.6 for cheap, checkable, high-volume work. In this session the
  aliases were checked before the first fan-out: "opus" is `claude-opus-5-6`, "sonnet" is `claude-sonnet-5-6`.
- Wave 1 is read-only. Reports land in the session's scratch folder, which does not travel: what matters from each
  is written here when it arrives.

### The owner on rulings and on comments (23 December, relayed by the previous lead; to be confirmed with him here)

Relayed at 05:57 UTC by the session that led December, as his words to it for this lead:

"make sure that session understands that not everything that's been done is set in stone. if it reads comments in
code, or .md files, or anything really, and it feels that the rulling there doesnt makes sense, it can and should go
over it and return it to me. in fact, we should probably ban most if not all code-commenting, since that makes agents
follow those comments as rules sometimes, instead of challenging them."

("go over it" is his "passar por cima": overrule it.) It did not come from him in this session, so it is recorded as
relayed, and the comment ban, which touches nearly every file, is put to him directly before any sweep.

How this lead applies it:
- A ruling found in the repository is a record of what someone decided once, not a law: a code comment, an
  `AGENTS.md` line, STANDARDS, an ADR, a plan, a spec, a test that only encodes a ruling, a decision in this notebook,
  a suggestion in the hand-over. When one does not make sense for the app he is asking for, it is neither obeyed nor
  worked around in silence. It is overruled and taken back to him: what it said, why it is wrong now, what was done
  or is proposed instead.
- Scaled to the stakes (the previous lead's caution, kept): a stale or plainly wrong ruling is changed and goes on the
  list sent to him; a heavy one (an `AGENTS.md` invariant, a recorded owner decision, an approved board, the
  architecture) is challenged and brought to him before anything is built on the opposite.
- The standing rules he gave directly (section 12) hold until he changes them himself. They can be questioned too,
  by asking him.
- Every builder gets the same stance in its brief: a comment or a doc line is not an instruction; a ruling in the
  way of the better solution is reported to the lead, not obeyed and not broken in silence.
- Comments ("probably", so a policy to shape and confirm): the target is comments that state rules, decisions,
  history or warnings, in every language here. Each such ruling gets a home or an end: an enforced check, a line
  with its reason in the audited instruction files, or deletion. A written ban is itself a rule an agent can ignore,
  so it becomes a check with a red list that only shrinks, as the repository's other checks do. What must stay for
  tools or law is found first (lint and type directives, licence headers, doc comments a generator reads, safety
  notes a linter requires). The sweep is placed where it does not collide with builders' slices. A read-only census
  of the comments was started the same hour.

### What was checked on 23 December (facts, with where they came from)

- HEAD `b5307e9d` on `w33/repass`; the clone is shallow (126 commits). `scripts/setup-hooks.sh` run.
- CI run 49789789990 on HEAD: success. Job times from the API: `lab` 1 h 45 min, `journeys` 26 min (webkit-cpu) and
  24 min (chromium), `ui` 21 min, `e2e` 15 min, `appimage` 12 min, `lab-orbs` 10 to 13 min a shard, `rust` 5 min,
  everything else under 3 min. The run's wall time is the `lab` job.
- Build 19's installers are artifacts of release run 49731238782 (AppImage 189 MB, Arch package 112 MB, NSIS,
  dmg, and the three engine runtimes). None had expired on 23 December.
- The machine: Ubuntu 24.04, 4 cores, 15 GB, Rust 1.97, Node 22, pnpm 10, Python 3.13. Installed by the lead from
  the lists CI uses: the Tauri build libraries, `xvfb`, `xdotool`, `webkit2gtk-driver` (WebKitGTK 2.52.6),
  `ffmpeg`, `shellcheck`, `zstd`, `gir1.2-webkit2-4.1`, `python3-gi`. The cloud environment is the owner's
  Default (no setup script, open network); a `boopis` environment with a setup script is to be proposed to him
  once a build and a real pass have run here.
- The size of what there is (tracked files, `git ls-files | xargs cat | wc -l`): UI 103k lines of TypeScript in
  871 files, host 145k lines of Rust, plugin 62k lines of Python, crates 56k lines of Rust; 8,352 tracked files,
  of which 4,943 are the lab's golden thumbnails (180 x 112 px).
- What agents are told to read: seven `AGENTS.md` files, 230 KB together (`apps/desktop/AGENTS.md` is 146 KB,
  `plugins/boopis/AGENTS.md` 53 KB), `docs/design/v7/REPASS.md` 143 KB, `docs/STANDARDS.md` 21 KB. No `.claude/`.
- Differences from what the hand-over or the docs say: the root `AGENTS.md` routes to `skills/` and
  `vendor/hermes-agent/`, and neither exists on this branch; its invariant 8 still says "the approved v6 design
  system"; the README on this branch has no app screenshots (the `app-*.png` files are only on the notes branch).

### Stream 3: what the model audit found (23 December)

Sources it used: the `claude-api` skill's migration guide and audit guides, the Opus 5.6 post, the engine's public
repository at the pinned tag and at its main branch, the subscription plugin at both pins, models.dev.

- **On the Claude subscription, `opus` and `sonnet` are still 5.5, and an update of Claude Code does not change it.**
  The bundled engine is v0.23.2 (`scripts/build-runtime.sh:54`); it pins the subscription plugin at 0.3.5, whose
  table sends `opus` to `claude-opus-5-5`. boopis's own tables say the same
  (`apps/shared/data/frontier-models.json:18,20`, `model-names.json:6,7`, copied to `plugins/boopis/data/`).
- **No released engine has 5.6 support yet** (v1.0.6 to v1.0.8 read; the engine's main branch of 22 December has
  it, with plugin 0.5.10). So the product's move to 5.6 waits for an engine release, and that release is a jump from
  0.23 to 1.x that needs its own compatibility pass. Its size was not measured.
- **The tables must move with the engine, not before:** changed early, the app says 5.6 while 5.5 runs.
- From plugin 0.5.8 an alias follows the user's installed Claude Code (5.6 needs 2.1.354), so "one alias, one fixed
  id" (`bots/model.rs:180`, `frontier.rs:110`, `model_names.rs:36`, `model-name.ts:126`) stops being true; the CLI
  floors are literals in `claude.rs:111-121`.
- On an API key the default is the literal `claude-opus-5-5` (`setup/providers.rs:75`, and the vendored
  contraprova `interfaces.py:170`; a test holds them equal).
- Already right by reading: Opus 5.6 counts as frontier (floor 5.5), its name is parsed from its id, the council
  ranks by version, and the price list boopis reads has both models.
- Can ship on today's engine: the setup sentence that says "Opus 5.5" as a literal (`providers.rs:810`); two worker
  prompts that say "a stronger tier takes over", false on the default one-tier ladder (`prompt.py:41`,
  `governance/handover.py:43`); three JSON schemas with keywords structured outputs do not support
  (`bots/interview.py:41-64`, the reviewer's and the draft reader's `SCHEMA`); stale lines in `docs/CLI.md:166` and
  `plugin.yaml:58`; effort labels per model. Six prompt rewrites were drafted; the rules reviewer and the tool
  contracts stay as they are.
- The engine's part, never patched here: `schema_enforcement_failed` is not handled in any engine version read,
  main included; the refusal fallback is never requested. Both are requests to the engine's maintainers.
- For the owner: (D1) the API-key default to Opus 5.6, knowing it needs 30-day data retention, with 5.5 as the way
  out; (D2) whether Sonnet 5.6 may run governed work (no score for it here; recommended: no change); (D3) keep the
  floor at Opus 5.5 (recommended); (D4) whether the newer plugin may run `claude update` on his users' machines
  (recommended: off, offered on the card). Nine checks need a real account on his machine.

### Owner decisions given in this session (verbatim, dated)

- **23 December, on the four model questions** (asked as: 1, should the API-key default move to Opus 5.6, which needs
  30-day data retention, with 5.5 as the way out for zero-retention accounts; 2, may Sonnet 5.6 run governed work;
  3, keep the floor at Opus 5.5; 4, may the newer engine plugin run `claude update` on users' machines by itself):
  "1 - yes / 2 - no / 3 - sure / 4 - no, if not updated fall back to the 5.5 version".
  So: the API-key default becomes Opus 5.6; Sonnet 5.6 does not run governed work; the frontier floor stays at Opus
  5.5; boopis never lets the plugin update a person's Claude Code, and a Claude Code too old for 5.6 runs the 5.5
  model (said to the person on the Claude card, with the update offered there).
  The lead's timing for the first: with the engine update, because on engine v0.23.2 a 5.6 model makes each title
  generation cost one rejected request first (the audit's E1) and the engine's static list does not offer 5.6 (E5).
  The vendored contraprova constant is not edited here; the default becomes boopis's own data.

- **23 December, on seven questions** (asked as: 1, film length, 24 s in eight beats or a 15 s cut; 2, keep the
  three lines and November's end card; 3, light theme with one night in dark, and kai, moss, nina and the boopis bot;
  4, his 4 December plan says a screen or state no board covers waits for him, and the lead proposes to build the
  nearest thing from kit parts and the boards, show him in batches, and treat it as undecided until he has seen it;
  5, his open Q-6, retire `design/v6` keeping `brand/`, and the test that compares the app with v6; 6, may the lead
  push the notebook to `notes/parked-work` and host work to `w34/host-foundations`; 7, does he confirm the comment
  ban as a direction):
  "1 - probably more than that. supposed to be a fully fledged trailer thing. saas release video type thing.
  probably 30s+ / 2 - agent has full control. i just want a really good video. / 3 - your call / 4 - didnt quite
  understood this one. again, do your thing. / 5 - yes, should retire v6. we have our new design system already,
  based on grokbot / 6 - do what you must / 7 - sure".
  So: the film is a full release trailer of 30 seconds or more, and its words, look and cast are the lead's to
  decide; v6 is retired (`design/v6` except `brand/`, the parity test, and what else of v6 still ships or is
  checked); the notebook is pushed to `notes/parked-work` and host work may go to `w34/host-foundations`; the
  comment ban is confirmed as a direction. On 4 he did not follow the question, so it is not his approval of a
  wording: the lead's rule stands on his leave of 25 November and "do your thing", and is put to him again only
  through what he sees (uncovered screens are shown to him in batches).

### Comments: the census and the policy (23 December)

The census (read-only; tokenizers validated against tree-sitter, Rust 19,531 of 19,531 comments; a sample of 455
classified, saved as a TSV in the scratch folder):
- 41,335 comment lines in 2,033 of our own files, against 321,882 lines of code; 27,153 separate comments; 25,641
  lines are doc comments, 15,694 ordinary.
- By content (estimates, sampling margin about 3 to 5 points): a rule, decision or history 14.7%; a hazard or
  constraint 14.6%; only what the code does 64.6%; no commented-out code found.
- 2,228 comments cite an authority (the owner, the lead, a date, an ADR, a ledger row, a board), 1,327 of them in
  `ui/src`. Cases where a comment is wrong: `v7/composer/behaviour.ts:7` says the opposite of the code and its
  test; `orb-pose.ts:1` was overtaken by the decision of 4 December; 18 comments cite spec files not at HEAD.
- What tools or law need: about 700 directive, licence, shebang and `--help` comments; 1,848 rustdoc lines that
  feed generated files; `missing_docs = "warn"` (`Cargo.toml:42`, an error under `-D warnings`) demands up to
  11,689 more. Traps: `build-tokens.mjs:47` parses a banner in `tokens.css`; `embed-brand.sh --check` passes when
  its markers are gone.
- Of the 40 most consequential rulings in comments: 19 are held by a test or a red list, 2 contradict what the
  tests hold, 18 have no test found. Three are security rulings to turn into tests: `hermes/cli.rs:112` (no lazy
  plugin installs), `hermes/control.rs:223` (a planted socket), `plugins/boopis/__init__.py:168` (hook order).
- Found through "for now" comments and checked by the lead: `e2e`, `appimage` and `desktop-smoke` carry
  `continue-on-error: true` (`ci.yml:378`, `:490`, `:518`) and `desktop-window` is non-blocking, so none of the four
  can fail a run. Of the last ten `ci.yml` runs on `w33/repass`, one succeeded, one failed, eight were cancelled.

The owner confirmed the ban as a direction ("7 - sure"). **The policy, decided by the lead:**
- Comments are banned in all of our own code, in every language.
- What stays, as an allowlist the check knows: what a tool reads (directives, generated-file headers, markers a
  script parses, shebangs, `--help` text); licence lines; doc comments a generator turns into shipped output;
  `SAFETY:` on an `unsafe` block; and `HAZARD:` notes of one line that state a fact about the platform which the
  code cannot show and no test can hold, with no authority in them, counted, at most three in a file.
- `missing_docs` goes with each area's sweep. STANDARDS section 11 ("comments say why"), section 8 ("public items
  have rustdoc") and section 3 (a comment on each `unwrap` exception) change with it.
- A ruling that lived in a comment gets a home (a test or check, or a line with its reason in the instruction
  files) or an end. The reason for a change goes in the commit message.
- It is a check, not a sentence: `scripts/check-comments.mjs` with a red list per file that only shrinks, in CI's
  `q1` job and the fast pre-push checks. It lands first, so no new comment enters; the sweeps follow area by area,
  each after that area's builders have merged, with the formatters run and jscpd's share-of-lines measure re-based
  (stripping comments alone moves `styles` CSS from 9.58% to 20.95% duplicated).

### What the hand-over did not say: the light pass (found 23 December)

`docs/refactor/` on `w33/repass` holds a plan the owner approved on 4 December ("plan approved, go ahead with phase
1 when ready"): `PLAN.md` (the light pass: goals G1 to G5 for feel, C1 to C6 for code, F1 for features; the order of
sources; "work exists only as rows"; journeys J1 to J16; the contract R1 to R13, each rule with its check; gates Q1 to
Q7; phases P0 to P5), `OWNER.md` (his words of 4 December, verbatim, and his answers to Q-1 to Q-10),
`MOTION-SPEC.md` (38 KB, measured from his reference clips), `LEDGER.md` (the rows: about 45 done, 66 open, 6 in
progress; 62 of them `L-code-*`), `QUESTIONS.md` (Q-6 and Q-11 unanswered), `LOCKS.md` (two feature locks from 4
December, stale), and `baseline/`, `evidence/`, `questions/` (424 files, 19.7 MB, mostly images and clips).
`origin/w35/light` ends on 9 December; its work is in `w33/repass`.

His words there are the same request as 23 December's: "the app needs to feel light, smooth, and performatic. right
now it feels heavy and stuttery"; "a succint, readable codebase, that's organized, has no redundancy"; "divise a plan
that takes all of our own material in consideration and doesn't let a model decide on his own what to actually do."

So the repass is run as the light pass carried to its end, not as a new plan: its journeys, its contract and its
ledger are the base, reconciled with what is true today, and its rulings are challenged where they no longer fit.
One of them is heavy and is with the owner: PLAN section 4 ("a gap becomes a question, and waits"; "no new derived or
lead-decided sources") against his leave of 25 November and his message of 23 December. The lead's proposal to him:
where no board or decision covers what a person sees, build the nearest thing from kit parts, show it to him in
batches, and count it undecided until he has seen it; only heavy matters wait.

### Stream 2: the measured baseline of build 19 (23 December)

Measured on the rig (the extracted AppImage with its bundled engine, Xvfb, no GPU, 1440 x 900, a stand-in model
that answers at once, four cores shared with other agents at a load of 2 to 12). The counts of commands and
restarts carry over to a desktop; the seconds do not. min / median / max:

| What | n | Seconds |
|---|---|---|
| Fresh home to "Let's start" | 3 | 1.1 / 1.3 / 1.5 |
| Relaunch to usable | 4 | 14.0 / 14.3 / 18.3 |
| Relaunch with a connector that cannot connect | 4 | 20.2 / 20.9 / 22.0 |
| Hello | 4 | 20.5 / 23.5 / 33.4 |
| The model page | 4 | 18.4 / 23.3 / 34.7 |
| Build of one bot | 4 | 33.5 / 47.6 / 66.5 |

- **The waits are engine command-line starts, one after another, and engine restarts. Not drawing, not the model.**
  One `hermes config get` costs 0.6 to 0.7 s and the host runs one per key (`setup/ops.rs:173`, `:184`,
  `connectors/ops.rs:386`, `:396`, `bots/mod.rs` `prepare`): 107 engine commands in one first run. Hello: 19
  commands, 19.3 of 22.4 s. A bot's build: 34 commands, 40.0 of 41.5 s. The model page: 16 commands and an engine
  stop and start (11 s).
- **Relaunch (14.4 s typical):** the running engine is stopped because it holds the previous run's token (1.6 s),
  the engine boots (6.7 s), a second `gateway ensure` (0.9 s), then 10 to 12 commands at once that fight for the
  cores (3 to 4 s for what costs 0.7 s alone); the UI's `ready` waits for six reads together
  (`ui/src/host/live-provider.ts:872`). On screen: the same words for 12 to 20 s, then the whole app at once.
- A connector that cannot connect holds every engine start for 8.3 to 9.1 s instead of 1.0 to 1.9 s (the engine
  tries it three times). The one seen was Context7, which the first run itself offers; it failed with "npm: not
  installed" although npm was on the app's PATH.
- A press reacts in 15 to 30 ms (median, press to first drawn change). The jank is one-frame cuts: opening a chat,
  "Done with this", closing Settings (700 px), the Store and the palette. Chromium in CI holds 59 to 60 fps with the
  same jumps, so they are in the code. On `webkit-cpu` in CI, p95 is 57 ms for the tab switch and 36 ms for
  scrolling, with 9 to 40% of frames over 16.7 ms.
- At rest: host and UI 341 to 413 MB PSS (budget 250); the web process uses 16 to 17% of a core with nobody
  touching it (the orbs' drift is the likely reason; not proven by switching it off).
- First paint about 1.3 s after start, after 0.65 s of empty ground; on a fresh home "Getting boopis ready" shows
  for one frame before Hello. `index.html` asks for 34 files, 1,560 KB.
- The bundle: JS 1,955 KB in 69 files, CSS 221 KB, fonts 1,200 KB (each as woff and woff2), source maps 6,433 KB.
- Not measured: `hx` (its benchmarks need a release build), a real GPU or 120 Hz, a real model's time, the
  AppImage's mount, a cold disk. The plugin's import is 13 ms alone; inside the engine's start it is not separated.
- The lead looked at the 30 fps strips (`motion/key-transitions.jpg`): opening a bot's chat replaces the whole
  thread in one frame; "Done with this" removes the card and moves the thread in one frame.
- The tooling is in the scratch folder (`reports/baseline/scripts`, with a README; the old `pkill -f` replaced by
  recorded pids; the missing `probe.js` rewritten). It does not travel: it is to be committed under
  `docs/orchestrator/realpass/` on this branch.

The order the lead takes from it: (1) engine settings without a start per key, which is one fault behind Hello, the
model page, a bot's build and the relaunch page (started as `work/engine-commands`); (2) the relaunch's restart,
which is ADR-0061 and the owner's to decide, with numbers; (3) the area passes for the one-frame cuts; (4) waits
that say how far they are; (5) the connector that holds every start; (6) first paint, rest and memory.

### Stream 2: where the light pass really stands (read by the lead, 23 December)

From `docs/refactor/LEDGER.md` (137 rows, 90 not done):
- Done: P0 (baseline), P1 (the checks: Q1 with red lists, the Q4 journeys in CI in report mode) and P2 (the
  primitives: `flip`, `presence`, `drawer`, `dialogPresence`, `scrollFrame`, the layout scheduler, `morph`, the three
  springs, the selected mark, the progress bar).
- **Not done: P3, the area passes.** The rows that move each area onto the primitives are open: the shell
  (L-shell-1 to 9: the panel toggle, the title pill that jumps, the bot pane's width, the column and composer moving
  by width), the sidebar and tabs (L-sidebar-1 to 3), dialogs and the palette (L-dialogs-1 to 4), the chat (L-chat-2
  to 4), the dock (L-dock-1, L-dock-3: it jumps 156 to 360 px on every mode change), rest (L-idle-1 to 5), motion
  (L-motion-1, 4 to 9, 14), and the red lists themselves (L-code-42 to 53): in Chromium G2 (no snap) and R3 fail on
  13 of 16 journeys, R10 on 11; on `webkit-cpu` G1 (frames) fails on 14.
- So the owner's "smoother" is mostly this: the parts exist and the screens do not use them yet. From 9 to 17
  December the work went to the feature track (the first run and the bots' chat).
- The area passes come with a score already built: each journey's goals on Chromium and WebKitGTK, with red lists
  that only shrink, `journey-ab.mjs` for interleaved before-and-after rounds, MOTION-SPEC for how each transition
  should move, and the boards for how it looks at rest. That is the form the Opus 5.6 post asks for: the whole
  problem, a way to score it, the steps left open.
- Wave 3 is therefore the area passes, one builder per area owning its journeys to the end, primitives and motion
  tokens frozen (a change to one goes through the lead), started as v6's retirement and the baseline land.
- This machine has four cores and was at a load of 9 with five builders and the baseline. Frame goals measured
  under that load mean little, so: structural goals (G2, R3, R4, R9, R10) locally, frames by interleaved A/B, and
  the numbers of record from CI.

### Stream 1, the UI and host half: what the audit found (23 December)

- `apps/desktop/AGENTS.md` (146,510 bytes): of 55 claims checked, 28 true and 27 stale or wrong (the sample leaned
  toward suspect claims). Its lines 210 and 368 still make v6 the design to implement. 57% of it describes code.
  `REPASS.md` (142,818 bytes) is 79% a history table; 6 of 15 claims checked were stale. `docs/kit/RULES.md` and
  `STATE.md` are accurate.
- The v7 `DESIGN-SYSTEM.md` is not on this branch (it is on `origin/w31/design-system-v7`), yet about 110 UI files
  cite it. The lead's decision: it stays off the branch, because November's failure was builders working from a
  written spec; boards and decisions outrank it, and its citations go with the comment pass.
- Comments do not shout (0 with NEVER, IMPORTANT or MUST in the UI and host). They act as rules by recording who
  decided what: "owner" 579 times, a board's name 339, a date 184, finding and ledger ids about 490.
- The proposal, accepted by the lead and being applied on a local branch `work/instructions-ui`:
  `apps/desktop/AGENTS.md` at about 10 KB (boards first, opened as images; green checks prove rules, not looks);
  `docs/design/v7/DECISIONS.md` (about 60 of his UI decisions in one list, sent to him to read once);
  `docs/HOST-NOTES.md` (the host reasons code cannot show); a `board-screen` skill; `REPASS.md`, `V6-LEFT.md`,
  `UI-CONTROLS.md` and `TERMS.md` (folded into `RULES.md`) removed from the tree. A UI builder's required reading
  goes from about 360 KB to about 22 KB.
- Twelve rulings it would overrule. Heavy, for the owner: the voice circle offers set-up and then says talking
  "arrives in a later update" (his words of 26 and 28 November made both halves); the run token in no file costs an
  engine restart at each launch (ADR-0061; the local API already keeps a token in a 0600 file, ADR-0045); a card's
  height is the one thing allowed to animate height, against R1; `pnpm test:parity` compares the app with v6 (Q-6);
  PLAN section 4 (above); the root invariant 8's wording. Light, changed and listed: every step ending with the whole
  suite; token lists typed by hand in kit contracts; two limits for one copy rule (ten words and 12); "if the design
  looks wrong, tell the owner" narrowed to boards and his decisions; decisions quoted in two files.

### Stream 1, the root and setup half: what the audit found (23 December)

Its drafts were tested where they could be: the settings against the published schema and in short real sessions
(21 shell commands refused as meant, Read on `.env` and Edit on the settings refused), the Stop hook (0 when clean,
2 when broken, three tries then a message), the SessionStart hook (a commit then carried the owner's identity and
no trailer), `check.sh` (22 s in a fresh clone with a warm pnpm store, 71 s with a small UI and plugin change), the
verify skill's steps on build 19. The lead checked that those tests pushed nothing.
- **Claude Code was not loading the instructions.** `CLAUDE.md` said "Read `AGENTS.md`" in words; the import is
  `@AGENTS.md`, and a root `CLAUDE.md` stops nested `AGENTS.md` files loading by themselves, so each short area
  guide gets a one-line `CLAUDE.md` beside it. Not verified in a live session: check with `/context` after merging.
- **A fresh cloud clone commits as Claude** until `scripts/setup-hooks.sh` runs. A SessionStart hook now runs it,
  and attribution is off in the settings.
- **`main` and `develop` are unprotected and there are no rulesets;** a pushed `v*` tag publishes a release; the
  token in a cloud session has admin rights. Protection is the owner's to set (asked).
- Stale: two routed guides do not exist (`apps/shared/AGENTS.md`, `skills/AGENTS.md`); invariant 8 names v6;
  STANDARDS has about a dozen false statements (`cargo deny`, generated OpenRPC types, budgets that "fail the
  build"); `.agents/rules/boopis-handoff.md` lacks the field its reader needs.
- Sizes of its files: 105,240 bytes now, about 55,800 after (an estimate except for the two root files; the root
  `AGENTS.md` draft is 4,768 bytes; `plugins/boopis/AGENTS.md` 52,651 to about 22,000).
- The setup it adds: `.claude/settings.json` (97 deny rules for secrets, thrown-away work, force and deleting
  pushes, pushes to `develop` and `main`, tags, releases, pull requests, publishing, `--no-verify`, re-basing a red
  list, `pkill`; Edit refused on the settings, hooks and `check.sh`), `.claude/hooks/on-start.sh` and `on-stop.sh`
  (cloud sessions only; skips while subagents work; re-runs `check.sh` only when the tree changed), the `verify`
  skill, `scripts/check.sh`, `REVIEW.md`.
- Rulings it would overrule, applied by the lead as light or as the owner's own direction of today: the documents
  called "binding" (they record decisions and are checked against the code); "only `ship` writes the workspace"
  (true for Sessions; bots are ungoverned unless Governed is on, ADR-0042); the budgets table that "fails the
  build" (split into measured, with the command, and goals); no new environment variables (the code reads four of
  its own); an ADR for every decision (for what is costly to undo; a replaced one says so at its top); the
  72-character number; the rustdoc and comment rules. Kept as they are: Hermes never patched, fail closed, nothing
  fabricated, the ledger's format, no unsandboxed fallback.
- Later, as its own CI slice: the fast jobs started by pushes to work branches (the reason against it in `ci.yml`
  was Actions minutes, which a public repository is not billed for on standard runners: to confirm), and the lab
  split across machines.

### Stream 2: what the redundancy map found (23 December)

Spot-checked by the lead: `vite.config.ts:22` has `sourcemap: true` for every mode; all nine font packages are still
imported; of 24 board states sampled, 11 have byte-identical goldens in Catalog, Graphite and Typewriter.
- The code is fairly clean: 0.9 to 2.3% copied lines per language, little dead code.
- **CI.** `pnpm lab:check --jobs 2` is 100.8 of the `lab` job's 105.6 minutes. The matrix doubled (1,549 states;
  `ci.yml` still says 720 and "about 40 minutes"). 711 states run in v6's four presets, and the three dark ones now
  draw the same app (688 of 711 goldens identical or nearly). Dropping Graphite and Typewriter is estimated to save
  about 25 minutes; not measured.
- **Shipped.** The installed app carries 6.5 MB of source maps nothing reads (keep them for `--mode e2e`: the
  journeys read them), and about 1.1 MB of fonts v7 never uses (seven of nine packages, and the `.woff` twins).
- **Safe to delete now:** those two presets and their 1,420 goldens; 446 goldens of states that no longer exist;
  `legacy/` (ledger row L-code-7); `docs/PLAN.md`; four unused Rust dependencies. Together 5.2 MB and 1,938 files.
- **Fix first among duplicates:** canonical JSON for consent hashes exists twice by hand
  (`src-tauri/src/store/plan.rs:21`, `crates/boopis-hostops/src/lib.rs:66`).
- **For the owner:** the v6 theme engine still ships and mostly does nothing (the palette's Graphite and Typewriter
  commands change only shadows; a mod's theme card likely does not recolour the app: shown with token files, not in
  the running app); retire `design/v6` except `brand/` (Q-6); move `docs/refactor`'s 19.7 MB of media out; the
  screenshot comparison never fails CI (903 differences in the last run): make it block or drop it; split `lab`
  across machines.

### Stream 4: the film's treatment (23 December)

In the scratch folder (`reports/film/TREATMENT.md`, `storyboard.png`, a 2.5 s pipeline proof). Looked at by the lead.
- **One sentence:** two eyes open, you give them one job, they become a team that does it overnight, and they stop
  once, to ask you. The wordmark's "oo" is the two eyes: they open the film, become the boopis bot, split into kai,
  moss and nina, and end as the word. The amber "needs you" dot appears once and ends as the dot of the "i".
- 24.0 s, eight beats, 120 BPM (a beat is 30 frames); a 15 s cut is described. Light theme, one night in dark. Words
  on screen: the typed line, "It works while you're away.", "It stops to ask.", "Done by morning.", and November's end
  card ("Your AI plans, on one team", "For Linux, and early on Windows").
- From November's notes: he approved the storyboard and the end card, asked for light, for every act revised ("the
  animations above all"), for "100% premium and well made", and for frame-by-frame review by someone other than the
  animator before he sees anything. He rejected double images and a misaligned mention chip.
- The reference corrected: six blur samples show steps at 2.30, 4.70 and 10.80 s; one arena frame jumps in size.
  Ours: shutter 180 degrees, one sample per pixel of travel, 4 to 64, averaged in linear light, discrete changes on
  frame boundaries, every mover listed.
- Product shots come from the kit's real components mounted in a page and baked, not from recordings.
- Measured: 85 ms a frame at 540p, 586 ms at 1080p, 4.29 s at 4K (few frames; the 4K film is estimated at 35 to 103
  minutes, not measured).
- Seven questions are with the owner (length, where it is published, the lines, the end card, light with one night,
  which release, the cast). The animatic was started on the defaults.

### Events

| When (UTC) | Event |
|---|---|
| 23 Dec, 05:53 | Session started on `w33/repass` at `b5307e9d`. Hand-over read; `AGENTS.md`, the architecture, the standards, sections 2 to 5, 9 and 12, both posts and the real-pass README read by the lead. |
| 23 Dec, 06:1x | Wave 1 started, seven agents, all read-only on the repository: the instruction audit in two halves (root and setup; the desktop guide and the builders' rules), a measured baseline of build 19 (launch, waits, frames, memory), the redundancy map, the model audit, the film's pre-production with a pipeline proof, and the remote-branch inventory (Sonnet). |
| 23 Dec, 06:0x | Read by the lead while wave 1 ran. CI: a push starts it only on `develop` and `main`; work branches run it by dispatch, and a dispatch on the same ref cancels the run in progress (`ci.yml` lines 4 to 30). The `lab` job's own comment says "about 40 minutes at two at a time"; the run of 16 December took 1 h 45 min. `w34/host-foundations` ends on 4 December and is behind `w33/repass`, so all work goes to `w33/repass` for now. The parked copy patch still applies to HEAD (`git apply --check`). `cargo fetch --locked` works here (1.1 GB). |
| 23 Dec, 06:0x | The film's reference, looked at by the lead on contact sheets (every 0.25 s): 3840 x 2160, 60 fps, 12.5 s, 750 frames. Seven beats: a macro open on one object, a headline with the object fanned, a pointer acting on a believable card, the press becoming a full-colour wipe and a tick, the tick becoming a counted field of dots, a burst into the pay-off line, and a diagonal wipe to the wordmark at rest. Every cut is a hand-off of one object, colour or motion. The boopis wordmark's two "o"s are solid rounded shapes, which is the natural home for two bots at the end. |
| 23 Dec, 06:07 | A message from the previous lead's session, queued at 05:57: the owner's follow-up on rulings and on comments (recorded above as relayed). The wave 1 instruction auditors were told to add the rulings they think are wrong, not only the stale ones. A comment census (read-only) was started. The comment policy goes to the owner for his word before any sweep. |
| 23 Dec, 06:1x | The branch inventory came back (Sonnet; read-only API calls; spot-checked by the lead on four branches and the tips). 150 remote branches. 104 are fully contained in `develop` or `main` (ahead 0), last commits 19 to 22 November. 11 more from late November (`w29/*`) are also ahead 0. 5 are not contained and older than 23 November: `w10/smoke-fix` 1 ahead, `w23/windows-installer-proof` 1, `w24/lab-first-run-shots` 1, `w24/store-windows` 1, `w27/trailer` 4. The API shows no pull request ever. `develop` is `5b9b9a0e` (the same tip as `w29/integrate`), `main` is one commit ahead of it. 11 releases, v0.1.0 to v0.1.10, all prereleases, 19 to 23 November. Deleting is the owner's decision: 115 candidates that lose nothing, 5 to look at first. |
| 23 Dec, 06:2x | The model audit came back (read-only; eleven of its citations re-read by the lead, all true). See "Stream 3" below. |
| 23 Dec, 06:3x | Three reports checked and recorded above (the UI instruction audit, the redundancy map, the film's treatment). The owner answered the four model questions (above). Started: the film's animatic (the same agent, with the lead's notes; a fresh reviewer before the lead sees it) and the UI and host instruction rewrite on `work/instructions-ui`. Still running: the root and setup half of the instruction audit, the baseline, the comment census. Sent to the owner: the storyboard and the decisions list to read once. |
| 23 Dec, 06:2x | The owner answered seven questions (recorded under "Owner decisions given in this session"). The UI and host instruction rewrite came back on `work/instructions-ui` (12 commits; `apps/desktop/AGENTS.md` 146,510 to 9,952 bytes; `REPASS.md`, `V6-LEFT.md`, `UI-CONTROLS.md`, `UI-LAB-FINDINGS.md` and `TERMS.md` gone; checked by the lead: identity, no attribution lines, the plan's section 4 untouched, `check-structure` exits 0). Its own correction: the first decisions list had missed seven rules of the old guide; they were added. Open from it: `docs/refactor/PLAN.md` section 3 ranks the kit above the boards while the new guide ranks the latest board first. Gates on HEAD so far, in this machine: commit identity, `sync-shared-data --check`, `check-structure`, knip (252 and 66 on the red list), jscpd (2 over 3%) and vulture (53) all exit 0; vulture 2.16 had to be installed. A low-priority build of the host's tests and clippy is running into a shared target folder. |
| 23 Dec, 06:3x | The comment census came back and the policy was decided (above). Started on local branches, each in its own worktree: `work/retire-v6` (v6 out of the app, the lab, CI and the repository, and the desktop build's source maps), `work/models` (what can ship on today's engine, and the groundwork for the switch), `work/comments-check` (the checker, wired, with the four CI jobs made able to fail). The film's agent was redirected to a trailer of 34 to 38 s with a product movement in the middle. All builders were told to write no new comments. Shared `CARGO_TARGET_DIR` in the scratch folder for every builder. |
| 23 Dec, 06:4x | The setup half of the instruction audit came back and is being applied on `work/instructions-setup`, on top of `work/instructions-ui`. The film's second storyboard (34.0 s, nine beats, each picture a frame of the working film) was looked at and accepted with three notes: the night as an eyelid closing over the frame, a bot made in the New bot popup, the room, the record counted to 17, "On the plans you already pay for." Gates on HEAD here: `tsc`, `copy:check`, `tokens:check`, `static-scan`, `cargo fmt` and clippy on the workspace exit 0; the host's tests are running. The pinned Playwright (1.63.0) launches the browser this machine has. The environment's setup script was run whole from the parent folder (8 s when all is present). |
| 23 Dec, 06:4x | The comment checker came back on `work/comments-check` (3 commits; verified by the lead: 94 tests pass, it runs in 4 s, exits 2 when it cannot load its tokenizer, and the four CI jobs can now fail a run). Its red list: 38,370 banned lines in 1,976 of 2,047 files. Thin spots it named: a swap of one comment for another in a file passes (counts); 29 kept rustdoc comments cite an authority; three `HAZARD:` notes a file may be too few in `hx-sandbox`. Integrated on a local branch `integration` (its own worktree): the checker, the 12 commits of the UI and host instruction rewrite, and the lead's commit recording the owner's answers of today in `docs/refactor/` (Q-6 answered; a gap no longer waits; where the kit and a screen's latest board disagree the kit is fixed to the board). Rust gates on HEAD: `cargo fmt` and clippy exit 0; the host's tests 1,577 passed and 3 failed for a missing `ssh-keygen`; with `openssh-client` installed all three pass (added to the setup script, with `openssh-server`); `boopis-hostops` 28 passed. The full vitest and smoke runs on HEAD are in progress. |
| 23 Dec, 06:5x | The baseline came back (above) and wave 1 is complete. On HEAD in this machine the full vitest suite passes (319 files, 3,598 tests, 289 s under load). `work/engine-commands` started. |
| 23 Dec, 06:52 | **Pushed to `w33/repass`: `b5307e9d..2b34200e`, 29 commits**, every one the owner's (`check-commit-identity.sh` exit 0). In it: the comment checker with its red list and tests, wired into CI's `q1`; `e2e`, `appimage`, `desktop-smoke` and `desktop-window` able to fail a run; `embed-brand.sh --check` failing closed; the UI and host instruction rewrite (12 commits); the root and setup half (12 commits: root `AGENTS.md` at 5,649 bytes loaded through `CLAUDE.md`'s import, `plugins/boopis/AGENTS.md` 52,651 to 7,734 with `docs/PLUGIN-NOTES.md`, STANDARDS and ARCHITECTURE corrected, `.claude/settings.json` with 117 deny rules, the start and stop hooks, the `verify` and `board-screen` skills, `scripts/check.sh`, `REVIEW.md`, size limits for the two guides read most); and the lead's two commits in `docs/refactor/` (the owner's answers of 23 December; C5 and R13 follow the comment ban). Before the push, on the integrated tree: `bash scripts/check.sh` passed all 20 steps in 61 s; no Rust and no application Python changed, so HEAD's Rust gates stand. CI run 51270063034 dispatched on `2b34200e` (with `desktop_image`). What agents must read fell from 230 KB of `AGENTS.md` files plus 143 KB of `REPASS.md` to about 35 KB of guides, with the reasons code cannot show in `docs/HOST-NOTES.md` and `docs/PLUGIN-NOTES.md`. Not yet confirmed in a live session: that the root `AGENTS.md` and the nested guides load (check with `/context` in a fresh session on this branch). |
| 23 Dec, 07:4x | The owner approved the cloud environment: `boopis` (`env_01PAM5scZ6Uj1nGLUYfhHF7K`, personal, limited network with package managers, setup script: the apt packages CI uses plus `openssh-client` and `openssh-server`, `vulture==2.16`, `pnpm install` and `cargo fetch`). This session stays on the Default; later sessions and any sibling sessions use the new one. |
| 23 Dec, 07:4x | Gates on HEAD (`b5307e9d`) reproduced in full on this machine: vitest 319 files and 3,598 tests; smoke 561 of 561 with no console errors (841 s under load); Rust and the light checks as recorded earlier. CI run 51270063034 on `2b34200e`: every job but `lab` has succeeded, among them `q1` with the comment check and the four jobs that can now fail a run (`e2e`, `appimage`, `desktop-smoke`, `desktop-window`); `lab` was still running at 07:49. |
| 23 Dec, 07:4x | `work/models` came back (8 commits): the Claude models and Claude Code floors as data (`apps/shared/data/claude-models.json`, with an empty slot for the 2.1.354 floor), an alias accepted as any model of its line from the listed version up (host and `governance/roster.py`, which the audit had missed), `DISABLE_AUTOUPDATER=1` on every engine process and on the two sign-in commands, the unsupported schema keywords removed from four schemas, five of the six prompt drafts, the stale doc lines. Left out by it: draft 3 (needs measuring), the effort labels, the UI half of the alias change (it would mislabel Opus 5.6 today and needs code on switch day). `switch-5-6.diff` beside its report edits three data files for the day an engine release has 5.6; with it applied four Rust, three plugin and one UI test need updating (named in the report). Cherry-picked onto the local `integration` branch with no conflict; the comment red list lowered by the lead (five files lost comments); `check.sh` passes except that the changed-UI tests hit its 60 s cap, so the full vitest, clippy and the host's tests are running on the integrated tree before the push. Not run anywhere yet: `tests/e2e` with the changed starter-team message (CI's `e2e` will). |
| 23 Dec, 07:4x | The film's animatic exists: 34.0 s, 2,040 frames at 960 x 540, nine beats, a scratch score at -14.0 LUFS that nobody has listened to. Watched by the lead on the contact sheets. It reads without sound. Weak, in the lead's eyes: the room (7.5 to 12.5 s) is still; the approval card is small in the frame for the film's most important moment; the record's chain is a blur of blocks; frame 0 (one eye half open, one a slit) may read as an error. A fresh reviewer that never saw the work was started with the makers' brief and the lead's questions. The owner is shown the film when a 1080p cut with the real kit parts has passed that review, not the animatic. |
| 23 Dec, 07:5x | The first area pass started on `work/pass-chat`: the conversation (a bot's chat, a room, a session's thread), scored by journeys J3, J5 and J16 on Chromium and WebKitGTK, MOTION-SPEC, the boards at rest, and 30 fps strips. Shared motion parts and tokens are frozen for area builders. Still running: `work/retire-v6`, `work/engine-commands`. |
| 23 Dec, 07:5x | The fresh review of the film's animatic: "not ready for the owner". Checked by the lead on its crops and true: stepped blur on every fast move (the sent line at 9.10 s is a stack of letter copies, the double image he rejected in November); three hand-offs with wreckage (a bot over text, one text fading through another); the approval small and still; the record's strip unreadable and its count unlabelled; frame 0 reads as an error; the amber dot lost for 117 frames. To keep: the unbroken chain, the eyes becoming the "oo", the night as an eyelid, the three large night rows, the halt and "They stop to ask.", the happy eyes. The lead's decisions for round 2, sent to the animator: samples at most a pixel of travel apart and a shorter shutter for text and eyes; nothing crosses text and no text fades through text; the approval pushed in to about 85% of the frame through the one-second hold, with the kit's real hold button (not recoloured; if its fill cannot be read that is a fault to fix in the app); the room cut to about 3.6 s; the record stepped through readable links with a labelled count; frame 0 a sleepy face; the subject at least 60% of the frame; one soft shadow layer and a faint glow at night; "On the AI plans you already pay for."; the dot amber on the "i" for about 0.4 s, then ink; the night's rows and the record's links as the kit's real baked parts; the review cut at 1080p; then a second and last fresh review as a blind old-and-new comparison. |
| 23 Dec, 07:5x | The project's deny rules are live in this session since the main tree was fast-forwarded to `2b34200e` (the harness now lists them and has stopped asking for attribution lines). On the integrated tree with the model changes, the full vitest passes (319 files, 3,601 tests); clippy and the host's tests are running. The machine reached a load of 18 on four cores with five builders, a reviewer and the gates; the owner has been asked about separate cloud sessions with their own `w36/<area>` branches. |
| 23 Dec, 07:59 | **Pushed to `w33/repass`: `2b34200e..050ece5f`, 9 commits** (the eight model commits and the lowered comment red list), identity check exit 0. On the integrated tree before the push: `check.sh` passed (its changed-UI step ran out of its 60 s and is covered by the full suite), vitest 319 files and 3,601 tests, clippy on the workspace, the host's tests 1,588 passed and 1 ignored, `hx-proto` 29, `boopis-hostops` 28. Not run before the push: `tests/e2e` (the starter-team message changed in it) and the smoke suite; both run in CI, which is dispatched when the lab of run 51270063034 ends or when v6's retirement lands, whichever is first, so that run's lab is not cancelled for nothing. For switch day (an engine release with 5.6): apply `switch-5-6.diff` from the models report (three data files and their copies), update the eight tests it names, do the UI half of the alias change, add the plain message for accounts with zero data retention, and run the nine checks on the owner's machine. The diff and the report are in the scratch folder and are to be committed with the real-pass tooling. |
| 23 Dec, 08:39 | CI run 51270063034 on `2b34200e` finished: every job succeeded, `lab` included (1 h 47 min). The first push is green in CI. |
| 23 Dec, 09:02 | CI run 51293110964 dispatched on `050ece5f` (the model changes; with `desktop_image`). It covers what was not run before that push: `tests/e2e` with the changed starter-team message and the smoke suite. |
| 23 Dec, 09:0x | **The film's second cut came back:** `reports/film/cut2/cut2-1080.mp4`, 34.000 s, 2,040 frames, 1920 x 1080, 60 fps, with sound, and `FIXES.md` answering each of the first review's findings. The cause of the stepped blur was the canvas rounding pictures, clips and text to whole pixels, not too few samples; everything is now drawn between pixels with samples at most a pixel apart and a soft shutter. Looked at by the lead on all six contact sheets and four hand-off strips: no double image seen, the approval fills the frame (the card about 87% of the width through the hold), the record is a list of the app's real parts counted to "17 steps". Measured by the lead: every frame of the mp4 against the rendered PNG of the same number, lowest 35.8 dB, no mismatch at the two re-rendered joins (8.03 to 10.03 s and 21.03 to 23.03 s). Weak, in the lead's eyes: the first 0.7 s is two black shapes filling the frame; 22.0 to 22.25 s is a small receipt on white; the record's list is small in the left sixth of the frame; the hold's fill is hard to see. The sound has been measured (-14.0 LUFS, peak -1.8 dBFS) and heard by nobody: only the owner can judge it. The second and last fresh review started as a blind comparison in `reports/film/review2/` (40 pairs with the key and the makers' notes kept out of the reviewer's folder). The master is to be encoded once from the frames, not joined. |
| 23 Dec, 09:0x | **From the film, for the app** (checked by the lead in the code): the hold's fill is `currentColor` at `opacity: .16` (`components/v7/button/button.css:39`), which the animator measured at 1.64 : 1 against the button in light and worked out at 1.40 : 1 in dark; 3 : 1 needs about .34 in light and .47 in dark (the lead's arithmetic, not yet rendered). No board draws the hold in progress (`COVERAGE.md`: the ask card is "not compared with a board"), so a stronger fill is built from kit parts and shown to the owner, after the chat pass lands. A long rule is cut off in the approval card (the shipped publishing rule does not fit): for the conversation follow-up. A finished tool row has no mark, its name only stops sweeping: a question for the owner, not a fault. The small tilted bots in mentions and receipts are the rest pose of `ORBS.md` section 23, by design; the film shows them upright because they are awake there. |
| 23 Dec, 09:0x | Seen in the builders' worktrees (not yet reported): `work/retire-v6` 11 commits and `work/engine-commands` 9 commits (34 files, +1,774 and -229 from its base), both based on `b5307e9d`, so their guide edits meet the rewritten guides at integration; `work/pass-chat` 20 files in progress on `2b34200e`. The engine-commands change reads the bundled engine's `config.yaml` in the host and writes settings through the running gateway's `PUT /api/config` with a single-use ticket, falling back to the engine's command line: it gets a separate security review before it is merged. |
| 23 Dec, 09:0x | `work/rest` started (Opus, medium): goal G4 of the plan, "nothing runs while nothing changes". The orbs keep their drift at rest (the owner's Q-2 of 4 December, in L-idle-3), so the job is everything else, the drift's cost with no visible change, the host's wake-ups, CPU seconds measured (L-code-28) and where the 341 to 413 MB go. Options that need a visible change go to the owner with their saving, not into the code. |
| 23 Dec, 09:1x | **`work/engine-commands` came back** (9 commits on `b5307e9d`, 34 files, +1,774 and -229): one first run with a relaunch starts 11 engine commands instead of 137 to 139. Medians of three alternated runs at a load of 10 to 16: Hello 40.8 to 16.4 s, the model page 32.6 to 18.8 s (4.6 s when the person reads for 12 s first), one bot's build 66.8 to 7.3 s, relaunch 23.4 to 14.9 s. How: the host parses the bundled engine's `config.yaml` (never writes it); writes go together through `PUT /api/config` on the running gateway with a single-use ticket from the control socket, each read back from the file, anything else through the command line as before; the engine starts once while the model question is read. It found and fixed a UI race the speed exposed (a built bot missing from the sidebar until relaunch, `onboarding/bots.ts`). Its own least sure: the list of settings that skip the restart. |
| 23 Dec, 09:1x | **Independent security review of that change** (a fresh agent given the code and the engine's source, not the builder's conclusions; `reports/engine-commands/REVIEW.md`): not safe to merge as is. **M1** (checked by the lead in the code, true): the remembered toolset answer is a file, `<root>/boopis/toolsets-answer.json`, that a bot can write and the write guard does not list; `give_known_answer` hands every key in it to the settings writer, which also admits `approvals`, `security`, `providers`, `plugins.entries` and `secrets`, so a bot could plant settings in every later new bot. **M2**: the restart is skipped by comparing `config.yaml` and `.env` only, so a saved secret, a finished sign-in or a changed child environment is missed (the ChatGPT first run can end with no model and a false sentence about the person's plan). Should fix: `hx_path` is cached as missing for 30 s after an early start (a session made then has no `pack`, `ship`, `dispatch` or `exec`); the host reads YAML 1.2 where the engine reads 1.1 (`off`, `010`, `1:30` and seven more cases); the key of "identical inputs" misses xAI credentials, `context.engine` and plugin contents; the early-start record is not tied to an engine instance; no test meets the real engine's route. Notes: admission passes when there is no channel or no pid; the mask is narrower than the engine's. Found sound: the read-back with fallback, an unreadable file as an error, loopback only with no proxy and no redirects, no credential or ticket in any log. The lead's decisions, sent to the builder: the answer lives in memory for one run and is validated key by key; a restart is skipped only when every reason for it is a `READ_WHEN_USED` write of this run; all five should-fixes and the admission note in the same pass; reading the engine's documented file and writing through its desktop app's route is accepted with the read-back and fallback once the YAML and end-to-end tests are in; the reuse of a toolset answer is accepted only in the narrowed form, and dropped if its key cannot be made complete. Then a rebase onto `integration`, and the reviewer re-checks. |
| 23 Dec, 09:1x | **The film's second and last fresh review** (`reports/film/review2/out/FINDINGS.md`; the pair answers were written before anything else was opened): scored against the hidden key, the new cut was preferred in 35 of 40 pairs, the old in 4 (all in the night, where the first cut's spinner and tick said "finished" and the new plain dots do not), neither in 1. Verdict all the same: not ready. Checked by the lead on its crops and true: the ink that turns the typed line into a bubble has four stepped grey copies at its edge and doubled letters under it (8.25 to 8.33 s, f495 to f500), the November fault; the New bot panel's shadow is cut as a box (pale square corners, 4.4 to 6.6 s); "Read links" and "Read sizes" start at 15.25 s and are not among the 17 rows under "Every step is on the record." Also: the amber dot sits beside green "Allowed once" and marks the last row, so publishing reads as still waiting; kai's answer stands under half a second; the dot smears away in two fast moves; the number, "steps" and the headline sit on three axes. Its one sentence for a stranger: "an app where you make little bots that do your software work overnight, and they ask you before they publish anything." Round 3 sent to the animator with thirteen decisions, a request for the wordmark's source (it must be the brand's drawing), two poster stills (frame 0 is not a thumbnail) and one master encode. After it the lead checks each fix on 1:1 crops and with the reviewer's own scripts; there is no third fresh review. The claims were checked by the lead: the app's own first run says "Use a plan you already pay for" and lists four plans (`onboarding/setup.ts:359`, `model.ts:96`). |
| 23 Dec, 09:22 | **Pushed to `w33/repass`: `050ece5f..c2d1bea7`, 12 commits** (v6's retirement, ten commits cherry-picked from `work/retire-v6`, and the lead's two: the guides corrected for the removed folders, the comment red list lowered to 37,783 lines in 1,964 of 2,051 files). Conflicts met and resolved by the lead: `packaging/AGENTS.md` (the rewritten guide kept, one line added on where the logo and icons live now); `components/README.md` (the v6 sentence dropped); `tests/lab/findings.mjs` (deleted with its two mentions in `docs/UI-LAB.md`: nothing ran it); `docs/UI-COMPONENTS.md` (the rewritten head kept); the commit that only edited the deleted `REPASS.md` skipped. On the integrated tree before the push: `tsc`, vitest 319 files and 3,602 tests, `check.sh` (its changed-UI step ran out of its 60 s, covered by the full suite), structure, knip, jscpd, vulture, the comment check, `hx-pack`'s tests and clippy, the brand scripts' `--check`, identity. The builder's own evidence: the desktop build 10,050,753 bytes in 218 files to 2,304,839 in 80 (maps 6.59 MB to 0, fonts 1,229 kB to 97 kB); the repository 8,352 files to 6,324; lab pairs 4,520 to 3,098; 32 screens in both themes compared pixel by pixel with the base, 46 of 64 identical and the rest within the renderer's own noise; the full smoke 556 of 556 on its branch. CI: on `050ece5f` the `ui`, `e2e`, `appimage` and `desktop-smoke` jobs succeeded before run 51296970153 was dispatched on `c2d1bea7` (which cancels the older run's lab and journeys). **For the owner, from that work:** a mod's theme card tells the person "The whole app shows its surfaces, text and accent now" and colours nothing (before and after): connect it to v7 or remove it; a store tile's letters are drawn in a synthetic bold until a v7 island has loaded Geist Mono 600 (old behaviour, kept; a one-line fix). Not checked by it: the full lab, the orb checks, WebKitGTK and a built installer with woff2-only fonts. |
| 23 Dec, 09:2x | `work/pass-shell` started (Opus, medium): the shell and the sidebar on journeys J2, J6, J7 and J14, ledger rows L-shell-1 to 9, L-sidebar-1 to 3 and L-idle-2. The builders still at work were told of the merge (`preset` is `theme` in lab and smoke code) and to rebase onto `integration` before their final checks. |
| 23 Dec, 09:3x | **The hold's fill, in the kit** (the lead's commit `96b675ed` on `integration`, not yet pushed): the sweep was the label's ink at 16%, measured in the lab's render at 1.40 to 1 (dark) and 1.64 to 1 (light) against the button. It is now set by two tokens, `--hold-a` on a surface of the theme and `--hold-a-on` on the selected fill (dark .35 and .47, light .47 and .36): 3.0 to 3.3 to 1 against the button with the label at 5.0 to 5.6 to 1 over it, at rest; under a pointer's hover in light the label falls to about 4.1 to 1 for the second of the hold, because 3 to 1 and 4.5 to 1 cannot both be had between #333 and #fcfcfc. The button, the chip and the ask card's tests pass (450), the contract lists the tokens. It is a proposal until the owner has seen it: `reports/hold-fill/sheet.png`. Found on the way: the `kit/button` goldens were 44 px shorter than what the lab draws already on `b5307e9d`, so the screenshot comparison says nothing about these states; the wholesale re-take belongs to the lab and CI slice. The film's approval card is baked from this commit. |
| 23 Dec, 09:3x | Left on the machine by builders whose clean-up command the deny rules refused (they stopped and reported, as the rules ask): the worktrees `wt/engine-commands-base` and `wt/retire-v6-base` (both detached at `b5307e9d`, unchanged) and 8.1 GB of test homes in `scratchpad/ec`. Not removed by the lead either. |
| 23 Dec, 09:43 | **Pushed to `w33/repass`: `c2d1bea7..22954eba`, 3 commits by the lead**: the hold's fill (`96b675ed`, a proposal until the owner has seen it; the sheet was sent to him), one canonical JSON for consent hashes (`076e88b2`: `store::plan::canonical` was a byte-for-byte copy of `boopis_hostops::canonical`; the store now uses the crate's; the golden vectors pass unchanged, host `store::` tests 120, `boopis-hostops` 28, clippy on both), and the structure list lowered. `check.sh` passes on the pushed tree. CI on `c2d1bea7` so far: `ui` (unit tests and the smoke), `e2e`, `appimage` and `desktop-smoke` succeeded; `lab` and `journeys` were running at 09:44. No CI run has been dispatched on `22954eba` yet, so as not to cancel that lab: it is the first measurement of the lab's length with two themes. |
| 23 Dec, 09:40 | Checked by the lead, because the retirement's builder could not: the integrated tree's mock-data build in a real WebKitGTK 2.52.6 window under Xvfb (`reports/fontcheck/wk.py`) loads Geist 400 and 500 and Geist Mono 400 and 500 from the woff2 files (the page reports them `loaded`; text measures 220.5 px in Geist against 230.0 in the system's sans), and the screenshot shows the session screen drawn as it should be. The fonts that ship as woff2 only work in the engine the app uses on Linux. Not checked: WebView2 and WKWebView. |
| 23 Dec, 09:4x | Queued, with reasons. **Overlays pass** (Settings, Store, keyboard sheet, New bot, palette, menus, tooltips; J8, J9, J10, J13): the brief is written (`briefs/pass-overlays.md`), and it starts when the chat pass returns, to keep four cores from six builders. It also declares Geist Mono 600 and the two italics with the other faces, so a Store tile's letters stop being a synthetic bold until a session has been opened. **A long rule cut off in the approval card**: after the chat pass, which may be in that component. **The parked copy patch** (`parked/copy-pieces.patch`, 35 files): not merged as it is; it meets the files of every area pass, rewrites two pairing lines the owner approved on 11 December and its move dialog differs from the spec. The lead's recommendation: after the passes, redo its mechanical part on the tree as it is then (glued strings made whole sentences, the copy check reading concatenations as the one string a person reads), leave the two pairing lines and the move dialog as approved, and bring "Switch anyway" to the owner as its own decision. **CI and the lab** (fast jobs on a work branch's push, the lab in shards, the goldens re-taken on the runner so the screenshot comparison can block): after the passes, because every trial needs a dispatch that cancels the run in progress. |
| 23 Dec, 10:1x | **The film's third cut came back and was checked by the lead** (`reports/film/cut3/`; the lead's crops and measurements in `reports/film/leadcheck3/`). 34.000 s, 2,040 frames, 1080p60, encoded once from the frames (x264 CRF 12, bt709), sound -14.0 LUFS and -1.8 dBFS true peak (measured again by the lead). Verified at 1:1 or by measurement: the send over f494 to f506 is one run of letters recoloured by an ink with a smooth edge, no copies; the New bot panel's corners are round with the shadow following them; the record at f1580 has 17 rows, each ticked, the night's fourteen jobs in the night's order, the number, "steps" and the line on one axis; after the yes the amber dot leaves the card, leads the count above the number and lands as the full stop of "Every step is on the record"; the hold shows the kit's new fill; the dot has core pixels in every frame from f930 until it turns to ink at f1916 (fewest 191, f1544); no run of identical frames; every large one-frame change is a count or a designed change (the largest, f1479, is 9 becoming 10); the wordmark fitted over the brand's file shares 99.2% of its ink and has its gaps (27, 26, 36, 36, 30 against 27, 26, 35, 36, 30); a frame decoded from the master is within two levels of its PNG. **Not passed:** moss, the square bot, has straight cuts where his far corners should be round whenever he is turned, and he stands so through most of the film and on the first poster (`leadcheck3/moss.png`, `moss2.png`). The animator had flagged it twice as the app's bot engine at a size the app never draws; the lead ruled it a defect for a film and sent a last fix: a pose sweep to find where the corners stay arcs, moss kept inside it at rest, kai and nina checked in the same sweep, the two sound hits that are 30 ms off brought within a frame, the wordmark read from `packaging/brand/logo`, and a `SOURCE.md` listing what is the film's own source (to be committed) and what is the reference's (never). If the engine cuts a turned square's corners at 72 px or more in the app too, that is a fault to report for the app. |
| 23 Dec, 10:12 | CI run 51296970153 on `c2d1bea7`: both journeys jobs and the four orb shards succeeded; `lab` still running (started 09:23). Builders, seen in their worktrees: the engine-settings fixes are rebased onto `22954eba` (13 commits, clean tree); the chat pass 10 commits and the rest pass 5, both rebased onto `c2d1bea7`; the shell pass has 33 files in progress. |
| 23 Dec, 10:40 | **CI run 51296970153 on `c2d1bea7` (v6's retirement) finished: every job succeeded.** The lab took 77 minutes (09:23:13 to 10:40:19) with two themes, against 106 with four. The desktop smoke's screenshot of the packaged app on the runner (WebKitGTK, the real engine, the stand-in model) was opened by the lead: a new bot's interview drawn as it should be, in Geist. |
| 23 Dec, 10:4x | **The engine-settings fixes came back** (`work/engine-commands`, 13 commits on `22954eba`; the version that was reviewed kept as `work/engine-commands-reviewed`). Against `integration`, medians of three alternated runs at a load of 6 to 14: Hello 21.8 to 10.1 s (20 commands to 4), the model page pressed at once 25.1 to 12.8 s (21 or 22 to 1), one bot's build 39.2 to 16.3 s (34 or 35 to 4), a relaunch timed on its own 21.5 to 12.1 s (six each), a whole pass 138 or 139 commands to 15. Neither Hello nor a build meets 8 s on this machine. What it did about the review: the reuse of a remembered toolset answer is removed altogether (three commands a bot again: the app and `boopis team apply` are two processes, so memory could not serve a first run, and the engine adds `x_search` from credentials in the bot's own scope, so the key could not be vouched for); a restart is skipped only when every recorded write is a `READ_WHEN_USED` key and no secret was stored or deleted, the start environment is the same and the engine that answers is the one vouched for (`setup/watched.rs`), with tests for the three cases and SuperGrok, and the same fault found and fixed for four providers' API keys; `hx_path` is written before the early start; the YAML reading is compared scalar by scalar (`hermes/yaml_words.rs`); the early-start record names the engine's instance; two end-to-end tests on the bundled engine pass here. Host tests 1,613 passed and 2 ignored, clippy clean, `check.sh` passes. Not run: Windows, the rest of e2e, a governed session after an early start. **For the lead to decide, sent to the reviewer first:** a host command with no secret channel (`boopis team apply`) proves the engine by its kernel-reported pid having been started with this install's lock folder, instead of falling back to a dozen command-line starts per build. The reviewer is re-checking every finding against the code. The lead tried to drop the pair of commits that added and then removed the reuse; the others do not apply without them, so the history stays as the builder wrote it. |
| 23 Dec, 10:5x | Started `work/ci-lab` (Opus, medium): the lab in four shards with one merged report, a dispatchable job that re-takes the goldens on the runner, and a switch that lets the screenshot comparison fail the job once the goldens come from where they are compared. Reason: with builders landing within the hour, a 77-minute lab is cancelled by the next dispatch before it has seen the work. Work branches stay dispatch-only (the owner's choice, written at the top of `ci.yml`). CI dispatched on `22954eba` for the three small commits. |
| 23 Dec, 10:5x | **The engine change's second review** (`reports/engine-commands/REVIEW-2.md`): safe to merge. Every earlier finding is fixed (M1 and S3 by removal; the YAML check was run against 231,404 generated texts in a Python port and none read differently), except a narrow part of M2b. On the lead's question it advises merging the lock-folder proof for a command with no secret channel: it can be faked only by a program of the same user that also takes over the engine's control socket; such a program sees settings it can already read in `config.yaml`, cannot fake a write because the file is read back, and `boopis team apply` already sends each bot's setup over a link that checks no pid at all; it is weaker than the run token (fixed, not random per run), and any same-user program can read the token from `/proc` too. Limits it sets, adopted by the lead: never for the secret or host-ops channel, and to be looked at again if a credential ever travels this route. New, sent back to the builder as four small fixes before the merge: R1 (a key entered in setup's own form, with its wiring already in the file and the keychain entry gone, writes nothing, and setup says ready on an engine without the key); R2 (an engine that was already running can be vouched for by mistake); R3 (choosing a provider again later restarts the engine, ending running work, even when nothing changes); R4 (the secret count rises before the write, not after). **Decided by the lead:** the toolset reuse stays removed (three commands a bot); the lock-folder proof stands for writing settings and reading boards only. |
| 23 Dec, 10:5x | **The film's fourth cut, checked and sent to the owner.** The square bot's cut corners came from the bot engine drawing a turned body as the outline round its front and back: past 6.2 degrees of head turn straight lines join the two corner arcs, and the film turned him up to about 14. His head now eases toward 5.9 degrees and his eyes, which the engine turns separately, do the looking. The same fault was found in the triangle (a base broken into flat facets when she looked down, plainest through the hold where she is largest) and fixed the same way. Checked by the lead: the animator's acceptance (629 resting frames, longest straight run 2.5 px against 31.2), the lead's own 1:1 crops of eight frames (all corners arcs), the six sheets, the same frame-change and dot measurements as cut 3 (unchanged), four frames decoded from the master against their PNGs, loudness -14.0 LUFS and peak -1.8 dBFS. The two sound hits that were 30 ms off are within 8 ms (the halt was never early: the music covered it, so it now stops 30 ms before the knock). Delivered: `cut4-1080.mp4`, two poster stills, and an archive of the film's own source (1.7 MB, 95 files, no name or machine path in it). **Told to the owner as open:** nobody has heard the sound; the first second has no colour or words; the film never says "desktop app" and has no address; the hold shows the proposed fill; the bots turn less than in the app; 1080p only, a 4K render about two hours. The source is not committed: `notes/parked-work` is a public branch and the film is not approved. **For the app, from this:** the bot engine facets a turned square or triangle; at the app's sizes it is a pixel or two, but the New bot preview and the first run's speaker are larger, so the overlays pass is to look, and a fix belongs upstream in the orb's own repository (ADR-0051: never edited in place). |
| 23 Dec, 11:08 | **Pushed to `w33/repass`: `22954eba..51f110c3`, 7 commits, the idle pass** (`work/rest`, fast-forward). **The idle cost of the installed app was one 13 px boopis logomark** in the header of an answered card, asking for a frame every 16.7 ms; the bots at rest cost nothing visible. Real app (debug hosts of the same tree with and without the change, build 19's engine and home), CPU seconds over 60 s untouched, three interleaved rounds: web process 8.69, 8.11, 7.54 to 2.77, 2.41, 2.68; host 3.01, 2.99, 2.67 to 1.11, 0.91, 1.09 (the host's share was painting those frames; no Rust changed). The mock-data build with 46 orbs at rest: every thread under 0.3 ms a second, where the orb worker used 13 to 15. J15 counts 0 frames, timers and ports in both engines, reports CPU by thread and fails G4 over 10 ms a second (it reads 1.1 in WebKitGTK, 0.4 in Chromium). L-idle-4's "213 ms a second busy with every orb still" was the busy probe measuring itself (`/proc` says 1). How: `components/logo-runtime.ts` wraps the vendored logo's frame method and draws only frames that move it by 1/32 px or more, plus every glance and blink (it warns and steps aside if the logo's internals are not as expected, and its test runs against the real vendored file); the orb worker's clock stops while every orb is at rest and in a hidden window; a card's timer and the mock's run clock tick only while they count. Recordings at rest are identical frame for frame. On the integrated tree before the push: `tsc`, vitest 321 files and 3,615 tests, `check.sh`, identity. **Not reached:** zero in the real app (a visible logo still glances and blinks, about 2.3 s of web main a minute) and memory under 250 MB (344 to 357 MB before, 331 to 371 after; about 165 MB is WebKit, system libraries and the app's own binary, and nothing free was found). **Edited by hand from local runs, to be confirmed by CI's journeys:** `j15 G4` and `j15 R8` taken off both CI baselines. **For the owner:** resting bots are still on screen today and wake under the pointer (his orb3 decision of 23 November, ADR-0051: "a resting bot that never redraws"), while his answer of 4 December and `DECISIONS.md` line 50 say they keep a gentle drift; the lead's brief had assumed the drift and was wrong about the app; drift on every bot would cost about 160 ms a second of web main, 235 of the worker and 50 of the host on this machine. Also his: the mark made `still` in card headers (web main about 2.3 to 0.4 s a minute; a 13 px mark stops blinking), and whether the new session's mark rests after a while. |
| 23 Dec, 12:05 | **Pushed to `w33/repass`: `51f110c3..872e784e`, 24 commits: the engine-settings change (19) and the lab's CI slice (5).** The engine change went through three rounds with an independent reviewer. After the second review's four fixes, a last look at those five commits found one of them too wide (the end of setup compared everything the engine starts on, so choosing the same provider again after making a bot restarted the engine and ended running turns) and a case reopened (an engine whose launch was not noted no longer restarted for a new ChatGPT sign-in). The last commit makes it one rule in both places: with no setting written, restart only when the chosen provider's own secret changed in this run at or after the engine's launch, or changed and the launch is unknown. **Checked by the lead:** the rule read in `setup/watched.rs`; two mutations, each restored by copying the file back and confirmed clean (the key rule switched off: six `setup` tests fail, among them the unknown-launch sign-in and the key with nothing else to write; the end-of-setup restart made wide again: three fail, among them `another_secret_and_a_bots_room_end_no_work_when_the_same_provider_is_chosen_again`). On the integrated tree: clippy on the workspace clean; the host's tests 1,621 passed, 2 ignored (one earlier full run at a load of 24 failed `bots_that_appear_together_share_one_restart`, a test with a 100 ms real-time window in a file this change does not touch; it passed alone three times and in the next full run: to be widened in the next host slice); `boopis-hostops` 28; the plugin's bot tests with `ruamel.yaml`; the onboarding UI tests 193; `check.sh`; identity. The builder's numbers on the code that merged, against `integration`, three alternated runs at a load of 6 to 14: Hello 21.8 to 10.1 s, the model page pressed at once 25.1 to 12.8 s, one bot's build 39.2 to 16.3 s, a relaunch timed on its own 21.5 to 12.1 s; a whole pass 138 or 139 engine commands to 15. Accepted by the lead: the toolset reuse removed (three commands a bot); the lock-folder proof for writing settings and reading boards by a command with no secret channel, never for the secret store or the host-ops channel (written in `docs/HOST-NOTES.md`). Not run anywhere yet: Windows; a governed session after an early start; a real ChatGPT or SuperGrok sign-in. The push touched `secrets/store.rs`, which started the `live-signins` workflow by itself (made-up keys against the real services, no secret used); its Linux probe passed, macOS and Windows were running. |
| 23 Dec, 12:10 | **The lab's CI slice merged in the same push** (`work/ci-lab`): `lab` is a matrix of four shards, each gating its own report; `lab-report` merges them (refusing a missing shard or state), gates the whole, runs the stale-goldens note and keeps the artifact name `lab-report`; `lab-once` runs the six node tests and the two `inline-chips` runs once; `lab-goldens-shards` and `lab-goldens` run only with the dispatch input `lab_goldens` and upload goldens taken on the runner; `LAB_VISUAL_BLOCKING` (`ci.yml`, "0") makes a screenshot difference fail the job once it is "1". Proved locally: every state in exactly one shard for n from 1 to 8; a two-shard run of the dock area merged equals the unsharded run. Read by the lead: the workflow parses, the merged-report job's scripts import only Node's own modules. **CI run 51328769623 dispatched on `872e784e`: the first sharded lab.** To tick there: each shard's log says its shard, the four counts add up, each under 30 minutes, `lab-report` counts the total and gates 0, `lab-once` runs all eight steps, the goldens jobs are skipped. To watch: two `geometry.center` findings the builder saw locally (`shell/notice / long`, `shell/interface-size / session, largest (125%)`), which CI did not have on `c2d1bea7`. Found by it: `bots/new-bot / typical` draws a random name and colour (seed `Math.random` before re-taking goldens); never take goldens with `--quick`. |
| 23 Dec, 12:1x | **`work/pass-shell` came back and is held, not merged** (9 commits on `c2d1bea7`). What it achieved: on J2, J6, J7 and J14 every mover travels on one spring; the largest step at 60 Hz is 27 px where it was 157 to 240 px in one frame; a move turned back at 150 ms continues without a jump; 19 boards at rest are unchanged. Why it is held: (1) **frames got worse where the CPU paints** (WebKitGTK software, three interleaved rounds: share of slow frames J6 62, 70, 56% to 93, 100, 63%; J14 30, 27, 34% to 82, 91, 58%), because the owner's standard motion lasts 592 ms where the old one lasted 300 and the whole window is repainted each frame; the perf README says of that path "This is how the owner runs it", while he installs the Arch package, which uses the system's WebKitGTK and so may be on the GL path where `transform` runs on the compositor (ADR-0025): his Diagnostics report decides, and it has been asked for twice; (2) **the composer's words stretch about 1.2 times at the start of the pane's move**, because `kit.flip` scales content; (3) the builder changed the measuring tools (a frame is read after its paint; "settled" is under 0.02 px a frame, to hide `flip`'s last hop of 0.6 px) and several smoke tests that held old rulings, which need the lead's review; (4) the repository's own harness failed R3 and G2 on every run at a load of 8 to 23. **What it asks of the frozen parts**, to go to one builder who owns them: `drive` moves in its first frame; `flip` can hold content at its size and keep an edge; `flip` ends without a hop; `core/morph` keeps the selected mark's attributes. Next: the chat pass's asks, then one primitives slice, then the shell pass re-applied on top and measured again. |
| 23 Dec, 12:27 | **CI's `e2e` fails on the merged engine change** (run 51328769623 on `872e784e`): `cargo test -p boopis-host --test setup_live bundled`, `first_run_setup_end_to_end_on_the_bundled_runtime`, at `tests/setup_live.rs:513`. The test expects `config` Done after the first step and the three settings readable before the model is chosen; the change writes them with the answer and shows `hx` and `config` as Pending until then (with the details "placed at ..." and "3 settings changed", which the lead asked to be checked against "nothing shown is made up"). The builder had not run this target (it needs the runtime archive) and the lead had not listed it among what was not run. The plugin's end-to-end suite in the same job passed, the two new settings tests included. Sent back to the builder: decide whether test or code is wrong, fix, and run it here on CI's archive and `hx`. Every other job of that run succeeded. |
| 23 Dec, 12:34 | **The lab in four shards works** (same run): 388, 387, 387 and 387 states, 1,549 in all; 1,345, 1,306, 1,169 and 1,112 s; `lab-report` merges 1,549 states and gates 0 blocking failures, 19 v7 findings reported, **633 screenshot differences reported**; `lab-once` ran in under four minutes; the goldens jobs were skipped without their input. Wall-clock about 24 minutes where the single job took 77. The two `geometry.center` findings seen locally did not appear on the runner. |
| 23 Dec, 12:28 | **Pushed to `w33/repass`: `872e784e..a24bfd37`, the first comment sweep** (`work/sweep-scripts`, Sonnet, 7 commits: scripts, `.github`, `packaging`, root). Banned lines in that area 963 in 50 files to 23 in 4; the repository 37,700 to 36,760, with 24 `HAZARD:` notes. Checked by the lead: only comment lines and trailing comments left the hand-edited files (`install.ps1`, `render.ps1`, `render.awk`) and the stripped ones; steps that lost their only description got a `name:`; `packaging/server/setup.sh` changed bytes, so its recorded SHA-256 in `tests/e2e/fixtures/setup_argv.json` was updated and the host's `places::` tests (282) pass against it; `test-brand.sh` (now with an ASCII check for the two PowerShell files, ruling 40) and `embed-brand.sh --check` pass; all six workflows parse; `check.sh` passes. `# Maintainer:` in the PKGBUILD is now an allowed line (the owner's commit identity, as before). **Refused and left alone, to tell the owner:** the automated check blocked a bulk command that reached the protected files and the two checkers, so `.githooks/commit-msg`, `scripts/check-commit-identity.sh`, `scripts/check-q1.mjs` (11 lines) and `scripts/check-structure.mjs` (10 lines) keep their comments; the lead did not sweep them either. Not verified here: `install.sh` and `install.ps1` at run time (`test-install.sh` cannot run on this machine); CI's installer jobs do. Lesson for the next areas: `--strip <folder>` has no exclude, and stripping a file that is embedded or hashed elsewhere breaks a recorded checksum that `check.sh` does not catch. Started at the same time: the plugin's sweep (`work/sweep-plugin`, Opus), where a comment that states a safety rule gets a test first. |
| 23 Dec, 12:3x | **`work/pass-chat` came back and is held too** (17 commits on `c2d1bea7`). What it achieved: over eight scenarios, parts that popped in, were cut out or stepped in opacity went from 139 to 2 in both engines; one-frame steps in Chromium 20 to 0; boards at rest unchanged; no measuring tool and no existing assertion changed. Why no red-list entry comes off: J3's column passes and only the shell's title pill is left; J5 and J16 follow `.bt-col`'s layout box, which grows in one frame with every message whatever moves on screen. Cost on `webkit-cpu`, five interleaved rounds: J3's p95 20 to 50 ms (a switch that painted one frame now paints about twenty, each with the sidebar's orbs). **Why it is held, seen by the lead on its strip (`strips/after/webkit-x3-0.jpg`, 102 to 269 ms): opening a work log shows its lines through the blocks still sliding over them, two texts over each other for about 0.15 s.** Also for the owner: a switch is out, then in, about a third of a second, with the first visible change at about 86 ms; messages fade in where his reference shows them whole in one frame (MOTION-SPEC 3.1; his own words ask that everything transitions); a session opens at its top or its end by accident (kept). Its asks of the frozen parts: the start in the second frame; a 100 ms frame swallows most of a spring; `flip` works from the centre; `presence`'s scale is dear; `core/morph` replaces an orb. |
| 23 Dec, 12:4x | **Started `work/motion-parts`** (Opus, medium), the one builder who owns the shared motion parts: A, seven faults each with a test (first-frame start; a slow frame must not swallow the motion; `flip` with an anchor and content held at its size; a clean end and no invisible tail; a disclosure that never shows its words through what is still sliding; a cheap `presence`; `core/morph` keeping the selected mark and patching a lone orb in place); B, **motion that fits how the window is painted**: on the CPU path a layout move is the short dip the kit already uses for reduced motion, on the GL path the owner's standard motion, the kit told by the host at boot and failing to the cheap side, Diagnostics saying which and why, a variable to force either so the owner can compare; C, the measuring tools made once (the sampler after paint; J5 and J16 following what is visible). The two passes' builders re-apply on top. The lead's reasoning for B: every number taken today is from the CPU path, the perf README says the owner runs it, he installs the Arch package which may put him on GL, and his Diagnostics report has not come; a rule that is right on both paths does not need it. Also started with the machine quiet: **the recorded full pass** of the packaged app from CI's build of `872e784e` (Opus), with timings beside build 19's. CI run 51333535334 dispatched on `a24bfd37` with `lab_goldens`, to take the goldens on the runner. |
| 23 Dec, 13:00 | **Pushed `a24bfd37..78934c4d`: the e2e fix for the engine change** (`work/engine-e2e`, one commit). The builder's ruling, checked by the lead in the diff: the test was wrong about the order (on the bundled engine the three settings go in with the model answer, and "pending" until then is true) and the code was wrong in one line (the waiting `config` step said "3 settings changed" before anything was written; it says "3 settings to change" until they are, which a unit test now holds). `hx` keeps "placed at ..." because the file is there. The integration test now walks: before the answer nothing in place and no receipt; after the model answer all three in place, `config` and `hx` Done, the early engine there; after the key the engine launched again, after the key was stored, vouched for; setup again, no restart. Its keychain counts changes as the app's does (`tests/setup_live/keychain.rs`). Run by the builder on CI's own archive and `hx` (artifacts of run 51328769623): passes. **Found on the way, not from this work and not run by CI:** `connectors_live::a_key_reaches_the_server_through_the_keychain_and_hermes_secret_source_and_never_a_file` fails at line 435 ("could not tell whether a turn is running" where it expects "No session has a turn running"), also on `22954eba`. It goes to the connectors slice. The lead's own miss: "merged safely" was said of the engine change before CI's `e2e` had run on it. |
| 23 Dec, 13:05 | **The first goldens run found a real fault in the lab** (run 51333535334, `lab-goldens`): `kit/menu`'s three states "palette /", "palette @" and "palette $" all became the golden name `palette`, so two of them had always been compared with the third's picture, and the merge of the four shards rightly refused. Fixed by the lead (`12a00fec`): the states are named for what they list, the rule that makes a golden's name lives in `tests/lab/shard.mjs` and is used by the check and by a new test that no two states of a story share a name (1 collision of 1,549 before, 0 now). Then `d74bc0ec`: **`lab:check` seeds `Math.random`** with the orb lab's seed, from one place (`tests/lab/seed.mjs`); two runs of `bots/new-bot` after it: 0 pixels over the threshold in 30 screenshots (the report had measured 17 of 77 for `typical`). Pushed `78934c4d..d74bc0ec` and dispatched run 51340744800 with `lab_goldens`. |
| 23 Dec, 13:12 | **CI on `a24bfd37`, before the new dispatch cancelled it:** installer (Linux and Windows), desktop-window (both), appimage, desktop-smoke, lab (four shards) and lab-report green, **journeys green in both engines**, which confirms the rest pass's removal of `j15 G4` and `R8` from the red lists; `e2e` red (the test above, fixed in `78934c4d`); `ui` was cancelled in its WebKitGTK step after `playwright install-deps` alone took 1,031 s on the runner (the tests and the smoke had passed in their usual time). `live-signins` on `a24bfd37`: Linux and Windows passed; the macOS job was cancelled after 15 minutes with no step run, so the run reads failed; on `872e784e` all three had passed. |
