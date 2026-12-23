# Review instructions

Failure in this repository means one of these, and each is always Important:

- a key, a token or a file leaves the person's computer, or reaches a log, the ledger, a model or the web view;
- a bot or an agent does something the person's rules, a block or a missing answer should have stopped, or approves its own request;
- the person's files are lost or changed and `ship` or rewind cannot bring them back;
- the app says something happened, or shows a number, that did not come from the engine, the ledger or the host.

How to report:

- A claim about behaviour needs a file and a line as evidence. Say what input makes it fail.
- If a bug is part of a pattern, say so and list the other places.
- Documents and comments can be stale. When one disagrees with the code, report the disagreement, not a violation.

What to check when a part changes:

- `plugins/boopis/policy/`, `hooks.py`, `exec/`: an exception, a timeout and an unreadable file each end in a refusal, and there is still one decision path (`policy.check`).
- `crates/hx-txn/`, `plugins/boopis/ship/`: a crash after each write is recovered, and a symlink cannot lead outside the root.
- `crates/hx-sandbox/`: the report lists only what was applied, and nothing runs when a requested limit cannot be enforced.
- Sockets, in the host, the plugin or `hx`: the whole path fits in 107 bytes (B29).
- Starting, stopping or repairing the gateway: two bots prepared at once, and a relaunch while the old gateway still runs.
- `scripts/install.sh`, `scripts/install.ps1`: uninstall removes the manifest's files and nothing else.
- `scripts/structure-red.json`, `scripts/q1-red.json`, `scripts/comments-red.json`, `apps/desktop/ui/src/guards/red.json`: a count that went up is Important. CI compares the code with the list and cannot see the list being raised.
- `.github/`, `.claude/`, `.githooks/`, `scripts/check*`: a check that was removed, skipped or made non-blocking is Important unless the commit says why.

Skip lockfiles, `_vendor/`, `vendor/`, `legacy/`, `*.generated.*`, `bindings.ts`, `hx/types.py`, lab goldens, and anything CI already checks (formatting, types, file length, dead code, copied data).

Style and naming are a Nit. Report five of those at most.
