# The command line

`boopis` with no arguments starts the app. These commands print and exit, with no window. Plain output by default, `--json`
where a script wants it (one JSON object per line), and the same exit codes everywhere.

| Command | What it does |
|---|---|
| `boopis --version`, `boopis doctor` | The version, and a report on this machine (`docs/ENGINE.md`). |
| `boopis groups list\|create\|send\|log\|set` | Group chats from a terminal. |
| `boopis run --group <group> "<task>"` | Run a task through a group to its end, past the engine's round cap. |
| `boopis bots list\|create\|set` | One bot: its role, instructions, model, look and Governed switch. |
| `boopis team check\|apply\|export` | A whole team as one file. |
| `boopis connectors list\|add\|test\|remove` | The connectors of the main profile or of one bot ([`CONNECTORS.md`](CONNECTORS.md)). |
| `boopis connect` | How to dial the engine's gateway, for another client of yours ([`LOCAL-API.md`](LOCAL-API.md)). |

`boopis --help` lists them, and `boopis <command> --help` (or `-h`, anywhere before a `--`, or `boopis help <command>`) prints
what one takes and exits 0, without starting or reaching the engine. The list and the pages are one table in the code
(`cli/help.rs`), which the parser reads too, so a command cannot be missing from the help.

Exit codes: `0` done, `1` failed or timed out (or a plan with problems), `2` a usage mistake, `3` stopped at a cap (boopis's or
the engine's), `4` a bot needs you.

The commands that talk to the engine (`groups`, `run`, `bots`, `team apply|export`, `connectors`) reach it the way the app does: the same engine
plan, the same control socket and ticket, the same short link to the gateway (`gateway::oneshot::Link`), and the same
`groups.*`, `profiles.*`, `cron.manage` and `mcp.servers.*` calls the app makes. If the app is running they attach to its
gateway. If nothing is running they start one the way the app would, and serve the plugin's keychain channel for as long as
the command runs. They need the app to have finished its first-run setup once. `boopis team check` reads a file and needs no
engine.

## Groups

```
boopis groups list [--all] [--json]
boopis groups create "<name>" <bot> <bot> [<bot>...] [--lead <bot>] [--purpose FILE] [--max-rounds N] [--json]
boopis groups send <group> <text...> [--file FILE] [--wait] [--json]
boopis groups log <group> [--since SEQ] [--last N] [--follow [--for SECONDS]] [--json]
boopis groups set <group> [--max-rounds N|default] [--json]
```

A `<group>` is its id or its name (any case); a name two groups share is refused and the ids are listed. `create` takes two
to six bots, as the app does, and `--lead` makes messages that name nobody go to that bot first (`groups.context`, routing
`lead`). A bot the engine will not seat yet is named, with what to do (open boopis once so every bot is prepared). The text of
`send` may be `-` to read standard input.

`send` returns when the message is in the group. **A message never cuts the bots short:** the engine drops the answer of a bot
still working when a newer message arrives, so while the group's bots are at work (or a discussion is still going) the message
is held, as one written in the app is, and goes out when the discussion is over. `send` says it is held and who it waits for,
waits, then says it was sent. The hold is one for every client: the app's room shows the held message (where it can be taken
back or sent now), and the local API's room messages wait in the same place (`<app data>/room-holds.json`, `docs/LOCAL-API.md`).
Stopping the wait (Ctrl+C) leaves the message held: the app, or the next command, sends it when the group is free. If it is
taken back in the app, `send` says so (exit 1); if three hours pass, it is still held (exit 3).

A message that `@`-names a bot that exists but is not in the group reaches only the group's bots (the engine wakes nobody for
the other name), so `send` and `run` say so first, naming who is in the group and how to ask the other bot in its own chat (a
warning on standard error, or a `warning` object with `--json`), and then send it, as the app's composer does.

With `--wait` it follows the discussion, printing each bot's reply as it arrives, until the bots stop handing off (exit 0) or
the engine pauses at its limit (exit 3: use `run` to go on). `log` prints the conversation in the words the app uses: the
messages, and what happened to a turn (it failed, it was cancelled because a newer message arrived, a bot was not available),
the lead passing a message on, a stop, and a discussion that paused or settled, so the numbering (`--json`'s `seq`) has no
gaps a person needs. `--follow` keeps reading until you stop it (or `--for` seconds pass).

**Times** are printed in UTC and say so (`[23:46:17 UTC]`): boopis carries no time-zone database. `--json` has `at` (seconds
since 1970) and `time` (RFC 3339, `Z`).

## Run a task through a group

```
boopis run --group <group> "<task>" [--max-rounds N] [--timeout MINUTES] [--to-board <board>] [--file FILE] [--json]
```

The engine runs one discussion per message: the bots answer in rounds, and at its own limit (3 rounds or 10 messages by
default) the discussion pauses and the app shows a Continue button. `run` sends the task (through the hold, as `send` does: a
task written while the bots work waits for them, within `--timeout`) and, whenever the engine pauses,
calls `groups.continue` for another budget, for as long as the bots are still handing off, up to a cap of its own. It prints
every reply as it arrives and ends with one line that says why it stopped:

| Why | Exit | What it means |
|---|---|---|
| done | 0 | The bots stopped handing off. |
| cap reached | 3 | The engine paused and boopis's cap is reached. The group is paused where it is. |
| a bot needs you | 4 | An approval (or a retry) waits in the group. `run` never answers an approval for you: answer in the app, then run again. |
| error | 1 | A bot's turn failed (said in boopis's words, with what to do), or the group went quiet without finishing. The group's work is stopped. |
| timed out | 1 | `--timeout` (60 minutes by default) passed. The group keeps its place. |

**The cap.** It counts rounds in all, in the engine's budgets: with the engine's 3 rounds a budget, the default cap of 10
allows three continues. The order is the flag `--max-rounds`, then the group's own setting, then 10. A group's setting is made with
`boopis groups set <group> --max-rounds N`, with `boopis groups create ... --max-rounds N`, with `max_rounds` in a team
file, or in the app, in the group's settings.

**Why the cap is boopis's and not the engine's.** The engine has one pair of limits for every room
(`hosted_rooms.discussion.max_rounds` and `max_messages`, read once when its gateway starts, so a change needs the gateway
restarted) and nothing per room in a room's own state. A per-room value cannot be written where the engine reads it, so it is
boopis's: a small file in the app's data folder (`rooms.json`), read by the command line and the app, and enforced by `run`.
The engine's own limits are left as they are, so the app's pause and its Continue button keep working in every room.

**Handing the rest to a board.** With `--to-board <board>`, a run that stops at a cap makes one task on that kanban board,
assigned to the group's lead (or its first bot), whose body is the task and where to read the rest (the group's id), with the
discussion's id as the task's idempotency key so a second try does not make a second task. The board's own dispatcher runs it.
The engine's kanban cannot take "the remaining steps" as separate tasks: what is left is the bots' own words in a log, not a
list, and no command turns it into one. One task for the lead to split is what can be done truthfully. A board that does not
exist is refused (`boopis team apply` can make it).

## Run a task with one bot

```
boopis run --bot <bot> "<task>" [--max-turns N] [--timeout MINUTES] [--file FILE] [--json]
```

A single bot has no rounds. The engine has a goal mode for this: a task is kept as a goal, and after every turn the engine's judge
decides whether it is done; if it is not, the bot is taken through another turn, until the judge says done, the turn budget is spent,
or the goal is paused. `run --bot` starts that goal in a new session of the bot (the bot's own: its instructions, memory, skills and
model), keeps the bot working, prints each answer as it arrives and ends with one line that says why it stopped, with the same
exit codes as a group's run:

| Why | Exit | What it means |
|---|---|---|
| done | 0 | The judge says the task is done. |
| cap reached | 3 | The turn budget is spent and the task is not done. The goal is paused where it is. |
| a bot needs you | 4 | An approval waits in the bot's session (`run` never answers one for you: answer it in the app, in the bot's recent sessions, then run again), or the judge ruled the task blocked on something only you can give. |
| error | 1 | A turn failed or was stopped (said in boopis's words, with what to do), the bot ended a turn with no answer, or the judge could not run. |
| timed out | 1 | `--timeout` (60 minutes by default) passed. |

When a run ends for anything but done or the cap, the goal is paused, so the bot does not go on unattended after the command is gone.
The session is the bot's own, so the app lists it in the bot's recent sessions (`--json` prints its id as `session`). A goal the judge parks (it waits for a process or a delay) is waited out and judged again,
within the time limit.

**The cap.** It is the number of turns in all, the task's own first. The order is the flag `--max-turns`, then the bot's own
cap, then 10. A bot's cap is set with `boopis bots set <bot> --max-turns N` (and `default` to go back), with `boopis bots create
... --max-turns N`, with `max_turns` for the bot in a team file, or in the app, in the bot's settings sheet (the Run limit row,
which offers the default, 5, 20, 30, 60 and 100). Unlike a group's cap it is the engine's own number, `goals.max_turns` in the bot's
configuration, which `run` passes to the goal as its budget; a bot that has none runs for ten turns, and the engine's own default
(20) is not used.

**How it is driven.** The run does what the engine's own command-line client does with a goal (`session.automation`): it sets the
goal with the budget, submits each turn, and after it asks the engine's judge for its verdict and the goal's new state. Nothing
about done is inferred here: done, paused at the budget and blocked are the engine's own statuses, and a turn's failure is its
receipt's. With `--json` the lines are `started` (the session), `message` (`turn`, `who`, `text`), `continued` (`used`, `of`),
`parked` and a last `end` object (`stop` as for a group, with `session`, `turns`, `max_turns`, `messages`).

## Bots

```
boopis bots list [--json]
boopis bots create <name> [--role TEXT] [--soul-file FILE|-] [--model MODEL] [--shape SHAPE --color #rrggbb] [--governed] [--max-turns N] [--project FOLDER] [--json]
boopis bots set <name> [--role TEXT] [--soul-file FILE|-] [--model MODEL] [--shape SHAPE] [--color #rrggbb] [--governed|--ungoverned] [--max-turns N|default] [--project FOLDER|none] [--json]
```

Made and changed by the same operations the Bots form and `team apply` use, so a bot made here is the same bot (its home, its
plugin, its approvals). A new bot is ungoverned unless you say `--governed`, and governed needs a frontier model. `set` sends
only what differs: setting a bot to what it already is does nothing (exit 0). `create` refuses a name that exists and `set`
one that does not (exit 1). Because they go through the gateway, they attach to the running app's, which is where the secret
channel is.

**A model is checked before anything is written.** Its provider must be one the bot can reach: listed by the engine's
`model.options` in the bot's own scope (the inventory the app's model picker reads), which means its plugin is in the bot's
home and the sign-in or key it needs is there. Where the provider lists its models, the model must be one of them (an alias
such as `haiku` counts as the model it names today, as the picker counts it). Otherwise nothing is changed and the command
says which providers the bot can reach (exit 1). The engine checks the pick once more when it writes it, and writes nothing
when it refuses; the bot's configuration is then read back, so `changed` (or `made`) is printed only when the model really
is the one asked for. A new bot is made on the main profile's model and given its own once its home has its provider's
plugin (before that the engine cannot resolve the provider for it); a model the main profile cannot reach is refused before
the bot is made. The app's Bots page sets a bot's model through the same code (`bots/model.rs`), when a bot is made and when
its model is changed, and shows the same sentence when it refuses.

**An alias stays an alias.** A provider that floats short names (the Claude subscription's `haiku`, `sonnet`, `opus` and
`fable`) resolves them itself at every request, and each is the model the engine's subscription plugin gives it (`opus` is
Claude Opus 5.5 until an engine update). The engine writes the id an alias names today (`claude-haiku-5-5[1m]`), so boopis writes the alias back as it was asked, through the engine's own
`config set` in the bot's home: the bot then reads like the main profile, the team file and the app's picker, keeps
following its tier, and a team file exported and applied again finds nothing to change. A provider that does not float the
alias (an API key's) keeps the engine's id.

`--max-turns N` (1 to 1000) is the bot's own cap for `boopis run --bot`, and `--max-turns default` takes the bot back to the default
of 10. It is written where the engine reads a goal's budget: `goals.max_turns` in the bot's own configuration, by the engine's own
`config set` (and `config unset` for the way back), so the number is the bot's wherever it is run. `bots list --json` shows it as
`max_turns` (`null` when the bot has none) beside `default_max_turns`.

`--project FOLDER` is the bot's project folder (ADR-0049): the engine's `terminal.cwd` in the bot's own configuration, so its
sessions start there and read the folder's AGENTS.md or CLAUDE.md, from its next new session. A folder that is not there or
cannot be read is refused before anything is changed (exit 2); `--project none` takes it away.

## Teams

```
boopis team check <file>
boopis team apply <file> [--dry-run] [--prune] [--json]
boopis team export [--output FILE [--force]] [--json]
boopis team plan <file|-> [--reason TEXT] [--job ID] [--json]
boopis team apply --hash <plan_hash> [--json] [--progress]
boopis team undo <plan_hash> [--json]
boopis team retry <plan_hash> [--json] [--progress]
```

A team file holds a whole team: bots (role, instructions, model, look, skills, connectors, the Governed switch, `max_turns`, `toolsets`, `project`), rooms
(members, lead, purpose, max rounds), kanban boards (name, folder) and cron jobs (schedule, prompt, where the result goes,
paused). The format is [`team.schema.json`](team.schema.json); a complete example, the Paper Past team, is in
[`team-example/`](team-example/paper-past.yaml). A file with a mistake is refused whole: every problem is listed with where
it is, before anything is changed, and a key that does not exist is a mistake.

`apply` compares the file with what is there and prints a plan: `+` makes, `~` changes, `-` removes. It **creates what is
missing, updates what differs, and never deletes** unless you add `--prune`; `--dry-run` prints the plan and changes nothing.
A second `apply` of the same file finds nothing to do. Things are done in this order: bots (and their connectors), rooms,
boards, jobs. An action that fails is reported, what needs it is skipped, and the rest goes on, so running it again finishes
the job. Exit 1 when any action failed or the plan has problems.

`apply` is the owner's alone (B47, H5, ADR-0062): run by a process the engine started (its environment, or an ancestor's,
holds the engine's launch marker `BOOPIS_ENGINE_LAUNCH`), every form of it, `--dry-run` included, exits 2 with "A bot
cannot change the team. The owner applies plans in boopis." before the file is read. `check` and `export` stay open.

**Plans** (ADR-0061, `docs/specs/team-ops.md` section 3). `plan` merges a fragment of a team file over the team as it is
(nothing is removed; a fragment writes text, never the name of a file), checks it, plans it, and keeps the proposal in the
app's data folder (`house/plans/<plan_hash>.json`, 24 hours), printing the plan and its `plan_hash`. `apply --hash` applies a
kept plan after the same checks the app's hold runs: refused when it expired, when the team changed since it was made, or
when its file was edited; a snapshot of the team is written first. `undo` plans the way back from an applied plan to its
snapshot, kept to what that plan touched, as a new proposal applied by its own hash. `apply --hash` and `undo` are the
owner's (exit 2 for a bot's process, as above); with `--json` a refusal is `{"ok": false, "code", "message"}`.

`retry` tries a plan that failed again (ADR-0068): the plan's own file is planned again over the team as it is, so what was made
is not made twice, and what is still to do is kept as a new plan that names the failed one (`retry_of`, and the failed plan's
`successor`) and applied at once. It answers `nothing_left: true` when nothing is left to do. With `--progress`, `apply --hash` and
`retry` print one JSON line on standard output for each step before the last line (the plan): `{"type": "progress", "plan_hash",
"action", "id", "target", "name", "state", "reason"}`, `state` being `pending`, `making`, `made`, `failed` or `skipped`; `retry` also
prints `{"type": "successor", "plan_hash", "retry_of"}` once the new plan is kept.

What each part does:

- **Bots**, by name. A new bot is made the way the Bots form makes it: its profile, boopis's record (look, Governed switch),
  and everything a bot needs to run (plugins, its seat in groups, the model's provider). An existing bot is compared field by
  field (role, instructions, model, look, Governed switch, `max_turns`); only what is written in the file is compared, and only what
  differs is changed. A model is `opus` (the provider the app uses) or `provider/model`. Governed mode runs on a frontier
  model only, so asking for it on another is refused. `skills` are checked: a skill the bot does not have is reported (the
  store installs skills), one that is switched off is switched on. `connectors` are added when missing; one that is there
  with another command is left alone and said (change it in Settings > Connectors). Keys never go in a team file: a
  connector's `env` is for plain values only, and keys belong in Settings > Connectors, which keeps them in the keychain.
  `toolsets` is every engine toolset the bot has on; the others it lists are switched off, the same for its chats, kanban
  workers and room turns, from its next new session (a bot not said keeps what it has; a new one gets its role's defaults,
  `apps/shared/data/bot-skills.json`'s neighbour `bot-toolsets.json`). `project` is the bot's project folder: its sessions
  start there and read the folder's AGENTS.md or CLAUDE.md; a folder that is not there is refused. Export writes both.
- **Rooms**, by name (or by `id`, to adopt a room that exists). A room's members cannot be changed once it is made, so a
  roster that differs from the file is a note, not a change; make a room under another name to have a different one. `lead`
  and `purpose` are updated, `max_rounds` is boopis's cap.
- **Boards**, by slug, through the engine's own `kanban boards` commands: made when missing, name and folder updated.
- **Cron jobs**, by bot and name, through the bot's own `cron.manage`. A job whose schedule, prompt or delivery differs is
  made again, so it gets a new id; a job that differs only in `paused` is paused or resumed. `room: <name>` (with `as: <bot>`,
  the job's bot by default) is written for the engine as `room:<id>@<bot>`; `deliver:` writes a target as the engine does.
  The engine lists a job's prompt to 100 characters, so `apply` and `export` read the whole text from the bot's
  `cron/jobs.json` (read only). Where that file cannot be read, a prompt is compared by its start, and `export` says so.
- **`--prune`** removes what is there and not in the file: bots and boards are archived (a bot can be restored), a room is
  disbanded (permanent), jobs and connectors of the bots in the file are removed. The plan shows every one first.

`export` writes what is there as a team file, with every bot's instructions and every room's purpose written into it, so the
file is one piece. It writes a bot's skills only when the bot has some the default profile does not, and never a connector's
environment values (the engine does not list them). Exporting and applying the result to the same machine finds nothing to do.

## For scripts

`--json` prints one object per line. `groups send` prints `held` (with `waiting_for`, the bots at work) when the message waits,
then `sent` (or `still_held`). `run --group` and `groups send --wait` print `held`, `sent`, `message`, `continued`, `note` and a last
`end` object (`stop` is one of `done`, `cap_reached`, `paused`, `needs_owner`, `error`, `timed_out`, with `rounds`,
`continues` and `messages`); `run --bot` prints its own, as said above. `team apply --json` prints a `plan` object and then an `applied` object. The exit code is the
same as without `--json`.
