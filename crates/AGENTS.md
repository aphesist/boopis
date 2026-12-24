# AGENTS.md: crates/

The Rust side: `hx`, which the plugin drives over JSON-RPC on stdio, and the libraries behind it. `boopis-peer`, `boopis-hostops`, `boopis-rules` and `boopis-dictation` belong to the desktop host instead. This file holds what the code does not show. When it disagrees with the code, trust the code and say so in your report. `hx-sandbox/` has its own guide.

## What must stay true

- **Standard output carries protocol frames only.** Anything else breaks the plugin's reader.
- **Paths are parsed and resolved only in `hx-txn::paths`,** and every workspace access goes through a `cap_std` `Dir`. A write, delete or restore opens each folder with `O_NOFOLLOW` and holds it (`hx-txn::held`, `fsops`). cap-std's own `open` follows links that stay inside the root, so it is never used for a write.
- **Nothing is written until every edit is valid.** A failure after the first write restores from the journal, and a crash at any step can be recovered.
- **A journal is trusted only with a valid tag** under the profile's key (`hx-txn::mac`), and a restore needs the root the caller expected. A bot could write a journal otherwise.
- **A journal is written in one order:** the bytes, the tag, the manifest, then `prepared`. Each file, each state and each touched folder is fsynced before the next step relies on it. No test notices a missing fsync or a tag written after the manifest.
- Tags, tokens and grants are compared in constant time (`mac::verify`, `ct_eq`): an early exit tells a guesser how much of a guess was right.
- `hx` logs paths, counts and codes. Prompts, file contents and tool payloads go no higher than `trace`: the redactor knows only the secrets it has a rule for.
- Nothing that ships turns `dev-fixtures` on: it can stop a transaction without restoring, and it holds a mod host that answers every call without a policy.
- A handler answers `hx.cancelled` only before it changes anything.
- Protected paths are explicit forms (`hx-txn/protected.default.json`). A bare `*test*` would protect ordinary files.
- The match that ignores whitespace is for the error report. It is never applied: it could edit the wrong place.
- Error codes are added in `crates/hx-proto/errors.json` only. Wire types ignore unknown fields. The schema is written by its command below, in the same commit as the type.
- Blocking work in a handler goes to `spawn_blocking`.
- The host's channels (`boopis-hostops::listen`) serve only the user who owns the socket's folder. No test holds this: it needs a second user.
- Dictated audio stays in memory: never on disk, never sent. What people dictate is often private, and boopis promises it is heard on this computer only (ADR-0059). The microphone opens only after a start. whisper.cpp is given the bytes `model::read_verified` hashed, never the path, so the file cannot change in between.
- `boopis-peer` can answer who holds a connection on Linux only. Elsewhere it says it cannot, and the host refuses.

## Mods (`hx-mods`, `docs/MODS.md`)

- Each mod runs in its own `hx mods-worker` inside `hx-sandbox`: no network, no exec, one inherited socket. The runtime never runs in the `hx` process, also not as a fallback. Without a sandbox, `mods.*` answers `hx.mods.unavailable`.
- `hx` reads the plugin's files and stamps the mod's name on each call. What the worker says about itself is ignored.
- The worker may have exactly three tasks, so it starts before the async runtime, which would open a thread per core. `RLIMIT_NPROC` does not bind root: a test run as root alone proves nothing here.
- A worker's address space is capped as well as its heap: the engine does not count all the memory a mod can reach.
- A `$` call is sent before the answer to the operation that made it. A new one needs a row in `plugins/boopis/policy/defaults.json` (`mod_capabilities`), a handler in `plugins/boopis/mods/calls.py`, and its half in `crates/hx-mods/src/js/agent.js`.
- A panic in an engine callback crosses C frames and aborts the process. New natives use `std::panic::catch_unwind`, like `natives::host_reply`.
- Objects never cross between contexts; messages are JSON strings. `tests/reach.rs` pins the globals a mod can see.

## Check your work

```sh
cargo fmt --all --check && cargo clippy -p <crate> --all-targets -- -D warnings && cargo test -p <crate>
cargo clippy -p hx-txn -p hx-proto -p hx -p hx-mods --lib --bins -- -D warnings
cargo test -p hx -- --ignored bless_schema                              # after changing a wire type
cargo test -p hx-txn --release --test perf -- --ignored --nocapture     # ten files under 100 ms
cargo test -p hx-mods --release --test perf -- --ignored --nocapture    # start 50 ms, event 1 ms
HX_DICTATION_MODEL=<ggml-base-q5_1.bin> cargo test -p boopis-dictation --test speech -- --nocapture
```

The second line is not a repeat: `--all-targets` turns `dev-fixtures` on, which hides warnings in what ships. The dictation test skips without the model. `boopis-dictation` needs `libasound2-dev`, CMake and a C++ compiler.

Two worktrees that build into one `CARGO_TARGET_DIR` replace each other's artifacts. Give each its own, or copy `hx` before you point a test at it.
