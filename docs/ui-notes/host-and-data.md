# UI notes: the link to the host and the engine, the data seam, the test tools

Why `src/host/`, `src/data/`, `src/core/`, `scripts/` and `tests/` (all in `apps/desktop/ui`) do what a reader might undo, where no test
can hold the reason. Read the section of the part you are changing. What a test holds is not here. When a line stops being true, delete it.

## The engine, as the live provider meets it

- A link to the engine belongs to one profile, so each bot has a link of its own and its chat, schedule and sessions are asked there.
- The engine's transcript names no model. The plugin's turn book does, so a turn the book lacks is shown as unknown, not as today's model.
- `prompt.submit` needs `submission_id` and `session.interrupt` needs `execution_generation`; the vendored contract lists neither, so the type checker does not ask for them.
- A one-turn switch rides on the message's own `model_override`. The session's model is never written for it, so nothing has to be put back when it fails.
- A session's tools are built when it is created or resumed, and the models a task can be sent to are named in them. So the plugin is told the models just before both; a model signed in later is named by the next session only.
- The engine's seeded council presets disappear once the person's own file has any `moa.presets` map, so the first write puts them all back beside ours, or `/moa` would start running our council.
- The connector probes share one loop in the engine, and the first to end stops it under the others, which then fail with no cause. Every install and test therefore waits for the one before it, whichever bot or view asked.
- A room has no queue in the engine, and a newer message drops the answer of a member still working. The host holds the message, for this window, the command line and the local API alike; the page only mirrors what is held.
- A room's members are fixed when it is made, and it can only be disbanded for good. Changing members makes a new room, and archiving is boopis's own mark on this computer.
- A room's log is moved by `groups.changed`; the slow poll is only for a missed event.
- The engine runs a bot's kanban card as a second session of the same profile and ties it to no room turn, so the app says that the bot is also on a card.
- The host marks its own sessions (a drafted bot, the starter team) in no field, so they are told by the first prompt it writes, as the engine shortens it to 60 characters. Change a prompt there and `HOUSE` in `host/live/bot-history.ts` with it.
- A turn the engine cut short is stored as an answer in the engine's own words. They are matched whole, because a bot may quote them. When the engine changes a sentence, `host/live/interrupted.ts` has to follow.
- A `clarify` that began as an MCP server's question says nothing of that server. Do not read a server's name out of the question: a model can write one there.
- The engine sends no deadline with a string prompt (it waits 120 or 180 s by itself, then withdraws it), so the card shows none.
- An approval is answered with a choice and nothing else, so a request the owner edited cannot be sent; the card's Edit stays hidden (`approval-edit`).
- A room's or a chat's failed turn carries the engine's sentence beside a reason code. The code decides; the sentence is read only when there is none.

## What the host does and the page must not

- The page tells the host the theme it chose, because the host paints the window before the page exists and cannot read the page's storage.
- The host sends frames in batches and the next only after an acknowledgement, so a page that is busy or hidden is waited for, instead of scripts piling up inside the web view. A page it had to cut off reloads: its sessions are read again rather than every missed frame.
- The heartbeat measures how late a timer ran while the page was visible. A hidden page's timers are slowed by design, and that is no stall.
- Dictated audio never enters the page. After a stop the host still owes the words being said, about a second later, and the composer waits for them.
- The first frame's ground is painted in the saved theme by `public/early-theme.js`, a classic script of the app's own origin: the content policy allows no inline one.

## The seam and what is shown

- `Watch`, `Feed` and commands, not getters: a command returns when it is accepted, and its result arrives on the stream.
- The mock is for development, the lab and tests. It keeps the v6 timings, because the approved behaviour was judged on them.
- `later` (`LaterFeature`) switches on what the boards draw and no build does yet. A provider adds a name only once the backend says it has it.
- Voice is the exception: its circle always shows, and works once a voice is set up (owner, 26 November). Dictation is another thing and needs no voice model.
- Smart, the council's defaults and anything else that picks by itself leaves out heavy models: they cost most, so only the person puts one to work (ADR-0037).
- Store shapes are snake_case because they are the wire's; `apps/shared/data/store.schema.json` is the contract for the host, the plugin and the page.
- Key hints match letters and digits by `KeyboardEvent.code`: Option on a Mac turns the character into another one.
- A branded sign-in button follows its lab's own rules (ADR-0040). A row for a key never gets one, and neither does a program the person runs: neither is that lab's sign-in.
- `src/vendor/hermes-shared` is copied from the engine and never edited here. After a bump read its diff: a method or event that is gone is a change the host and the live provider must follow.

## What the shapes in `src/data/` mean

- `null` is unknown and is drawn as unknown, never as zero, none or a default; a `notes` entry beside it says why in words. A field that is absent was not said by the backend. A fake that fills either teaches the page to show a guess.
- A command that rejects carries one sentence for the person, shown as it is. One that returns a `why` (`setCareful`, `setEffort`, `setLaunch`, `rewind`) does so because a refusal there is an ordinary answer and not a fault.
- A model that needs the owner's yes rejects with `NeedsConfirmation`. Nothing of the model was written then, but the rest of the change was, so the same patch is not sent whole again.
- An answered or dropped reading goes back to the reader with its id, or it would ask the same thing again.
- In the store, `declared` hosts are the publisher's word and nothing enforces them, `verified` ones boopis checked, and `unknown` is said as not known. An install never changes a session that is running.
- A step the rules held while the owner was away is shown without its arguments, because they can hold what the bot read.
- A message to a busy room waits by default (`when-done`), because sending it now drops the answers being written.
- A bot whose `madeOutside` is true has never had anything of boopis's saved for it. When the plugin did not say, it is not marked.
- An unfinished bot or server is listed so that it can be finished or removed, and is offered nowhere else.
- A cost is said in money only where a price is known, else in tokens. A bot's spend is the plugin's count and is never added up here.

## The start of the app (`src/main.ts`)

- Styles load first, so there is one cascade; the theme is on the window before the first run or the shell draws, and the corners watch the page before either does.
- The provider is made once, by whichever asks first: Try it at the end of setup, or the app. A connection that failed is not kept, because Try it asks while the engine may still be starting.
- The engine's own update has no screen. Its notice is listened for before the check that starts it, and waits for the shell, since a notice over an app that is still loading has nothing under it.
- Past a short beat with nothing to show, the launch's status page stands until the first page or the first view, so the window is never empty.
- A start that fails takes the first run's page away first: the failure's line would be drawn under it.

## The lab: where a board wins over a rule

The probes (`tests/lab/probe.js`, `probe-v7.js`) step over these, because the approved board draws them so. Take an exception out only with its board.

- `.k7-search-hint .k7-kbd` (corners): boards 11 and S17 set the key chips at the end of the search hint.
- `.k7-file` icon tile (corners): boards 11 and 17 draw it 32 by 40, 12 in and 10 down.
- The composer's Stop (corners): the owner's tinted circle with a rounded square, which is a glyph and not a surface.
- `.k7-chrome__wc` (centre): boards 11 and S17 stand the window's glyphs above the middle of the chrome's end row.
- `.k7-status > .ui-stack` (centre): board 12 stands the orbs of who is replying on the phrase's baseline.
- `.k7-lrow[data-variant="head"]` (padding): board K02's main bot has less room over its orb than under its name.
- `.k7-cite` (wrap, baseline) and `.k7-cite__ic` (radius): board 12's source runs with its sentence, and its tile is 12 square with a 3 radius.
- `[data-variant="offer"]` buttons (raised on raised): board S37 tells them from the offer's ground by their line.
- `.k7-code`, `.k7-you`, `.k7-ref`, `.k7-badge`, `[data-kit~="InlineChip"]` (chip room, line height): boards 11, 12 and K02 draw their own 18 and 20 boxes with no trim.
- `.k7-tip[data-wrap]` (wrap): a note's tooltip wraps at the pop's width by design.
- The light theme's quiet words and a StatusWord's amber (`STANDING_ALLOW` in `rules.mjs`): the boards' own tokens, under 4.5:1. The question to the owner is the token, not the piece.

## The lab and the perf tools

- The board comparison uses a colour threshold of 0.015. pixelmatch's usual 0.1 lets a grey step of 26 levels pass, and this design is made of smaller ones.
- In a still the logo rests from its first frame: reduced motion does not stop its glances, and a glance moves the eyes the centre check measures.
- A chip's line is measured with zero-width boxes one cap tall, never from font metrics, so a fallback font on CI moves both alike.
- The static server and the WebKitGTK run share one process in `tests/perf/run.mjs`, so the run is started without blocking: a blocked process would starve the page it serves.
- The busy probe is itself work (a task about every 0.05 ms), so its numbers compare builds and are not absolutes. It runs in a pass of its own.
- `edge-variants.mjs` keeps edge treatments the kit no longer draws. They are the measured history behind the one it ships.
- The copy check's `ALLOW` holds whole strings, each with its reason. A choice of the owner's or a board's exact words go there; a string that only needs rewriting does not.
- Of the journeys' motion rule one thing is excused: a meter steps to its value. Only a mover named progress (`.k7-progress__fill`) may.
- A stored perf baseline counts as before when it is unknown whether the base commit had it: not knowing never passes a run.
