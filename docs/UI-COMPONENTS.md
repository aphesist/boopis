# UI components: the kit's registry

Every UI pattern that more than one place draws is one component of the kit, `@boopis/ui` (`apps/desktop/ui/src/components/`). This is the
list: each component, its story and what it is for. Its rules, the words it may show included, are `docs/kit/RULES.md`; the live catalogue is
the UI lab (`docs/UI-LAB.md`). `kit.guard.test.ts` fails on a second copy of one.

## The v7 kit (DESIGN-SYSTEM.md v7 section 21, w31/design-system-v7 at 8ec7ede3)

The owner's v7 kit is built beside the v6 one, in `apps/desktop/ui/src/components/v7/`, exported from `@boopis/ui` as `kit`
(`kit.<name>(opts)` an element already wired, `kit.html.<name>(opts)` its markup). It draws on a v7 root (`data-ui="v7"`,
`kit.applyTheme(el, { theme, accent, radii, shadow })`), whose tokens are `styles/tokens.v7.css`, generated from the design's
`tokens.v7.json` by `scripts/build-tokens-v7.mjs`. Every component's root carries `data-kit="<Name>"` (a part `data-kit-part`), which
the lab's v7 checks read. Wave C moves the screens onto it; until then today's screens keep the v6 kit, and the v6 components that
a v7 one replaces stay as they are (the list is under "Left for wave C").

**The kit's shape (the repass, "kit structure and docs", 27 November 2026).** Every component is a folder,
`components/v7/<name>/` under its public name in kebab-case: `<name>.ts` (the view, typed props to markup, and its `contract`),
`behaviour.ts` (keys, focus and pointer; only where it has any), `<name>.css` (tokens only), `<name>.stories.ts` (the lab's states, id
`kit/<name>`) and `<name>.test.ts` (`story:` and `scene:` cases). A part that only exists inside another (a Card's Row, the chrome's
TitlePill, a Disclosure's Steps) lives in its parent's folder. `index.ts` stays the barrel, so every import of `@boopis/ui` is as it
was; `wire.ts` is the registry of the behaviours (same selectors, same order); `kit-v7.css` imports the folders' CSS in the cascade
order the rules had; `events.ts` is the one event map (`UiEvents`, `emit`, `on`: props down, events up); `contract.test.ts` checks
every contract against the code. The rules, the terms and where state lives: `docs/kit/RULES.md`, `STATE.md`. The kit
taught in one page, in dependency order, with live examples and each folder's files: `pnpm kit:docs` (dist-kit-docs/kit-docs.html,
one self-contained file). A builder adding to the kit (7b, step 8) follows RULES.md section 5.

**The boards bind the kit (the repass, 25 November 2026).** Where a kit component and the approved boards' own `kit.css` or `kit.js`
(`docs/design/v7/boards/src/`) differ, the component is corrected to the boards: their CSS is ported, not reinterpreted, and
`pnpm lab:board` measures the result (docs/UI-LAB.md). Corrected so far, with boards 11 and S17: the WindowChrome's controls (the
search hint 36 tall with its key chips, the window glyphs in 32 x 28 cells, the title pill 0 14 0 8 and centred on the work), glyphs
(the stroke scales with the glyph; the sidebar toggles' filled half is never drawn), the Rail (its 24 hairline, its foot of three 32
tinted buttons, a room's three orbs on the boards' circle), the Segmented (items as wide as their words; the chosen one carries the
fill), the Pane (its head, sections and pane cards), the AskCard (the boards' `.qcard`: head, ask, rule line, 28 chips 6 apart, the
outlined Deny with its key), the Composer (the mic a tinted circle; the line under it 12 apart on a 12 inset, plain items, a hint
at each end), the Notice (the boards' `.notice`), the SelectorItem (the boards' `.select`), the Badge (the boards' `.badge2`), the
Button (line-height 1), the logomark (72 box, 44 type size), the StatusLine and TimeSeparator (the thread's own 20 line), the
Block's text rows (4 at the start only), and every orb (eyes cut to its surface's colour; the boopis bot in ink). New from the
boards: `kit.fileCard` (a file a bot wrote), `kit.toolRow({ variant: 'bot' })` (a bot's tool call) and the boards' named sizes in
`scripts/build-tokens-v7.mjs`. Corrected with boards 12 and K02 (the room and the Bots sidebar): the ListRow (a bot's orb 28 and
the amber dot at the row's end in place of a flag on the orb; a new `head` variant, the main bot at 44 over its name; `actionAttrs`
on an item's action), the Bubble (a member's name on the 20 line, 14 under what it follows; a message to you is the amber wash
alone, no edge bar; the gutter's orb at rest, its eyes cut to the ground), the InlineChip (a mention is set in the line as the
boards' `.mention`, a control where it opens the bot, the room's stack for @all, muted for a bot that is not here; the "you"
capsule and the reference pill on the boards' own 18 line; inline code on the line's own height; new `cite`, a source; `words`,
a chip set into a composer's text), the SystemLine (13 on the 20 line, a 16 glyph), the StatusLine (a room's stack on the
phrase's baseline), the Queue (held: the clock, Send now's tip, an Edit that shows with the pointer or the focus), the stacks
(`kitStack`: neighbours a whole two thirds of an orb apart, no room around them), the Pane (a room's stack heads its details) and
the Composer (mentions and files as chips in the text: `kit.mentions({ chips })`, `kit.composerChips`, `kit.composerInsertChip`;
the "@" list under its heading, kept open while you type). New: `kit.sidebarFoot` (you, Store, Settings). Corrected with boards
S20 and S23 (a started session; S05 and S09 for its parts): the ToolRow, a session's (the boards' `.toolrow`: the model's 14 mark, the
tool's glyph, the name in mono, an edit's +/−, what became of it at the head's end; its answers under the head, a decline's feedback
quoted), the AskCard's attached variant (its answers alone; a model's mark 14 in a card's head; "Something else" outlined), the
FilesCard (the boards' `.files-card`: "N changed files" with the turn's +/−, an action at the head's end, a row per file; a long list
folds), the Disclosure (the boards' `.worklog`: the chevron leads and turns down), the TurnFoot, a session's (the boards' `.turnbar`:
"Checkpoint N", its actions as ghost buttons with glyphs, the model with its time and cost at the end), the Bubble's gutter in a session
thread (`.k7-thread[data-kind="session"]`: the boards' `.thread.sess` margins), the title pill (`sub`: a session's branch), the
Composer (the session's line of S05 B: plain items, a model's effort ticks, the context's ticks and the cost at the end, items that fold
in a narrow composer; `kit.composerMarks`, the words a text is read by, as Marks; `kit.composerRunning`). By the owner's decisions of
25 November: the Composer's own Stop at the start of the right cluster while a turn runs (the primary circle never becomes it);
`queueOff` leaves out the send while a turn runs where nothing queues; the voice circle always shows, and `voiceSetup` makes its name and tip say that it needs a voice model (owner, 26 November; pressed, the app opens `kit.openNotice` at it: "Voice needs a voice model", "Set up voice"); the Segmented's `upright`
(the collapsed rail's tab switch, `kit.rail({ tabs })`); "@all" in the attention amber.

**What each component the converted screens use is, and its board** (boards 11, 17 and S17; `pnpm lab:board`):

| Component | Variants and states on these boards | Board source |
|---|---|---|
| `kit.windowChrome`, `kit.titlePill` | a bot's orb, a session's glyph; the search hint; the window glyphs | screens.js `chrome`, `pill` |
| `kit.rail` | tiles, the open one, the flag, a room's cluster and its "+N" (owner, 25 November), the foot | screens.js `rail`, kit.js `cluster` |
| `kit.pane` (details) | the head (64 orb, name, Activity / Library), `k7-pane__sec`, `k7-pane__none` | botscreens.js `pane` |
| `kit.card({ variant: 'pane' })`, its Row | a value, a value with a lead (`valueHTML`), a second line (`k7-row__sub`), a control (Switch), a row that is a control (`action`) | kit.css `.pane-card .sr` |
| `kit.segmented` | items as wide as their words; the chosen one carries the fill | kit.css `.seg` |
| `kit.bubble`, `kit.timeSeparator`, `kit.statusLine` | yours in the bot's fill, the bot's; the time; working (the sweep) and waiting (at rest) | kit.css `.b`, `.sep`, `.activity` |
| `kit.toolRow({ variant: 'bot' })` | closed; open on its Steps (done, now, to do, each with its end words); `icon` for a shell | kit.css `.tool`, `.steps` |
| `kit.fileCard` | a file; `opens` makes it a control | kit.css `.file` |
| `kit.askCard` | approval: head, ask, `rule`, four answers (`inert` for one that cannot be taken yet, `outline` for Deny) | botscreens.js `approval` |
| `kit.composer` | bot, session; its line (plain items, the cost, hints at both ends); `voiceSetup`; `micOff` (a build with no dictation: the mic starts nothing and says so); `hears`; events `ui:send`, `ui:steer`, `ui:stop`, `ui:voice {setup}`, `ui:add`, `ui:dictate {on, mode}`, `ui:dictate-unavailable`, `ui:files {files, via}`; `kit.composerDictation(composer, event)` draws what a dictation reports (see "The mic's dictation" below); `kit.mentions` (an "@" Menu), `kit.composerInsert`, `kit.composerSet`. Its own editing is `components/v7/composer/editing.ts`, the same in every composer: undo and redo across chips and marks, a chip as one unit, paste, a file dragged over it (`data-drop`, `kit.composerDropping`) and dropped or pasted, the mic (a press, alt+V, held; `data-listening`) | screens.js `composer`, kit.css `.composer-under`; the drop and listening states have no board (derived) |
| `kit.listRow` | session (the model's mark, title, branch and time, Badge or dot), compact (one line), bot, item; `kit.sectionHead` with a count, folding | kit.css `.sess-row`, `.inbox-h` |
| `kit.selectorItem({ variant: 'launch' })` | a glyph, a model's mark or the five ticks, the value, the chevron; `aria-disabled` for one that cannot be chosen yet | kit.css `.select`, sessionnew.js `launch` |
| `kit.notice` | a limit: glyph, `title` and words, a ghost action, dismiss | kit.css `.notice` |
| `kit.avatar({ variant: 'logomark' })`, `.k7-type-2xl` | the new session's mark and greeting | kit.css `.ns-mark`, `.ns-h` |
| `kit.dock` | the row: orbs, the flag, the ask pill | dockv7.js |
| `kit.listRow` (the Bots list) | `head` (the main bot at 44 over its name), `bot` (a 28 orb at rest, the name, one line; "Needs you: ..." in amber with the amber dot at the end; a room's row led by its members' stack at 24), `item` (an archived bot or room with Restore); hover, focus, pressed, current, long names | K02 screens.js `sidebarOpen`, kit.css `.sb-main`, `.sb-row` |
| `kit.sectionHead` | "Groups"; "Archived" with its count, folding | K02 kit.css `.sb-head` |
| `kit.sidebarFoot` | you (a 32 circle at --current, the name), Store, Settings; hover, focus, the menu open, a long name, without the account (the Sessions side) | botscreens.js `sidebarG` `.foot-ctl` |
| `kit.bubble` in a room | yours in ink with mention chips; a member's with its name in its colour over the first of its run and its 20 orb in the gutter; a message to you (the "you" capsule, the amber wash) | botscreens.js `room12` `said`, kit.css `.gname`, `.gutter` |
| `kit.inlineChip` | `mention` (a bot, the room's stack, a bot that is not here; a control in a message; `words` in a composer), `you`, `code`, `cite` (a source), `reference` (a path that opens; a file in a composer) | kit.css `.mention`, `.you`, `.cite`, `.refchip`, `.b code` |
| `kit.systemLine` | a line the room says; `icon: 'clock'` for a routine made; `action` (Let them continue) | kit.css `.sysline` |
| `kit.statusLine` (a room) | the members' stack at 16 and "kai and moss are replying" | botscreens.js `room12` `.activity` |
| `kit.askCard` in a room | a member's approval in the gutter under what it said | botscreens.js `room12` |
| `kit.queue({ variant: 'held' })` | the clock, "N message(s) wait until the discussion ends", Send now (its tip says what it stops), Edit on hover or focus | K02 kit.css `.queue-held` |
| `kit.composer({ kind: 'room' })` | "Message <room>", its line ("@" N members, the cost), a hint (who answers first); mentions and files as chips; the "@" Menu under its heading | botscreens.js `room12` `comp`, sessiontab2.js `s11` (the composer's lists) |
| `kit.bubble({ brand })` in a session | yours in ink; the agent's in the 30 gutter, the answering model's mark (a 22 circle) at the foot of the bubble; an unknown model: the gutter without the mark | sessiontab.js `shell` `.thread.sess`, kit.js `.gm` |
| `kit.disclosure({ variant: 'worklog' })` | "Read 6 files, searched 2 patterns" while it works, "Worked for 59s: ..." once it ended; closed, open on its steps (done, now, failed, an escalation); hover, focus, no steps, narrow | kit.css `.worklog`, S20, S23 |
| `kit.toolRow` (a session's) | a change or a command waiting on its row with its answers (Deny esc, Always allow this session, Hold to allow once: the ones the engine offers); allowed ("Allowed once 09:43"); denied with the feedback quoted; with steps it opens; hover, focus, narrow | kit.css `.toolrow`, S09, S20 |
| `kit.filesCard` | the count and the turn's +/−, Open diff, a row per file; one file, many (folded, unfolded), empty, long paths, narrow; the action hovered and focused | kit.css `.files-card`, S23 |
| `kit.turnFoot({ kind: 'session' })` | "Checkpoint N", Undo (the rewind; disabled with why where it cannot run), Edit from here and Fork once they exist, the model's 12 mark with its name, time and cost; a route, why it was picked, "ungoverned"; hover, focus, narrow | kit.css `.turnbar`, S23 |
| `kit.hoverBar`, `kit.hoverBeside` | a turn's hover actions beside its last bubble: copy, more (a bot's message, board 11); the same on a session's answer (owner), where "more" holds the copy as Markdown; in a room: reply, open the chat | botscreens.js `.hoverbar`, kit.css `.row` |
| `kit.askCard` in a session | a question ("asked during the turn", its options, Something else: your own words in a Field); an approval with no fields (the hold, Deny); lapsed (a change whose approval ran out, S09) | sessiontab.js `ask`, S23 |
| `kit.askCard({ variant: 'form' })` (step 6d, derived) | every form (`modules/cards/form.ts`): the asker at 16 (a bot's orb, the agent's model mark, three orbs and the rail's "+N" chip, a connector's tile, a mod's glyph, the boopis mark, none: "Needs your answer"), the countdown, the StatusWord; the ask, its why, the fields stacked 8 apart, the effect line, the answers (the form's verb or its hold, Later, Cancel or Deny at the end with esc); a question with options is the question (S23's chips) or choices (K02-11's lettered rows) variant; submitting (the primary's words shimmer, the fields and answers inert), a send that failed (the Field's error words); done, later (with Open), expired (with Ask again) and cancelled as the one-row receipt with a quiet word | boards 11 and K04 (the block), S23, K02-11, S17, S29, P1, O-B06, O-P03c, 17; the lead's design |
| `kit.statusLine({ kind: 'session' })` | the model's mark and "Waiting for your approval" at rest; while it works the phrase sweeps and `count` is the turn's clock | sessiontab.js `status`, S20 |
| `kit.composer({ kind: 'session' })` | the line (How careful, the branch, who answers next with the effort's ticks, the context's ticks, the cost); Stop while a turn runs; the words the text is read by as Marks; a model mention as a chip; attachments as chips; narrow: the branch and the context fold | sessiontab.js `comp`, `underSess`; S05 B, S20 |
| `kit.titlePill({ sub })` | a session's glyph, its name, its branch in mono | sessiontab.js `title` |
| `kit.rail({ tabs })`, `kit.segmented({ upright })` | the tab switch stood on its end: Sessions over Bots as glyph items in the track, the open tab filled; on the Sessions tab no bots, "+" is New session; hover, focus, both rail sizes | owner, 25 November (option B); no board |
| `kit.pane({ members })` | a room's details: its stack, its name, pane cards (members; name, members, run limit, board, archive) | no board (it follows botscreens.js `pane`): an owner question |

A module composes these and places them; its CSS holds placement only (`bots.css` "boards 11, 17 and 12", `session.css` "board S17").

| # | Component | `kit.` | Story | Variants built |
|---|---|---|---|---|
| 1 | WindowChrome | `windowChrome` (`titlePill`, `searchHint` inside) | `kit/window-chrome` | rail A, compact B; title idle, running; search hint S5, button S1, pill S2, off 6f: the search pill's word is `k7-search-pill__label` 7a: `kit.html.searchHint` exported (Settings › General redraws the chrome's search as a hint, a button, a pill or none) |
| 2 | Page | `page`, `section` | `kit/page` | column, settings page with its scope; empty 7a: the settings page is board 14's `.setbody` (22 28 28 8, the title 24 down, its sections' heads 22 apart: the tokens `--pad-set-page`, `--pad-set-gap`); the scope Segmented takes `attrs`; `k7-page__note`, a quiet line in a settings page |
| 3 | Pane | `pane` | `kit/pane` | details (a bot's: board 11; a room's), sheet (2a, derived: a bot's settings: title and close, a scrolling body, the actions at its foot), session (board S40: the name with its overflow, the folder and the branch; a long name; under a strip of tabs when a mod's pane shares it), tools (Diff, Files, Terminal, PR, side chat; one tool alone with no strip of tabs and its summary where they would stand: S24's Diff until a second tab exists); overlay. A pane card's rows stand 4 inside the card on its concentric corner, a long value is cut and never its label, a row may have a second line (`sub`), `k7-pane__note` is a sentence under a card. In the app: `shell/details-panel` (the session's details and its diff), `bots/group-details`, board 11's pane |
| 4 | Dialog | `dialog` | `kit/dialog` | large (Settings), form (commit, new bot, import, confirm); error. An action can be `disabled` with a `tip` (6e: Rewind where it cannot run; `aria-disabled`, so its Tooltip still shows) 7a: large: the nav 12 down and 8 in (board 14's `.setnav`), each row's `value` (`data-page`) and `attrs`, `pageAttrs`, the close a ghost (`.d-close`), the page fading over its last 28; a narrow window (under 720) stacks the nav over the page as its glyphs (derived); the nav's glyphs plug, palette and keyboard added from the boards' kit.js 7b: wide (board 15: the Store and the shortcut sheet; 900 by 640, no nav, its title and `headEnd` in a head of 52, a body that scrolls 18 in) |
| 5 | Menu | `menu`, `openMenu` | `kit/menu` | (2a: a word typed quickly, PageUp and PageDown; the v6 select and listbox went) menu, quick, palette / @ $, snooze, split, options (board S19's two-line rows: the name, what it means on a second line that is never cut; a row may lead its name with a mark or a glyph and end it with its keys: a session's "who answers next" and the new session's model menu), list (rows with a description beside the name, 360: boards S31, S32); open, flipped. An open Menu gives a row whose description is cut its whole words as a tooltip. `foot` (6e, derived): what follows the rows (a council's combiner and "Ask the council") 6f: with a `foot` the rows are the menu (`role="menu"` on the list) and the whole a group; the foot is a line, not a surface, and its button is concentric with the menu's corner and keeps still under press (axe: a menu holds only its items) |
| 6 | Card | `card` (and its Row) | `kit/card` | settings, pane, danger zone collapsed and open; a `body` after the rows (2a: a board column's ListRows); 7a: a settings card's second line is board 14's hint (13 on 18) and the label then wraps; Row `check` (the whole row a checkbox, the accent check at its end: 14's Under the composer), `leadHTML` (a control before the label: O-B07's rule Switch), `subHTML` (inline code in the host's words), `wrap` (the owner's words wrap); a settings row wraps its controls under its label in a narrow card; a check row's fill is 8 in, concentric |
| 7 | Block | `block` | `kit/block` | the corner rule's specimen; `offer` (S37: what is missing, said kindly, over the ways to get it, each a Button led by a provider's mark); narrow |
| 8 | ToolRow | `toolRow` | `kit/tool-row` | edit, command, read, search; running, done, failed, waiting; a session's (S20): a change waiting with its answers, a command waiting, allowed, denied with feedback; an answer hovered, focused; narrow. 6e, derived: `row` (a row of a Block: a council's member, no frame of its own), `icon: ''` (no glyph: the model's mark alone), `wordTone`, `wordTip` (why, in the word's Tooltip, reached by the keyboard), `end` (a control at the head's end: a task's ghost Stop), `after` (what stands under the head: a task's transcript Disclosure); stories `composer/council`, `composer/children`. 6f (the lead): `text` (a name that is words, not a command or a path: a model's name, a council's members and its head, a task handed to another model, in the row's regular face; a tool's name stays mono as S20, S23 and 17 draw it), story state "a model's name, in words" |
| 9 | AskCard | `askCard` | `kit/ask-card`; forms: `cards/form-*`, `cards/form-questions`, `cards/form-askers` | standalone, attached, question, choices, lapsed, form (6d, derived: fields, effect, error, busy, a row's action, the asker drawn by the app, the head's word and countdown); asked, needs, answered, hold at 50%. An answer can be `ghost` (6e: Edit on a permission) 6f: an answered row's action (Open, Ask again) gives the row its height, 8 round it, concentric with the block; a long item name breaks; the asker's "+N" a step up (--bg-4) |
| 10 | FilesCard | `filesCard` | `kit/files-card` | 1 file, 2 files (S23) with Open diff, 12 files folded and unfolded, empty, long, narrow; the action hovered, focused; `check` (board S38): how a check on the change went: its glyph and name, the verdict as a StatusWord, the one action, what it printed in a Well in the verdict's colour, the files, a note. 6e: a row's `word` (what happens to the file, in words: the rewind's dry run), the head's own `title` ("3 files"), `check.live` (the verdict shimmers while the check runs again: a failed turn retrying) 6f: a check's long name gives way with an ellipsis before its word and action |
| 11 | Queue | `queue` | `kit/queue` | list 1, 3, 9; held (with Edit: at rest, hovered, focused, narrow); editing |
| 12 | Notice | `notice` | `kit/notice` | composer, page, floating (2a: "+N" for those waiting, `kit.notify` the one queue); neutral, amber, accent, red; 0 to 2 actions; dismiss |
| 13 | SystemLine | `systemLine` | `kit/system-line` | info (with `meta`: what a changed setting costs, in mono at its end, S33), steer, hand-off, error (the glyph and the words in red, S36) with its action (the tint Button, `.sysline.act .btn`). A stopped engine's line is `modules/chat/engine.ts` in a session, a bot's chat and a room. `word` (6e, derived): a StatusWord before the words (an escalation the cap stopped: "capped" in amber, `cards/escalation`). 6f: the hand-off's `to` takes several bots, drawn as the kit's stack at 16 (derived: a room's lead gives a message to more than one member); a room draws the engine's `room.assignment` as this line (`modules/bots/group-room.ts` `handoffLine`, story `bots/group` "the lead hands the message on", state "a hand-off to two members") |
| 14 | Bubble | `bubble` | `kit/bubble` | user, agent, a bot's fill, room byline, brand tile, you wash, code |
| 15 | DiffView | `diffView` | `kit/diff-view` | stacked, split; comment, comment focused; its body a named group in a form (6d: no landmark); a file of the tools' Diff that folds by its head (board S24: the chevron, the path, its counts), open and closed, its head hovered and focused 6f: held by a Well, the Well draws the frame and the diff takes its corner |
| 16 | Well | `well` | `kit/well` | code in a Block and a bubble, terminal; `thread` (6e, derived): a compact thread as markup, at most `--well-thread-h` then it scrolls (a handed-off task's transcript, a council's answers) |
| 17 | ListRow | `listRow`, `list` | `kit/list-row` | session, bot, head, item, compact; current, needs you, working; the Bots list (hover, focus, pressed, the main bot open, narrow with long names, no rows, archived items) 7b: an item (board 15) is its name on the 20 line over its 13 line, its 40 tile at --r-tile; the Store's, Settings › Connectors' and the item page's head |
| 18 | SectionHead | `sectionHead` | `kit/section-head` | plain, count, disclosure; collapsed |
| 19 | MenuRow | `menuRow` | `kit/menu-row` | glyph, description, kbd, danger, check |
| 20 | OptionRow | `optionRow` | `kit/option-row` | permission step, import pick; disabled (a step that cannot be honoured: its line says why); check (6d, derived: one of several that can all be chosen, a form's "choose any") |
| 21 | Button | `button` | `kit/button` | secondary, primary, ghost, tint, danger, split; 36, 32, 28; hold 7b: `iconEnd`, a glyph after the words (board 15's "3 installed" and its chevron) |
| 22 | IconButton | `iconButton` | `kit/icon-button` | floating, tinted, ghost, inverted |
| 23 | Segmented | `segmented` | `kit/segmented` | inline 2 to 4, page head, tab bar; upright (the collapsed rail's switch: glyph items, the attention dot, hover, focus) |
| 24 | SelectorItem | `selectorItem` | `kit/selector-item` | line, launch, field; ticks; "+ Choose a model" |
| 25 | Switch | `switch` | `kit/switch` | on, off, disabled |
| 26 | Field | `field` | `kit/field` | text, search pill, multi-line; error, disabled; secret with Show and Hide, a hint line, an email or address input, round another control (OptionRows, Segmented, SelectorItem, Switch on its line, Swatches): 6d, derived for forms 6f: the box's radius is `--field-r` (the AskCard sets it); a secret's Show is concentric with it; the input never draws a second ring 7b: a search pill's glyph 6 in (board 15's `.input.search`), the root's tracking in the input, no platform clear button |
| — | Swatches | `swatches` | `kit/swatches` | 6d, derived from P1: colours as 28 circles; shown, or one to choose (a radio group, the chosen ringed; 2a: its keys and ui:change, and a face in place of the colour: a bot's shape); none chosen, long, focus |
| — | TeamPlan | `teamPlan` | `kit/team-plan`; in an AskCard: `bots/held` | 6e, derived from O-B06's team-plan block: a row per action led by its mark (+ added in the add colour, ~ changed, − removed in red), what it is about and what changes, a lead (a bot's 16 orb); problems as error lines (alerts), notes quiet, a permanent action's quiet note; empty, long. For a bot's proposed team change (`modules/bots/held.ts`) and step 8's O-B06 |
| — | FindBar | `findBar` | `kit/find-bar` | 6e, derived: find in a conversation: the search Field in a floating pill (the Menu's surface), "3 of 12" or "No matches" (quiet), previous (chevron-up, new) and next, esc; in a thread the matches are the CSS highlights `k7-find` (`--find-hit`) and `k7-find-now` (`--find-hit-now`), tokens added in `scripts/build-tokens-v7.mjs` |
| — | CommandPalette | `commandPalette`, `commandPaletteList` | `kit/command-palette`; the app's: `shell/palette` | 7b, derived (no board: S31's rows, P2's search): mod+K over sessions, bots and commands; the search Field over one listbox under group heads, the row the keys are on (Up, Down, Tab), Enter or a press chooses it (`ui:select`); a typed word marked, nothing matching in one line, many rows, long words |
| — | SetupPage | `setupPage` | `kit/setup-page`; the app's: `v7/first-run` | step 8, boards O-P01 to O-P04: the first run's whole window before the app: the logomark 44 over the heading or 96 in the scene, one heading at 196 and its lede, what the step shows (a card 520 wide, or a scene), the actions stacked at 640 (288 wide, wider for long words) or a status line in their place, a quiet way out at the foot's start, the window's glyphs; a short window stacks it all |
| — | Tiles | `tiles` | `kit/tiles`; the app's: `v7/first-run-app` | step 8, boards O-B02, O-B03: a Block of three columns (fewer when narrow): goals to pick up to three (a glyph in a 28 circle, the bot it gets once chosen, the bot's colour as its line and a tenth of its ground; `ui:change`, the count live), or bots each over a chip of its job; the foot's chip and a quiet line |
| — | MarkStack | inside `turnFoot` (`marks`) | `composer/council` "done" | 6e, derived from 6d's askers: model marks overlapped a third, three, then the rail's "+N" chip 6f: with no name of its own it is hidden from readers (the words beside it say it: "council of 3") |
| 27 | Kbd | `kbd` | `kit/kbd` | in text, in a pill 7a: `kit.html.kbdSpec`, a binding as the keymap writes it (alternatives with "or", a sequence with "then", a hold), read only on Settings › Keyboard |
| 28 | Chip | `chip` | `kit/chip` | answer, filter, mode |
| 29 | Tooltip | `tooltip` (the runtime `[data-tip]`, restyled on a v7 root) | `kit/tooltip` | name, name and keys |
| 30 | InlineChip | `inlineChip` | `kit/inline-chip` | mention (a bot, the room, a bot that is not here; hover, focus), you, reference, code, cite, model, countdown; 13, 14, 15; chips of a composer's text 6f: a reference never leaves its line (clipped with an ellipsis, `overflow: clip` so its baseline holds); a mention's orb and name never part in a composer; @all's stack is its orbs' height |
| 31 | Mark | `mark`, `markReveal` | `kit/mark` | feedforward, blank (waiting, opened, filled, lapsed), info label |
| 32 | StatusWord | `statusWord` | `kit/status-word` | neutral, amber, red, ok; dot, pulse |
| 33 | Badge | `badge` | `kit/badge` | neutral, amber |
| 34 | StatusLine | `statusLine` | `kit/status-line` | bot, session, system; working, waiting 7b: system in a page is 13 on 18 (board 15's "Reading sources 0 of 1") |
| 35 | Avatar | `avatar` | `kit/avatar` | orb 16 to 96, brand tile, stack, logomark |
| 36 | Disclosure | `disclosure`, `steps` (its Steps alone: a form's plan, 6d) | `kit/disclosure` | steps, work log; the Steps alone, not started; closed, open; the summary hovered, focused; no steps; narrow; the work log open as S10 draws it (rows under its words, each led by its kind's glyph: a step's `log` state; a step that failed keeps its words and says "failed" as a red StatusWord before its time: `word`); what follows the steps (`after`): a work log's output in the terminal Well, a list of parts with a Button (the context's parts and "Compact conversation") |
| 37 | TurnFoot | `turnFoot` | `kit/turn-foot` | bot (model, time, cost); session (S23: the checkpoint, the actions that exist, the model with its time and cost): only Undo, none, Undo disabled, a route with why and "ungoverned", an action hovered and focused, narrow. 6e: `marks` (several models' marks stacked, three then "+N": a council's reply); an action that cannot be taken is `aria-disabled`, so its tip shows on hover and focus |
| 38 | TimeSeparator | `timeSeparator` | `kit/time-separator` | a gap, NEW |
| 39 | Composer | `composer` | `kit/composer` | session, bot, room, dock, notch; typed, multi-line, running (Stop beside the mic; with text; idle; Stop hovered, focused; narrow), held, no model, quick menu; no voice model yet (the voice circle as ever, its name saying so; what it opens: the Notice with "Set up voice"); nothing queues (no send while a turn runs); a session's line and marks (S20; an item hovered, focused; narrow: it folds; no line); a room's line and hint; chips in the text (and narrow); the "@" list open |
| 40 | Rail | `rail` | `kit/rail` | A, B; current, needs you, working; groups (decided, owner, 25 November 2026: a room's cluster is at most three orbs in their triangle, at 15, or 12 on the compact rail; the members past three are a "+N" chip clear of the orbs on the cluster's right, a filled pill in the line stack's counter colours, half a cluster orb tall, so the compact rail's is smaller) |
| 41 | Dock | `dock` | `kit/dock`; the app's: `v7/dock`; boards `boards/dock` (K01 to K08) | row, compact, open (stack, card); hover, focus, many; in the app: one bot, none (no dock), 120 bots ("N more"), a long name (and hovered), the asks open, a card with an ask, with a thread, of a working bot, with no messages, of a long-named bot, centred in the window, compact when idle, 112% and 125% (and a card open at 125%), the Bots tab (no dock). An orb is drawn at the size it shows and fills its button (`--s`); an AskCard in it takes `plain`, `rest` and an answer at the `end`; the row's end slot is the ask pill or, under a hover, the bot's name and state (at least `--dk-cap-min` wide) |
| 42 | Notch | `notch` | `kit/notch` | the slab and its composer (the notch spec is not in this repository) |
| — | SidebarFoot | `sidebarFoot` | `kit/sidebar-foot` | you, Store, Settings; hover, focus, pressed, the menu open, a long name, no account, narrow |
| — | EmptyState | `emptyState` | `kit/empty-state` | one line, at most one action; `place: 'list'` in a list (board S41's "No sessions yet": the line starts where the rows' words start) |
| — | HoverBar | `hoverBar`, `hoverBeside` | `kit/hover-bar` | what a turn offers under the pointer or the focus (board 11's `.hoverbar`): copy, more; a room adds reply and open the chat; beside a bubble, and in the gutter (a room's member, a session's answer); an action hovered, focused, pressed; at rest (hidden); long; the more menu open. One part for a bot's chat, a room and a session (`modules/bots/turn.ts`, `modules/session/conversation.ts`) |
| — | Session S0 patterns | `modules/session/s0.ts` | `kit/session-launch`, `kit/session-rewind`, `kit/session-lines` | the new session's canvas and launch row, the four-row How careful menu, the rewind foot and sheet, the thread's own lines (wave C, `w33/session-s0`) |

**The retired names** (21.3: QueueStrip, LimitNotice, Toast, Banner, ScopePicker, SettingsLine, SteerLine, CheckpointBar, ChoiceCards,
LaunchCard, ReferenceChip) exist nowhere in the v7 kit. **Left for wave C** (v6 code the screens still draw with, reported by the
lab's `kit.single` and not blocking until the screens move): the store story's "Banner" text, `LimitNotice` in the data types, and the v6 kit as a whole (`ui.*`), which the v7 kit replaces component by component as each screen moves.

**Moved by w33/shell-bots** (the app is a v7 root: `data-ui="v7"` and `data-theme` on the body and `#hx-app`, in the scheme of the
active theme, `modules/shell/chrome.ts`): the title bar is the kit's WindowChrome (the title pill with the open bot's orb, a room's
stack or a session's glyph; the search hint; details; the window glyphs; back and forward are keys and palette entries only); the open
sidebar's head (Sessions / Bots, the kit's Segmented with the amber attention dot, and New) and foot (you, Store, Settings); the Bots
roster's rows and its rooms' rows (ListRow, SectionHead "Groups", New group a ghost Button); the rail (the kit's Rail in `#hx-rail`,
compact under 1200 px, rest-pose orbs); a bot's and a room's messages (Bubble, with the bot's derived fill in its own chat and a
member's byline and orb in a room, the message to you washed amber, TimeSeparator, the turn's hover actions as ghost IconButtons); a
bot's approval (AskCard, approval variant: Hold to allow once and Deny); the shell's and the Bots tab's confirmations (the floating
Notice, `kit.notify`). Their stories are `src/lab/stories/v7/` (blocking on the v7 rules). **Since the repass's boards 11, 17, 12
and K02** a bot's chat, a room and the Bots sidebar are the kit's throughout: the composers (the kit's Composer; "@" a kit Menu,
mentions and files chips in the text), who is replying (StatusLine), a room's held messages (Queue), its own controls in the
details pane (Pane), the Archived group (SectionHead and ListRow items), a live bot's empty thread (EmptyState; its sessions are
in its details). The v6 room header, presence entry, huddle fold, held strip, ledger lines and glance are deleted. **Since boards S20 and S23** a started session is the
kit's too (`modules/session/conversation.ts`, `turn.ts`, `composer.ts`): the thread, the composer and its line, their menus (the kit's
Menu), the model-change line (SystemLine), find (the kit's search Field). **Still v6 in the Bots tab:** the bot settings sheet, the
new-bot and new-group forms, a room's kanban board view; **in a session:** nothing since step 6f (the council, the tasks handed to other models and find at 6e; the card kinds approval, blank and
connector at 6f); and outside them the palette, the Store and the shortcut sheet (Settings is the kit's since step 7a:
`modules/settings`, the kit's large Dialog over S39's nav and board 14's pages; its Models and Connectors tabs, `host/models-tab.ts`,
`plan-view.ts`, `providers-view.ts`, `connectors.ts` and `modules/settings/local-api.ts`, draw the kit's Cards; v6's theme customizer
is deleted). The v6 composer and its mentions (`components/composer.ts`,
`mentions.ts`, `.ui-composer`, `.ui-ff`, the story `composer/composer`) were deleted at step 6a: every composer is `kit.composer`.
**Since board S40** (step 6c) the session's right panel is the kit's Pane (`modules/session/details.ts`): its details as S40 draws them,
with what the lead kept in them until Settings holds it (the context's parts and Compact in a Disclosure, the cap, Environment and
Connectors as pane cards), and the diff a FilesCard opens (S24's Diff alone: DiffViews that fold). The agent's tasks are the kit's
card of steps on the session's last turn (the ToolRow's `bot` variant, board 17's card), and what its commands printed is a terminal
Well at the end of the open work line. The v6 panel (`right.ts`, `diff.ts`, `.ssr-*`, `.ss-diff*`, the collapsed context strip) is deleted;
a mod's pane is a tab of the kit's Pane (`surface.panelTabs`), its own content still the mods module's.
