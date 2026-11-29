# Orchestrator's memory: the v7 rebuild of boopis

This file is the lead's notebook (the owner: "keep updating that file every time something happens"; the owner does
not need to be sent it). The lead reads it at the start of every working turn and after every context summary, and
writes in it every time something happens: a decision, a report, a finding, a change of plan. Builders read `docs/design/v7/REPASS.md` on `w33/repass` (their rules);
this file holds the wider picture: the goal, what went wrong, the plan, the guards and the current state.

Last updated: 25 November 2026.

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
