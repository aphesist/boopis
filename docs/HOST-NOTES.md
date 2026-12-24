# Host notes: why, where the code cannot say it

Read the section of the part you are changing. Each entry is a fact about the engine, the operating system or a web view that cost
someone time to learn. What the code does is in the code. When a fact stops being true, delete it.

## The engine's gateway

- The engine allows one gateway per OS user and keeps that lock in `~/.local/state/hermes`. The bundled engine gets its own lock folder,
  or the person's own Hermes would refuse it ("a gateway already owns this host", exit 75).
- That lock folder is also how a gateway from an earlier run of this install is recognised as ours, and so may be stopped when idle.
- Python imports lazily. A gateway left running over a replaced plugin runs two releases at once, so the plugin is replaced only while
  the gateway is stopped.
- Whether the plugin is current is judged by its content. Its version stayed 0.1.0 through many releases and upgrades never landed.
- The engine counts chats, rooms, cron and background work as running, but not kanban workers: they are separate processes and are asked
  about separately.
- `config.set` over the gateway takes only display and session keys. Other settings of the bundled engine are read from its
  `config.yaml` and written with `PUT /api/config` on the running gateway, as Hermes Desktop does: one start of its command line costs
  0.6 s, and a first run needed 107. That route answers `ok` even for a key it dropped, so the file is read back and what is not
  there goes through `hermes config set`.
- A command with no secret channel (`boopis team apply`) knows this install's engine by its lock folder. That proof is for writing
  settings and reading boards only, never for the secret store or the host-ops channel; look at it again before a credential goes there.
- The engine reads YAML 1.1, where a bare `off`, `010` or `1:30` is not text. A file that holds one is left to the engine to read.
- The engine answers the requests of one link one after another, in the order they were sent. `model.options` takes 1.3 s or more on a
  fresh home, and everything sent after it waits for it, so the app asks for it once its other first reads are answered.
- The engine builds its web app (about 700 routes) on its first HTTP request or right after it is ready, and imports its socket code at the
  first link. Both hold up whatever is asked meanwhile, and neither can be moved from outside.
- The engine copies the model-provider plugins to a new folder under `/tmp` at every start and compiles them there again, so the app's
  cache gains files under `pycache/tmp/` with each start. Nothing removes them.
- The engine asks for `hx` while it starts and keeps the answer for 30 s, so `hx_path` is written before it starts.
- The plugin looks for a sign-in every 30 s. Asked for an account's models before that, the engine answers with an offline list that
  names none of the models we want, so it is restarted first.
- What the engine takes only as it starts: secrets, sign-ins, its environment, plugins and connectors. Setup skips the restart only
  after writing keys in `READ_WHEN_USED`; before adding one, read where the engine uses it (`tests/e2e/test_settings_e2e.py`).
- `config get` shows a key's reference masked. Copying what it prints breaks the reference.
- `reload.mcp` resets the prompt cache, so it is never called. Open sessions keep their tools.
- `mcp.servers.remove` leaves the server's sign-in tokens behind; `hermes mcp remove` takes them too.
- A key saved after the gateway started is read only when it next starts.
- Starts and stops of the engine take turns (`hermes/lifecycle/turns.rs`), and one start serves everyone who asked before it. Two at once
  made two gateways, one of which found the other and quit; after about six starts in two minutes the engine itself waits 10 s.
- While setup runs, the app's own links wait to dial (`endpoint::Gate`). "Later" lets them in before it asks for the free models, which
  is a network call no engine restart depends on.
- A session freezes the default model when it is created. With none set it freezes "none", and the first message is refused with
  `invalid policy`.
- In a room the engine drops the answer of a member still working when a newer message arrives.
- It sends no tool event for a call that was blocked, so the plugin reports it.
- `session.interrupt` stops only the generation it is given; without one it answers `stale_generation` and nothing stops.

## The secret channel

- A token alone proves little: any process of the same user can read it from `/proc/<pid>/environ`. The kernel's answer about who is
  connecting is the real check.
- The gateway reads its secrets while it starts, before the host has seen it. A process below the launcher is admitted during that call
  only.
- The launcher is matched by pid and start time, not by executable: it is a shell script that becomes Python. Matching the executable
  refused the first read, and a server that needed a key at start failed for good.
- On macOS the engine starts its daemon as a launchd job through `osascript`, so it never descends from the launcher. There the parent,
  the start time and the token are all required.
- The engine passes its environment to its children, so the plugin removes the token when it loads.

## Sign-ins

- ChatGPT's refresh token works once, so only the host refreshes it. The engine gets the access token alone.
- `claude auth login --claudeai` is the subscription; `--console` bills API use. Its printed fallback link needs a code the host cannot
  give, so a sign-in whose browser never opened ends at the timeout.
- The Claude desktop app's own copy and its `WindowsApps` alias are not the command-line tool.
- Fable bills usage credits from its first request on a Pro plan.

## Web views and windows

- Tauri's Channel runs one script per message and never pushes back. Frames are sent in acknowledged batches so that a busy page leaves
  them in our bounded queue. Without that, page stalls of up to 8 s were measured with the queue looking empty.
- WebKit's "unresponsive" flag never rises for an idle window whose web process hung. The page's own heartbeat covers that.
- `WEBKIT_DISABLE_DMABUF_RENDERER=1` means no acceleration at all. `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1` keeps it and copies frames.
- `busctl` is run by absolute path with an empty environment, and only listed variables are taken from switcheroo-control: its EGL vendor
  file is never used (ADR-0025).
- Windows 11's Snap Layouts flyout cannot open from a web view's button. Win+Z opens the same layouts.

## The microphone

- macOS ends a process that asks for the microphone with no usage sentence in its bundle, so a test or `cargo run` never asks.
- A Windows privacy setting that is off looks like digital silence, not like an error.
- whisper.cpp is built for AVX2, FMA, F16C and BMI2; the loader refuses other processors in words.
