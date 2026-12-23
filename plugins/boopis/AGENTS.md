# AGENTS.md: plugins/boopis

The Hermes plugin (Python, standard library only at run time): the permission policy, governed mode, the ledger, boopis's tools and the `plugin.boopis.*` RPC. This file holds what the code does not show. When it disagrees with the code, trust the code and say so in your report. A rule that no longer makes sense is worth challenging.

`docs/PLUGIN-NOTES.md` has the reasons and the facts about the engine, by part. Read the section of the part you are changing. `compat/` has its own guide.

## What must stay true

**Imports**
- From Hermes, import only what its `hermes_cli/data/plugin_api.json` lists, inside the function that needs it. `hermes plugins validate .` warns on anything else.
- Imports inside the package are relative: Hermes loads it as `hermes_plugins.boopis`. Importing it stays under 150 ms, because every Hermes start pays for it (`tests/test_register.py`).
- contraprova is a vendored exact copy (ADR-0015). Use its public modules and never copy its hash, canonical JSON or lock code, or the two ledgers drift. `scripts/vendor-contraprova.sh <sha>` updates it. Its `gates` module needs `_vendor.load("gates")`.
- `hx/types.py`, `_vendor/` and the copies in `data/` are written by scripts, and CI compares them. Edit the source. Error codes live in `crates/hx-proto/errors.json`.
- `pyproject.toml` has no `[project]` table: with one, Hermes treats the plugin as a package.

**Permission**
- `policy.check` is the only place that decides. The hook, the exec kernel, mods and Claude Code's own rules all go through it.
- An exception in a policy hook or in `check` blocks. Settings that fail validation leave read-only tools only. Observers log, never raise and never invent a value.
- Denied reads come first, in both modes, before any allow rule, and are never an ask. A session can add to them and never remove one. A call the check cannot look through (a command over 100,000 characters, commands over 16 deep inside each other, arguments nested over 64 deep, a NUL in a path) is refused like a denied read. One reader, `policy/shellread.py`, reads shell commands for this check, for a bot's categories, for the owner's deny and ask rules, and for the rules engine. `read` follows `$(…)`, groups, `sh -c`, `eval` and a heredoc given to a shell, and refuses where it cannot tell where a part ends. `plain` answers only for a command with none of these, and an allow rule or "read-only" may rest on nothing else. The check stops after five seconds and refuses. A bot's categories read the whole command and lean on the 100,000 limit. `tests/test_shellread.py` compares the reader with the two it replaced and asks bash which commands run `git push`. `tests/test_denied_read_patterns.py` holds that nothing refused before is let through, and asks bash about the spellings it lists. A part of a name that the shell completes stands for anything: `policy/patterns.py` compares it with the denied places and with what the folder holds. Text is not a boundary: a check that reads a command's text cannot know a name that the shell or a program builds when it runs. Only the sandbox holds those.
- Whether a session is a worker is known only from the link made at `subagent_start`. `parent_session_id` and `conversation_id` do not say it: an ordinary session has them after its context is compressed.
- A bot never answers an approval or a form for the owner, and the owner's own sessions meet no bot rule.
- Until a project is trusted, its gate command, timeout, `permissions.allow` and `data_policy` are ignored. Its `protected`, `deny` and `ask` rules still apply.

**Work and records**
- In a Session every change goes through `ship`: validate, apply, gate, then keep or restore. With no sandbox the ship is refused before anything is written, unless the person set `gate.allow_unsandboxed`.
- The gate's command is code an agent may have written. It gets a copy without secret files, no network and an allowlisted environment, never `dict(os.environ)`.
- The kernel never runs unsandboxed and is never trusted to judge or count its own calls.
- The ledger holds tokens and hashed arguments: never dollars spent, never argument values, never a secret's value. A turn, a model or a number that is not known is recorded as unknown.
- What a person or a model reads from a command passes hx's redactor before it is cut. Text that cannot be redacted is withheld.
- The mode locks at the first prompt. The toolset, the skills and the system prompt are fixed at `session.create`: changing them loses the prompt cache.

**Mods and the store**
- A handler of a mod's `$` call never calls `mods.*`: the worker is waiting for that answer. Redraws go through `ModService.invalidate`.
- A mod can deny, ask or drop. It can never allow, and it never picks a model.
- The host downloads and verifies; the plugin never uses the network for the store. It reads a staged tree only after checking it again.
- Engine plugins are switched on through the engine's own `plugins enable`, never by writing its configuration.

**Style**
- Model ids, prices, protected globs, timeouts and limits are data, not code.
- A tool handler returns a JSON string and never raises. A tool is registered once it works.
- An RPC error's text begins with its `hx.*` code, because Hermes passes on only the text.

## Governed mode

The session's model has `pack` and `dispatch`. Workers have `pack`, `exec` and `ship`. No role has `terminal`, because a command line cannot be proved read-only. ADR-0007 has the cascade.

**Frontier only (ADR-0037).** Governed mode runs only on frontier models: every ladder tier and the session's own model. `governance/frontier.py` reads `data/frontier-models.json` (a copy of `apps/shared/data/frontier-models.json`, kept by `scripts/sync-shared-data.sh`): families with a lowest version (Claude Opus 5.5, Claude Fable 5.2, GPT-6.1 Terra, GPT-6.2 Astra, GPT-6.2 Sol, Gemini 4 Carbon, Gemini 4 Neon, Gemini 4 Hydrogen, Grok 4.7), matched by family and version after normalising the id, never by a fixed id list. `ladder_problems` refuses a ladder with a tier that is not frontier (so `dispatch` and `describe` agree), `pre_llm_call` refuses a governed session whose own model is not, each in one sentence naming the model, why and the allowed families; an ungoverned session and the `@` mention are untouched. **Never frontier (ADR-0039).** `frontier.is_frontier` and `is_heavy` ask `never_frontier(provider)` first (the `never_frontier` rule of `data/providers.json`: the providers `custom`, `ollama`, `lmstudio`, `llamacpp`, `llama-cpp`, `vllm` and every slug that starts with `custom-`), so a custom endpoint or a runtime on this computer can never run governed mode, whatever its model is called; the host's `frontier.rs` and the UI's `data/frontier.ts` do the same, each tested against the rule's examples. **Heavy models (`heavy: true` on a family: Claude Fable, Gemini 4 Carbon, Grok 4.7 and later; `frontier.is_heavy`).** A heavy model is frontier, so governed mode runs it, but nothing automatic puts it on a ladder: the default ladder (`ladder.default_ladder`, from `data/claude-models.json`) is Opus alone on `anthropic`, not contraprova's haiku-first one, and the host's setup never writes one (a test holds the default free of heavy models). A ladder the user wrote that names one is accepted as the user's own specification. `describe.frontier` carries the list, the heavy ones, each tier's frontier and heavy flags and the session model's, which is what the UI reads. A new family is one entry in the data file and its `examples` (a `heavy: true` example for a heavy one).

## Check your work

```sh
ruff check . ../../tests/e2e && ruff format --check . ../../tests/e2e && pyright
export HX_BIN=<target>/debug/hx     # cargo build -p hx; the pack, ship, gate and mods tests skip without it
pytest tests/<file>                 # while working; pytest tests once at the end
hermes plugins validate .           # with a Hermes install
```

The property tests draw the same examples every time, so a rare find does not land on someone else's change. `BOOPIS_FRESH_EXAMPLES=3000 pytest tests/test_denied_read_patterns.py` draws new ones, that many: run it when you change the reader or the denied-read check. A skipped test proves nothing: say which skipped. Copy `hx` before you point tests at it, because another worktree building into the same target folder replaces it. The end-to-end tests (`../../tests/e2e`) start a real gateway against a fake model and need `HX_E2E_HERMES_ENV`, the folder `scripts/install-hermes-e2e.sh` made. `HX_HERMES_SRC`, a Hermes source tree, turns on the tests that read frontmatter. Keep `TMPDIR` short: a socket path over 107 bytes fails.

## Where to look

| For | Read |
|---|---|
| the wire, RPC methods, the kernel's channel | `docs/PROTOCOL.md` |
| ledger, forms, mods, the store | `docs/LEDGER.md`, `docs/FORMS.md`, `docs/MODS.md`, `docs/STORE.md` |
| bots: rules, budgets, protections, where they work | ADR-0050, `docs/specs/rules-engine.md`, `docs/specs/host-protections.md`, `docs/specs/bots-computer.md` |
| feedforward, blanks, team plans | `docs/specs/feedforward.md`, `docs/specs/blanks-inline.md`, `docs/specs/team-ops.md` |
| sign-ins, the permission scale | ADR-0030, ADR-0039, ADR-0057 |
