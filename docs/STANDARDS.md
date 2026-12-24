# boopis engineering standards

How code is written here, and why. This records decisions; it is not proof of what the code does. Check a line against the code before you rely on it. If a line is stale, fix it. If a rule no longer makes sense, say why and what you would do instead, and wait for the owner before you build on the opposite. The section and rule numbers are cited from code, so keep them.

The four goals, in order when they conflict: **security, correctness, performance, readability**. Updatability is a constraint on all four, not a fifth goal.

## 1. Rules that apply everywhere

1. **One implementation per concern.** Before writing a helper, look in the shared modules (section 9). If it isn't there and two places need it, it goes there.
2. **Hermes conventions first.** Where Hermes has a convention (manifest fields, hook names and kwargs, config keys, registries, `<plugin>:<skill>` namespacing, JSON-RPC style), copy it exactly. Invent only where Hermes has nothing.
3. **Never patch upstream.** No monkeypatching Hermes, no imports outside Hermes's public plugin API (`hermes_cli/data/plugin_api.json`, `ctx`, documented ABCs).
4. **No fabricated output.** Never return a success, number or result that didn't happen. Test doubles live only in test code or a `dev-fixtures` feature, never as an error fallback. Unknown is reported as unknown.
5. **Fail closed.** A permission, policy or gate check that errors or times out denies.
6. **Data, not constants.** Model ids, prices, ladders, protected patterns, timeouts and limits come from config or tables with defaults, never from literals scattered in code.
7. **Versioned persistence.** Everything written to disk or wire carries a schema version and has a migration path.
8. **Small units.** A function fits on one screen (about 60 lines), and a module holds one concept. `scripts/check-structure.mjs` holds TypeScript files to 400 lines and Rust files to 600. A topic that outgrows a file becomes a package with a facade (Hermes's `<stem>/__init__.py` rule; in Rust, `mod.rs` re-exports).

## 2. Configuration

- **One schema per config surface**, with a JSON Schema as the source of truth: plugin settings (`plugin.yaml` `config_schema`), project settings, host settings, UI preferences. Types are generated from it.
- **Where config lives:**
  - plugin settings: Hermes `config.yaml` under `plugins.entries.boopis.settings`;
  - project settings: `<project>/.hermes/boopis.yaml` (trust-gated);
  - host settings: the app's config dir;
  - UI preferences: the app's store.
- **Secrets never live in config files.** The host keeps them in the OS keychain or, on Linux where no keychain answers, in an encrypted file (ADR-0068). Hermes's own `.env` holds secrets only, following Hermes's policy.
- **Precedence**, highest first: managed (`/etc/hermes`, platform equivalents), project-local, project, user, plugin defaults. Lists merge, scalars override. For permissions, deny beats ask beats allow, whatever the source.
- **Environment variables:** what a person sets belongs in settings. A variable is for a developer, a test or a machine whose window will not open. A new one is added here:
  - the app: `BOOPIS_HERMES` (which engine), `BOOPIS_RENDERER`, `BOOPIS_GPU`, `BOOPIS_FPS`, `BOOPIS_MOTION` (`full`, `dip` or `none`: how a layout change is shown, whatever paints the window);
  - the terminal and the installers: `BOOPIS_NO_ANIMATION`, `BOOPIS_VERSION`, `BOOPIS_API_URL`, `BOOPIS_BASE_URL`, `BOOPIS_OWNER`, `BOOPIS_REPO`;
  - set by the host for the programs it starts, never by a person: `BOOPIS_SURFACE`, `BOOPIS_ENGINE_LAUNCH`, `BOOPIS_HOST_SECRETS_*`, `BOOPIS_HOST_OPS_*`.
- **Validate config at load,** with a precise error (file, key, expected, found). Never half-apply a config.

## 3. Errors

- **Rust:**
  - each library crate has one `Error` enum (`thiserror`, `#[non_exhaustive]`) and `type Result<T> = std::result::Result<T, Error>`;
  - `anyhow` only in binaries' `main` and tests;
  - no `unwrap`/`expect`/`panic!` in non-test code, except proven invariants (static regex compilation). Clippy denies all three; an exception is an `#[allow(..., reason = "...")]` that says why it can't fail.
- **Python:**
  - one exception hierarchy rooted at `BoopisError`, with subclasses per area;
  - tool handlers never raise to Hermes: they return a JSON error object;
  - hooks catch, log and return the fail-closed answer where the hook is a policy hook.
- **TypeScript:** errors are typed values (`Result`-style unions) at module boundaries. `throw` only for programmer errors.
- **On the wire,** every error is `{code, message, data?}`. Codes are stable, namespaced strings (`hx.ship.aborted_before_write`, `hx.gate.blocked`, `hx.policy.denied`, `hx.config.invalid`) listed in `docs/PROTOCOL.md`. JSON-RPC numeric codes follow the spec (-32600 to -32603), and application errors use -32000 with the string code in `data.code`.
- **Two kinds of failure, never mixed:** a *tool outcome* (the tests failed, the edit didn't match) is a successful call whose result says so; an *infrastructure failure* (`hx` crashed, a timeout) is an error.

## 4. Logging, tracing and telemetry

- **Rust:** `tracing`, structured fields, one span per request and per session (`session_id`, `turn_id`, `tool_call_id`). **Python:** stdlib `logging` through Hermes's logger conventions, the same field names. **TypeScript:** a single `log` module that forwards to the host.
- **Levels:** `error` = needs action; `warn` = degraded; `info` = lifecycle (start, attach, version); `debug` = per request; `trace` = payloads, off by default.
- **Redaction:** every log line passes the shared redactor (section 9). Prompts, file contents and tool payloads never go above `trace`.
- **Where logs go:** files in the profile's `logs/boopis/`, rotated at 10 MB with 5 kept.
- **No telemetry leaves the machine.** The ledger is the record of work. Logs are for debugging.

## 5. Security

- **The single permission authority** is the plugin's policy (inside Hermes's `pre_tool_call`) for agent actions, and the host for machine actions. Nothing an agent reads can change either. Outside content is labelled as data in prompts and can never raise a permission.
- **Paths:**
  - every path from an agent or a project is resolved against a root with capability-style APIs (`cap-std` in Rust; `os.open` with `O_NOFOLLOW` plus `realpath` checks in Python);
  - absolute paths, `..` segments and symlinks that escape the root are rejected;
  - writes are atomic: temp file in the same directory, fsync, rename, preserving mode.
- **Processes:**
  - never build a shell string from untrusted input: arguments as vectors, `shell=False`;
  - child environments are built from an allowlist, never inherited wholesale (API keys stripped by default);
  - process groups are killed on cancel;
  - every child has a timeout and an output cap.
- **Network:**
  - local services bind to `127.0.0.1` only, behind a 32-byte random token compared in constant time;
  - `Host` and `Origin` checks against DNS rebinding;
  - the sandbox's network is off by default, and a new host is an approval.
- **Secrets:** kept by the host (section 2); redacted by pattern and entropy in pack, logs and the ledger; `.env`, key and credential files are never packed or sent.
- **Trust:** a project's hooks, MCP servers and plugins don't run until the user trusts the project. Plugin installs show their contents and pin a version and hash.
- **Tauri:**
  - strict CSP (no `unsafe-eval`, no remote scripts);
  - capabilities list exactly the commands each window uses;
  - every command validates its input as untrusted;
  - the webview never receives tickets, tokens or keys.
- **Dependencies:** nothing in CI checks advisories or licences yet, so check both when you add one. Licences allowed: MIT, Apache-2.0, BSD, ISC, MPL-2.0, Zlib, Unicode; the Unlicense for the two crates ADR-0059 names (`whisper-rs`, `whisper-rs-sys`). GPL family only with an ADR.

## 6. Performance budgets

**Measured.** Each has a command that fails, or reports, when the number is passed.

| What | Budget | Measured by |
|---|---|---|
| UI motion (dock, orbs, transitions, scrolling, streaming) | **the display's full refresh rate, 120 fps on a 120 Hz panel**: every frame under 8.3 ms, no frame over 16.7 ms, in the shipping engine (WebKitGTK on Linux). 60 fps is the floor only where the machine forces it (CPU renderer, or WebKit's fixed 60 Hz timer); ADR-0025 | `apps/desktop/ui/tests/perf/run.mjs`; CI's `journeys` job reports and does not block (`Q4_BLOCKING`) |
| Plugin import inside Hermes | < 150 ms (lazy-load heavy modules) | `plugins/boopis/tests/test_register.py`, in CI |
| Attach to a running gateway | < 300 ms | `apps/desktop/src-tauri/tests/live_gateway.rs`, which skips without a Hermes install |
| Host proxy overhead per frame | < 1 ms p95 | the same test |
| `pack` on a 100k-file repository, warm `hx` | < 300 ms p95 for a search; < 50 ms for a known file range | `cargo test -p hx-pack --release --test perf -- --ignored --nocapture`, by hand |
| `ship` validate + journal + apply, 10 files | < 100 ms, excluding the gate | `cargo test -p hx-txn --release --test perf -- --ignored --nocapture`, by hand |
| A mod | start 50 ms, event 1 ms | `cargo test -p hx-mods --release --test perf -- --ignored --nocapture`, by hand |

**Goals.** Nothing measures these yet. Do not quote one as a result.

| What | Goal |
|---|---|
| App window to interactive (Hermes already running) | < 800 ms |
| Ledger append (lock, verify tail, fsync) | < 5 ms p95. Verification is incremental: tail hash plus periodic full verify, never a full re-read per append |
| Idle memory: host + UI, private (what the app itself holds; the web view's shared libraries, about 170 MB, are not counted) | < 250 MB |

Motion rules (ADR-0025):
- Animate only `transform` and `opacity` (and `filter` where needed) on composited layers, so the compositor thread runs the motion and a busy main thread can't drop it. Springs become CSS `linear()` curves or Web Animations, not per-frame JavaScript. One exception (owner Q-7, 4 December 2026): a kit control's hover, press or focus colour (`background-color`, `color`, `box-shadow`) may fade over `--dur-out` or `--dur-1`; the R1 guard names it.
- Under reduced motion nothing that moves snaps: it dips (R10). One exception (lead, 4 December 2026): meters step under reduced motion. Only the kit progress bar's fill (`ui/src/components/v7/progress`) may step to its value; the R10 check names it (`R10_METERS` in `tests/perf/journey-run.mjs`) and nothing else.
- How G2's 24 px limit is read (lead, 4 December 2026): "A frame counts as a snap when its displacement is over 24 px and either neighbouring frame moved less than a quarter of it, or when the move takes fewer than 3 frames from start to rest. Continuous motion over 24 px a frame passes only if it rises and settles across at least 3 frames on each side of the peak." Read as (lead, 4 Dec): at least 3 moving frames (over 0.5 px) on each side of the peak, not a strictly monotonic rise and fall. The Smooth spring peaks about 27 px a frame on the 356 px details pane and passes; the faults it catches are one-frame jumps of 157-700 px. `tests/perf/snap.js` implements it.
- Per-frame JavaScript is the exception (the orbs' drawing), and it runs off the main thread where the engine allows it (OffscreenCanvas in a worker).
- No layout reads inside a frame, and no style recalculation of large subtrees during motion. Layout and style are read, then written, through the layout scheduler (`ui/src/core/frame`: `read(fn)`, then `write(fn)`; a read asked for during writes waits for the engine's layout), never read between writes in a handler (R6).

General rules:
- no blocking I/O on an async executor (`spawn_blocking`) or on the UI thread;
- stream large outputs instead of buffering them;
- cap everything that grows (output, history, caches) with a stated limit;
- cache only with an invalidation rule, held by a test.

## 7. Wire protocols

- **JSON-RPC 2.0 everywhere** (Hermes's style): requests, responses, `event` notifications carrying `{type, session_id, payload, seq}`.
- **Types are generated, never typed twice.** `hx`'s come from `crates/hx-proto/schema/hx-v1.schema.json` (`scripts/gen-hx-types.py`), the window's commands from the host's Rust (`bindings.ts`), and CI fails on a stale file. The plugin's RPC has no schema file: `docs/PROTOCOL.md` is its contract.
- **Names:** methods `area.verb` (`ship.apply`, `blank.fill`), events `area.noun_or_past_participle` (`blank.opened`, `ship.completed`), fields `snake_case`.
- **Additive evolution:** new optional fields are fine; removing or renaming one is a new method or event name, with the old one deprecated for at least 2 minor releases. Unknown fields are ignored on read (Hermes's manifest rule).
- **Capabilities:** every peer advertises capability strings in its describe call. Features are gated on them, never on version numbers.
- **Time** is RFC 3339 UTC with milliseconds and `Z`. **IDs** are UUIDv7 strings unless a format (contraprova, Hermes) dictates otherwise.

## 8. Language rules

**Rust**
- Async on `tokio` with only the features a crate needs. Cancellation through `CancellationToken`. Every external await has a timeout.
- Serde: `#[serde(rename_all = "snake_case", deny_unknown_fields)]` for config, but **not** for wire types (wire types ignore unknown fields).

**Python** (plugin; runs inside Hermes's environment)
- Syntax ≥ 3.11. Hermes runs 3.14, but contraprova supports 3.11.
- Standard library first. A third-party dependency needs an ADR and goes through Hermes's package manager (`python_dependencies`).
- Dataclasses (`frozen=True`, `slots=True`) for values.
- Heavy modules are imported lazily inside functions, to protect Hermes's start-up.

**TypeScript** (UI)
- ES modules, Vite, no framework.
- Components come from the kit (`ui/src/components/v7`, `docs/kit/RULES.md`). Tokens, never literals, for colour, type, radius and spacing.
- Keyboard first: every action can be reached from the keyboard.
- WCAG 2.2 AA. Reduced motion respected: reduce, never freeze.

## 9. Shared modules (the reuse registry)

Before writing any of these, use the existing one.

| Concern | Rust | Python (plugin) | TypeScript |
|---|---|---|---|
| Wire types | `hx-proto` | `boopis.hx.types` (generated) | `ui/src/host/bindings.ts` (generated) |
| Safe paths | `hx-txn::paths` | through `hx` | — |
| Redaction (patterns + entropy) | `hx-pack::redact` | `boopis.util.redact` (same rules file `redact.rules.json`) | — |
| Process spawn (allowlisted env, group kill, timeout, cap) | `hx-sandbox::process` | `boopis.util.proc` | — |
| Canonical JSON and hashing | — | contraprova `events.canonical_json` | — |
| Ledger | — | `boopis.ledger` (wraps contraprova `EventLog`) | read-only views from events |
| Config loading and validation | `boopis-host::settings` (the host) | `boopis.config` | `ui/src/core/settings` |
| Logging | `tracing` setup in `hx-proto::log` | `boopis.util.log` | `ui/src/core/log` |
| Event bus | — | — | `ui/src/core/bus` |
| UI primitives | — | — | `ui/src/components/v7` (the kit, `docs/kit/RULES.md`) |
| Scroll edges (a scroller's cut edges: an overlay strip, or where the engine draws a blur, lighter C: three masked blur bands of 1, 2 and 4 px, the only blur; masks on the bands, never on the scroller) | — | — | `kit.scrollFrame` (`ui/src/components/v7/scroll-frame`; the look check `look.ts`, the flags `ui/src/components/scroll-edges.ts`) |
| A reader's place through a resize (a conversation at its end stays at its end, else the element at the view's top stays where it stood; WebKitGTK has no scroll anchoring) | — | — | `keepPlace` (`ui/src/components/keep-place.ts`) |
| A conversation's end (what arrives is seen; a reader who moved up keeps their place and is pointed to what is new or waits) | — | — | `followEnd` (`ui/src/modules/chat/follow-end.ts`) and `belowPointer` (`below.ts`): whether a thread follows is what the reader did, never read from where the view is; a view says `toEnd`, `grew` or `release` and never writes `scrollTop` itself |
| The standard motion (a spring the person chooses) | — | — | tokens `--ease-motion` and `--dur-motion` (`tokens.v7.css`; the root's `data-motion` swaps Smooth, Snappy, Bouncy); for `animate()`, `standardMotion()` and `standardMove()` (a short fade under reduced motion) in `ui/src/components/v7/motion.ts`; the wrong-entry shake is `shake()` there (`kit.shake`; tokens `--ease-shake`, `--dur-shake`), called on each wrong field's red-edged part at every failed submit, never on `data-error` |
| A chosen item's mark (no accent rings copied per picker) | — | — | `ui/src/components/v7/selected-mark` (`kit.html.selectedMark`: `contour` rings any face's outline; `tile`, put once in a group, slides to the chosen item; `kit.syncSelectedMark` for a choice made from code) |
| Layout reads and writes (no forced layout: a frame's reads, then its writes; R6) | — | — | `ui/src/core/frame` (`read(fn)`, `write(fn)`; a read asked for during writes runs after the engine's own layout in the same frame; the R6 guard exempts only a function written in place as `read()`'s argument, and still scans the `write()`s inside it) |
| A layout change shown as motion (R3; a box never jumps to its new place) | — | — | `kit.flip(targets, change, { anchor?, scale?, hold? })` (`ui/src/components/v7/flip.ts`): boxes read in the scheduler's passes, a spring by `translate`, sampled at 120 Hz; it keeps the top edge, or the `anchor` asked for; `scale` also springs the size, and what `hold` names keeps its own size inside it; a retarget keeps position and velocity (`ui/src/components/v7/spring.ts`: `springAt`, `drive`, `trackNow`). Every scripted motion runs on `ui/src/components/v7/clock.ts` (`pace`): one frame in when first painted, at most 56 ms from a slow frame (32 for a fade) |
| An element that enters and leaves (R4, R10; never `display: none` or `hidden` mid-way) | — | — | `kit.presence(el, show, { hide?, fade? })` (`ui/src/components/v7/presence.ts`): in from scale .97 (added to its own) and opacity 0 on the person's spring, hidden only once its exit ends (`[data-presence][hidden]` is `display: none` in the kit's `base.css`), a reversal keeps its velocity; `fade` leaves the scale out and only dips; reduced motion dips in opacity (`dipFade`, `ui/src/components/v7/motion.ts`) |
| A side panel that slides in and pushes the column (L-shell-3; never a width change) | — | — | `ui/src/components/v7/drawer` (`kit.html.drawer({ label, body?, side?, open? })`; `kit.setDrawer(el, open, { push?, build? })`: translate on the person's spring with a run-past ground for an overshoot, partners in lockstep by a share of its width added to their own translate, inert and visibility hidden once closing and closed, focus back to its opener, the body built on the first open) |
| A dialog over whatever is open (Settings, the Store, another dialog), and Tab kept inside one | — | — | `kit.openOver` (`ui/src/components/v7/dialog/over.ts`: a modal `<dialog>` of its own, the last opened on top; never an element laid over `#hx-app`), `kit.keepTab`, `kit.topDialog` |
| Children of one container that come, go and move together (no two contents ever share a place) | — | — | `kit.rearrange(host, change, { beside?, lift? })` (`ui/src/components/v7/rearrange.ts`, its geometry `stack.ts`): change the children in `change`, `leave(el)` what goes; every height opens or closes on one spring, as if the layout did. A guard flags `flip` and `presence` in one module file |
| A disclosure's body (its words show only in the room that has opened) | — | — | `reveal(d, button, open)` (`ui/src/components/v7/reveal.ts`), wired on every `data-disclose`; what stands beside it, at every level up to the scroller, slides with it |
| Which motion the app uses (a layout move is one frame where the CPU paints the window, or nobody can tell) | `apps/desktop/src-tauri/src/motion.rs` (`motion_facts`) | — | `ui/src/host/motion.ts` learns it; `kit.motionInUse()` and `readMotion(el).moves` (`ui/src/components/v7/moves.ts`, `motion.ts`) say it; CSS reads `data-moves` on the root |
| A native dialog's entrance and exit (L-dialogs-1; card and backdrop as one, no close() mid-motion) | — | — | `kit.dialogPresence.open(d)` and `.close(d, value?)` (`ui/src/components/v7/dialog/presence.ts`, its CSS in `dialog.css`): in by `@starting-style`, out by the same transition, then `close()`; Esc takes the same exit |
| Live updates of a mounted region (R7; never `innerHTML` on what is mounted) | — | — | `ui/src/core/morph` (`patch(el, next)`: markup or a built element, its attributes, text and keyed children patched in place, false for another tag; `morph(host, html)` for a host's children; an orb's runtime attributes and the motion primitives' state are kept) |
| A progress bar (a download or a wait; no percent-only waits, no hand-made bars) | — | — | `ui/src/components/v7/progress` (`kit.html.progress({ label, value?, caption?, captionHTML? })`: a value 0..1 or `{ read, total }`, none for unknown; `kit.setProgress(el, value, caption?)` patches it in place; `kit.progressValue` for a figure) |
| HTTPS (TLS) in the desktop host | `boopis-host::tls` (`config()`: rustls, ring named on every agent, the system's trust store) | — | — |
| Words a person reads for an error | `boopis-host::error` (`user_message`, `shown`; `kept` keeps the raw words for Diagnostics, scrubbed by `error::scrub` (`kept_hiding` with the secrets the caller holds), `joined` maps a failed blocking task) | — | `ui/src/host/errors` (`sentenceFor`, `keepDetail`) |

The redaction rules, protected-path patterns and the error-code list are data files shared by every language. They're never re-typed in each one.

## 10. Testing

- **Property tests** (`proptest`, `hypothesis`) for every invariant: the ledger (ported 1:1 from contraprova's `test_properties.py`), the journal (apply then restore is the identity on bytes and metadata), path safety (no input escapes the root).
- **Golden files** (`insta` in Rust, plain files elsewhere) for parsers and the wire. A golden ledger is shared with contraprova.
- **End-to-end:** a fake OpenAI-compatible model server plus a real pinned Hermes gateway (`tests/e2e/`).
- **Conformance:** public Claude Code, Codex, Gemini and Hermes plugins and skills are fixtures. Each must load and its hooks must fire.
- **The gate on this repository** is `.github/workflows/ci.yml`. `scripts/check.sh` is its fast part, to run before a push.
- **Test hygiene:** no network in unit tests, no sleeps (use clocks and events), temp dirs via `tempfile`/`tmp_path`.
- **Live checks** against real services are ignored tests (`#[ignore]`) in an integration test, run by a workflow that is not the gate: `apps/desktop/src-tauri/tests/live_signins.rs` and `live-signins.yml` (docs/RELEASING.md).

## 11. Documentation

- An area whose code cannot explain itself has an `AGENTS.md`: what must stay true and why, how to check it, where to look. It does not describe the code. The root `AGENTS.md` names them.
- An ADR (`docs/DECISIONS.md`) is for a decision that is costly to undo. A decision that was replaced says so at its top, with the number of the one that replaced it.
- **Code carries no comments,** except what a tool reads (directives, generated-file headers, markers a script parses), licence lines, doc comments that a generator turns into shipped output, `SAFETY:` on an `unsafe` block, and one-line `HAZARD:` notes for a fact about the platform that no test can hold. Agents followed old comments as if they were rules. `scripts/check-comments.mjs` enforces it. A rule goes in a check or in an instruction file with its reason; the reason for a change goes in the commit message.
- No borrowed numbers: a claim in docs or UI is measured, with its source, or labelled a hypothesis.

## 12. Git

The rules are in the root `AGENTS.md`. A commit message is an imperative summary, then why. One logical change per commit. `main` is releasable, `develop` integrates, and work happens on `w<N>/<topic>` branches.
