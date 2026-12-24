# AGENTS.md: hx-sandbox

The OS sandbox for the exec kernel and the gate commands. Read `README.md` (threat model, mechanisms, gaps) and `INTEGRATION.md` first.

## Invariants
1. **Never silently run unsandboxed.** A requested dimension that cannot be enforced is `Error::Unavailable`, unless the policy's `degraded` flag for it is set, and then the report says `degraded`. Do not add a fallback that runs the command anyway.
2. **The report is built from what was applied**, never from the policy alone. A child that is running has had every step the report lists applied, because a failing setup step aborts the spawn (`Error::Setup`).
3. **Fail closed.** Any error while building or applying the sandbox means the command does not run.
4. **Paths are canonicalised once** (`normalize.rs`) and backends only ever see the resolved form. A `ro` path inside an `rw` tree is rejected, because no backend can subtract a grant.
5. **The pre-exec hook is async-signal-safe.** `platform/linux/child.rs` and `sys.rs` run between `fork` and `exec` in a possibly multithreaded process: raw syscalls over memory the parent prepared, no allocation, no formatting, no locks. Build everything in the parent. The same holds for the body of a `fork_probe`.
6. **`unsafe` is confined** to modules marked `#![allow(unsafe_code)]` with a reason (`platform/*/sys.rs`, `spawn.rs`, the Windows `container.rs`, `launch.rs`, `loopback.rs`, `sys.rs`). Every block has a `SAFETY:` comment. The crate keeps the workspace's `deny`.
7. **Never claim a way to end the tree that is not in force.** `process.mechanisms` names exactly one of `pid-namespace`, `cgroup-kill`, `subreaper`, built from what `prepare` applied (the cgroup is created there, in the parent); a host with none refuses (`Error::Unavailable`, process) unless `degraded.process`, and then the report is `degraded` and says `NOT ENFORCED`. `sandbox.process_tree_kill` is advertised only with one of them.
8. **Namespaces are entered before the seccomp filter and never after.** The filter denies `unshare`, `setns` and `clone` with `CLONE_NEW*`, and answers `ENOSYS` for `clone3`; a setup step that needs them goes in `ChildPlan::run` before the filter loads. The child joins its cgroup before the namespaces, because a user namespace changes who it is to the cgroup files and every descendant has to inherit the membership. Resource limits come after them, because a fresh user namespace counts processes from zero.
9. **Pure logic stays pure** and is compiled and tested on every platform: `normalize`, `seatbelt`, `winpolicy`, `linux/plan`.
10. Derived Codex code keeps its licence header and a line in `NOTICE`.
11. **A mechanism counts only after a forked child has used it** (`probe.rs`), never by a version number: a container can offer a syscall and still forbid it.
12. **The private channel serves one connection:** the same user, and on Linux a readable pid outside the program's own tree. A peer whose parents cannot be read up to the first process is refused, and so is one under more `no_new_privs` or seccomp filters than `hx` itself: a process keeps those when it leaves its parent and its session, and the plugin, which started `hx`, cannot have more. Where neither the parents nor those marks can tell the program's processes from the plugin (`plan::channel`), no channel is opened and the spawn is `Error::Unavailable`, also with `degraded.process`. The uid and the unreadable pid have no test, because they need a second user.
13. **Ending a cgroup also signals the process group**, because a leader whose spawn failed part-way may not have joined the cgroup yet.
14. **On Windows two things depend on order, and no test here can run them.** In `windows/mod.rs` the `_container` field of `Child` stays below the process and pipe handles: fields drop in order, and the profile may be deleted only when nothing holds it open. In `windows/container.rs` the result of `security_capabilities` points into the container, so the container has to outlive the `CreateProcess` call.

## Test
```sh
cargo fmt --check && cargo clippy -p hx-sandbox --all-targets -- -D warnings && cargo test -p hx-sandbox
cargo clippy --target x86_64-pc-windows-msvc --target aarch64-apple-darwin -p hx-sandbox --all-targets -- -D warnings
```
`cargo test -p hx-sandbox --test linux` alone does not rebuild the `probe` example; run `cargo build -p hx-sandbox --examples` after changing it. When you change a mechanism, mutate it (drop the Landlock fd, drop the seccomp program) and check that the matching tests fail.

## Do not
- Add a shell, a `PATH` lookup in the host's environment, or `sh -c`.
- Inherit the host environment, or add a variable to `DEFAULT_ENV_ALLOWLIST` that can carry a secret.
- Grant `/proc` or `/etc` by default, or `WRITE_DAC`/`WRITE_OWNER` on Windows.
- Widen a vetted root: `runtime_ro` stays denied for credential locations and for anything that is not an interpreter or toolchain prefix (`normalize/runtime.rs`).
- Report a mechanism you did not apply. Claims in `Enforcement` must be checkable from inside the child (see `the_enforcement_report_matches_the_child_s_own_view`).
