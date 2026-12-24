# Plugin notes: why, where the code cannot say it

Read the section of the part you are changing. Each entry is a fact about the engine, the operating system or a tool that cost someone time to learn, or a choice whose reason the code does not show. What the code does is in the code. When a fact stops being true, delete it.

The engine facts were checked on Hermes v0.23.2. Check them again when the pin moves.

## The engine's hooks and sessions

- `ctx.dispatch_tool` runs no hooks and passes no `parent_agent`. Pass `parent_agent=agent.subagent_lifecycle.get_active_subagent_parent()`; it is bound in tool handlers, in a turn's hooks and in `subagent_stop`.
- `delegate_task` takes no toolsets for one task. A child inherits its parent's minus `delegate_task`, so a worker sees `dispatch`. The policy refuses it.
- A child is its own session. `subagent_start` fires on the launching thread after `route_task`, with `child_session_id`; the child's hooks carry that id. No `post_tool_call` fires for a child's tools, so a worker's `tool.called` is written by the tool handlers, and by `pre_tool_call` when the call is blocked.
- `subagent_stop` has no `child_subagent_id`. Its `child_summary` is the worker's own claim, not a verdict.
- A child's first message is `CONTEXT:` then `TASK:`, and plugin prompt sections are drawn for children too.
- Completions that arrive together reach the orchestrator as one turn.
- `post_api_request.usage` already leaves cached input out of `input_tokens`. Do not subtract it again.
- `pre_llm_call` fires once per user turn and `pre_api_request` cannot block. So the session's cost cap is checked per turn, and one long turn can pass it.
- A `pre_tool_call` that answers `approve` waits at the engine's own gate, which the app, the local API and chat platforms all see. Under yolo, `approvals.mode: off` or an approving cron mode that gate answers without a person and fires no `post_approval_response`. A person's answer fires it with `pattern_key` `plugin_rule:<rule_key>`.
- Approvals in one batch are asked one at a time, so the next `pre_tool_call` comes after the answer. The cap per run pauses there.
- The engine ends a plugin's callback after 30 s, so a long wait belongs to the gate, never to the callback. A held call whose wait runs out is held again by the next call.
- The engine shows no approval for a child whose dispatching turn has ended (`tools/approval_notify_lease.py`): in the desktop's sessions it refuses the call. So a worker's `ship` and `exec` ask with boopis's own form, from the tool's handler (`governance/consent.py`), and `policy.check` marks that decision `asked_by_tool`. The handler asks the policy again, so a call that reaches it without an answer is refused. Any other tool of a worker that needs a yes is still refused by the engine.
- The app's gateway outlives the app, and the next start restarts it. The engine then waits up to 30 s for a child that still runs (`gateway/run_shutdown.py`). So a worker's question looks for the app on the host's secret channel every second (`ping`, which reads no secret) and ends as unanswered after two misses. Only a channel that has answered this engine can go: the look before a question opens finds that out. Where it never answered (the host goes on without it when it cannot start), answers slowly, or no app started the engine, the question waits its full time.
- A ship can outlive its tool call: 300 s for the answer, then the gate. `subagent_stop` waits for it, because the next tier must not start while a change is being checked.
- A plugin tool the engine has not heard from is ended after about 420 s. Keep `exec.max_timeout_ms` under it.
- A session's folder is not known before its first prompt. `ctx.session_cwd()` is right only inside a turn and in the prompt section's `info`. In an RPC or in `on_session_open` it is the profile's terminal folder, so RPC says `null`.
- The prompt section runs at the first prompt, before `on_session_start` and `pre_llm_call`. `on_session_end` fires every turn; `on_session_finalize` ends a session.
- `session.create` takes `toolsets: ["boopis"]` only once a tool is registered in that toolset.
- `agent_loop_stopped` does not fire for the desktop gateway's `session.interrupt`. An interrupted exec call arrives as `post_tool_call` with status `cancelled` while its handler still runs, and only for the root session.

- The engine's transcript does not say which model wrote a reply. The turn book beside the ledger does; the ledger itself keeps contraprova's format and gets no such field.
- Room turns, scheduled runs and card workers run where the host's own links do not see their tools. `activity.py` tells it from the hooks.

## Settings the plugin depends on

The host's setup applies three, without a question (ADR-0014, amended 29 November 2026; `SETUP_SETTINGS` in `apps/desktop/src-tauri/src/bots/mod.rs`):

- `tools.tool_search.enabled: "off"`, so that `pack`, `ship` and `dispatch` are shown directly.
- `delegation.backend: boopis`, so that an attempt can be sent to its tier's model.
- `plugins.entries.boopis.allow_gateway_injection: true`, so that a blocking Claude Code Stop hook and a late form answer can start a turn. Without it the block is logged and dropped.

## Permission

- The filesystem is never walked to find denied files: a walk slows every search and would refuse large projects. A folder that is, or holds, a denied place is refused whole, because `search_files` and `pack` cannot leave a file out. So a project at or above the Hermes root cannot be searched.
- One exception: a pattern in a shell command or a tool's path. The folders it names are listed, as the shell lists them, because a file denied by its name can be in any folder and only the disk says whether the pattern finds one. A `**` followed by a name goes through every folder below, and only when that name could be a denied one. At most 100,000 entries are read for a call, where a link counts as five because it is followed; above that it is refused. A folder that is there and cannot be listed is refused as well.
- A listing answers only for the disk the call runs on. When a bot's shell is in a container or on another machine, nothing of this computer is listed: its patterns are compared with the known places alone. Otherwise a refusal would tell that bot what this computer holds. `pack` and the other tools that run here list only inside the project, for the same reason.
- What that refuses: `*` in a folder that holds a denied file, or a link to one. The message says to write out the names.
- Our tools do not follow a symlink inside a searched folder, and reading the link directly is refused.
- Command lines are read for denied paths word by word, following `cd`, with a name the shell completes read as anything it could become. That is best effort. The boundary is the host's check of who is connecting.
- A deny or ask rule on a bare command name, such as `Bash(curl *)`, matches that command by the last part of its path, so it holds for `/usr/bin/curl` and `./curl` too. This goes for boopis's own rules and for a project's Claude rules, and is stricter than Claude Code (the owner, 24 December 2026). A rule that names a path is about that path. Such a match never turns a refusal by default into a question. An allow rule, and the `if` of a hook, which can allow, match only what is written, because any program can be called `git`.
- Patches are read with the engine's own V4A grammar, copied from its `tools/patch_parser.py`, on every line and not only between Begin and End. A `***` line outside the grammar blocks the call, since its target cannot be known. Move the copy with the pin.
- In governed mode a tool that takes a URL counts as network. An exec cell may not call one while `exec.network` is off, or the plugin would lend the cell the network its sandbox denies.
- `policy.governed.command_is_read_only` is kept strict for other uses. Governed mode does not ask it: a review got past it through `xargs`, `printf -v`, `sort --compress-program` and `file -C`.
- `pack`'s `diff` and `log` run git with the repository's hooks, fsmonitor, filter drivers, textconv and external diff switched off. Each of those is a program the repository's own settings can name, so a read would run its code.
- Where a gateway has no host-ops channel (Windows, or a gateway the app did not start), `bots.write` and `budget.set` are not held to an owner's grant. `rules.grant` is always refused there.
- A bot's record that cannot be read refuses its calls. A rules file that cannot be read holds every call; no file means the shipped defaults.

## The cascade

- The plugin starts the next tier when the worker's `subagent_stop` fires, and no model is asked. The worker cannot claim success, because the gate's verdict is read from the ledger, and the orchestrator can neither stop early nor pick a tier. Having the orchestrator call `dispatch` again would make every climb depend on a model remembering to.
- That works because the orchestrator's agent is still bound in that hook, on the child's thread. It needs `plugins.isolation: in_process`.
- The completion of a blocked attempt is stopped in `pre_llm_call` while the next tier runs, so it costs no model call. A completion that is not recognised (`ASYNC DELEGATION` in the message) costs one turn.
- A block for scope or a protected path alone earns one more try at the same tier. Every other block climbs.
- The ledger is the state and `state.replay` rebuilds attempts, so no second copy can drift. A task that ends unsolved is closed with `task.closed`. A task with no verdict gets no `outcome.scored`: nothing was scored.
- A tier's `max_tokens` is recorded and not applied, because the engine's delegation has no such key.

- A tier names a provider the engine knows by name. A child routed to the bare `custom` provider went to another endpoint.
- The next tier gets the findings and the rejected change, never the transcript: that is the policy contraprova measured.

## The ship gate

- The real workspace is not mounted at all. Landlock cannot hide a file inside a folder it grants.
- Dependency folders (`node_modules`, `vendor`, `.venv` and the like) are links in the copy to the real folders, mounted read-only. One that is itself a link, or resolves outside the workspace, is refused. A secret file inside one can be read there, because a read-only mount cannot filter.
- `target` beside a `Cargo.toml` is left out, so cargo builds from nothing on every ship.
- `.git` is given only with the project's trusted `gate.git: true`: its config can hold an address with a token.
- Which files are secret comes from `data/never_pack.json`. The protected-path list is not the source: its other half, `tests/**`, is what the gate runs.
- A program's prefix is mounted only when it looks like one. `~/.local` never is, although `~/.local/bin` is on `PATH`.
- Caches are mounted by tool and never as all of `$HOME`: cargo's registry and git folders without `credentials.toml`, npm's `_cacache`, pnpm's store, Go's module cache. yarn, pip and uv caches are not covered: install into the project.
- cargo needs a home it can write, so it gets one in the scratch folder whose entries link to the real caches. A rustup proxy also needs `RUSTUP_HOME`.
- A checkpoint commit is boopis's, under boopis's own name and address, given for that one command. The person did not make it, and a machine without a git identity must have Undo too.
- Before a ship writes, the bytes it will change are stored in the repository. Where they differ from the last checkpoint, a commit "before boopis ship" holds them. Without it an Undo put back the last commit and lost what the person had not committed.
- A ship whose checkpoint fails still stands. The app says it cannot be undone.
- A repository's clean filters are switched off when the folder's state is read, as they are for `pack`: a filter whose program is missing made every Undo fail.
- A rewind is not gated: a failing gate would keep the person in the state they want to leave.
- A command that names nothing runnable is a failed gate, not a missing sandbox. A sandbox that fails while running restores the ship and records no verdict.

## exec

- A rule such as `Bash(rm *)` applies to `harness.sh` as it was typed. It is an audit trail, not a boundary: a cell can start any program with `subprocess`, open any file its sandbox grants, and a hostile kernel can report another command than the one it runs. The boundary is the sandbox. A rule meant to guard a secret must not rely on exec.
- `harness.tool("terminal", ...)` in an ungoverned session is the engine's own terminal, outside the sandbox.
- `harness.sh` runs inside the kernel's sandbox. A second `sandbox.run` would hold one of hx's few request slots for each command. Running the command from the plugin was rejected for the same reason, and would still not cover `subprocess`.
- Claude Code hooks run for kernel calls through `Bridge.run_tool_event`. PostToolUse does not run for `harness.sh`, whose output the plugin never sees.
- An `approve` answer is a refusal inside a cell: a cell cannot ask a person.
- A cancel stops the cell and keeps the kernel. A cell that never yields cannot be cancelled, so the kernel is killed after the timeout and `kill_grace_ms`, its variables are lost, and the next answer says so.
- A grandchild that calls `setsid` outlives a cancel. It ends with the kernel where the host has a PID namespace.
- The channel's socket is not under `TMPDIR`. The engine points that into its own home, and the path passed the 107 bytes a Unix socket path can hold, so every kernel failed to start (B29).
- A Python managed by uv lives outside `/usr`. It runs because its real folders are mounted through `runtime_ro`, which hx checks.
- The spill files in scratch hold raw output. Only what leaves is redacted.
- Windows has no channel yet, so the tool is hidden there.

## Secrets and sign-ins

- The engine runs a secret source only when its section says `enabled: true`. A key therefore needs three settings: `providers.<name>.key_env`, `secrets.boopis_host.env.<VAR>` and `secrets.boopis_host.enabled`.
- The engine reads its sources once per process. A key saved later applies at the gateway's next start.
- The channel's address and token arrive in the gateway's environment. The plugin removes the token at load, so nothing the gateway starts inherits it.
- With no host the source answers `NETWORK` and the engine keeps its own `.env`.
- A secret's value never passes through a form: `form.submit` refuses one without repeating it, and the plugin asks the host whether a key exists, never for the key.
- A sign-in is one row of the engine's credential pool, typed as a key so that the engine never refreshes it. A refresh token never reaches the plugin.
- The host keeps the refresh token because each use replaces it: with two holders, one of them would sign the person out.
- SuperGrok's row goes to the engine's `xai-oauth` and not to `xai`, or a signed-in person and a person with a key would share one slot.
- Copilot's row holds the raw GitHub token: the engine's own Copilot plugin exchanges it.
- Loading the pool reads secrets, and on a gateway that serves several profiles the engine refuses that outside a scope. The background thread is outside every turn, so it binds the root profile's scope itself. While the host holds no sign-in and the stored pool has no row of ours, the pool is not loaded.
- `on_human_input_request` carries no prompt id, so the plugin does not mirror the engine's own questions. The window answers those.
- Open forms are kept in memory, and a restart forgets them.

## Blanks

- `leave_blank` holds its handler until the answer, the wait or the end of the turn. A late answer that equals the guess sends nothing. A different one is returned to the client as one correction message, never through `ctx.inject_message`.
- A bot never has the toolset `boopis_blanks` (`bot_refused_toolsets`), because it asks through the engine's `clarify`, which its screen ask also uses.

## Bots and their work

- A room member has the kanban tools and not the engine's guidance for card workers. The hand-off skill gives it that guidance.
- The dispatcher starts a card without `parents` at once, whatever its text says, and `kanban_link` is refused once the child runs.
- A bot has one set of toolsets, written for `cli` and for `api_server`: a room's turn reads the second. A card's worker gets the kanban tools whatever the profile says.
- A bot's cap per run is checked before each tool call, since `pre_api_request` cannot block. A run passes its cap by at most one model request and the closing reply.

## Hooks of other harnesses

- The bridge registers its own callbacks and never writes `hooks:` in the engine's configuration, which has other matching and consent. So no hook fires twice.
- A hook's hash leaves out the files its tools load, such as `package.json`: people edit those every day, and a question each time teaches them to click through.

## Mods and the store

- A mod's request goes to the address that was checked, never to the name again: a second lookup can answer a private address.
- The sandbox ends a worker after an hour, so its replacement is started before that.

- A host call that waits for `mods.*` waits for the worker that is waiting for it. A thread of its own draws.
- A tree's hash sorts paths by their parts, as Python's `Path` does, not as strings. The host's Rust code must match; `apps/shared/data/store.golden.json` pins both.
- A plan holds no time and no staging path, so that `prepare` and `confirm` make the same hash.
- An engine plugin's plan cannot be rebuilt from the engine's report, so `prepare` keeps the hash it gave and `confirm` accepts only that one.
- An install undoes every step on a failure, and the earlier version comes back. If the engine refuses to switch the plugin on, it stays installed and off, and the receipt says so.
- An update withdraws every project's approval, because the content changed. A rollback gives back what that version was approved for.
- `compat/activation.plugin_refusal` is where the store's switch, the kill list and the approval decide whether a plugin's hooks run, even when the engine still says enabled. It is asked at the start of a session and again before each hook runs. What follows from the default mode is asked at the start only, because a setting for new sessions must not reach into a running one. It does not read the plugin's files again: only the script a hook runs is checked then.
