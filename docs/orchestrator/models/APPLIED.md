# Opus 5.6 and Sonnet 5.6: what landed on today's engine

**Everything in the brief landed, except the parts listed under "Left out".** Today's models and version floors are unchanged. For the paths the tests cover, the later switch is a data change: `switch-5-6.diff` in this folder edits three data files and their copies. I applied it, ran the tests and reverted it. Nothing was tried with a real engine, account or Claude Code.

Worktree `/tmp/claude-0/s/179877145151/scratchpad/wt/models`, branch `work/models`, nothing pushed.

```
788ff386 Pin that Sonnet 5.6 does no governed work and Opus 5.6 does
be3f9691 Keep the engine from updating a person's Claude Code
23495281 Hold the Claude models and version floors as data
87f3d160 Correct the docs on aliases, efforts and Claude Code versions
461f0c4f Name the tool in the starter-team message
2b558a4e Aim the interview below its limits, drop the short-replies rule
14f9254f Tell a worker the truth about what follows a block
bda4c774 Send models only schema keywords structured outputs take
```

The commits have no attribution lines, because the repository's AGENTS.md and its hook reject them.

## Each item

| Item | Result |
|---|---|
| M4, M5 | New `apps/shared/data/claude-models.json`, mirrored to the plugin. It holds the API-key default, and for each alias the oldest Claude Code and lowest model. An alias can also carry `newest` (name, model, Claude Code version). No row has `newest` today, so the 2.1.354 floor is not in this file yet; it is in the switch diff. With `newest` set, the Claude card tells a person with an older Claude Code what an update adds. Read by `claude/models.rs` and `governance/ladder.py` |
| M5 | The plugin's default no longer comes from the vendored contraprova, so contraprova need not change first |
| M6 | The setup sentence takes the name from the data. The text today is identical |
| M8 | The length, range and count keywords are gone from the schemas. The audit missed one: `rules/kinds.py` had `maxItems` |
| M9 | Drafts 1, 2, 4, 5 and 6 applied. Draft 3 left out |
| M7, M10, N3, N9 | Lines corrected |
| M3, host | `bots/model.rs`: an alias is kept, and counts as reachable, for any model of its line from the lowest listed version up, only on a provider that floats aliases. On v0.23.2 the plugin always gives the one pinned id, so behaviour is unchanged |
| M3, plugin | Not in the audit: `governance/roster.py` `answered_by` compares an alias with one id. After the switch, a person on an older Claude Code whose reviewer is set to `opus` or `sonnet` could have every reviewed action held, if the plugin reports the resolved id. It now also accepts models from the lowest up to the current one. Today those are the same model, so nothing changes |
| Decision 1 | Prepared: one line in the switch diff |
| Decision 2, 3 | Examples added to `frontier-models.json`: Sonnet 5.6 is refused, Opus 5.6 allowed. Floor and aliases untouched |
| Decision 4 | `hermes/cli.rs:279` puts `DISABLE_AUTOUPDATER=1` on every engine process run through `Cli`, after anything the person exported; the gateway inherits it. Plugin 0.5.10 reads it from there (`cli_update.py:69`). No engine change |
| Decision 4, more | `connectors/engine.rs:945,960`: the engine's sign-ins and `claude auth login` did not have the switch either. They do now; no test covers these two lines |

### Where each removed limit is checked

| Limit | Check |
|---|---|
| Interview: acknowledgement and question 120, choice 48, 3 or 4 choices | `parse_next` in `bots/interview.py` |
| Interview: description 72 characters and 8 words, instructions 4,000 | `parse_written`, same file |
| Reviewer: reason 160 | `parse_reply` in `rules/reviewer.py` **cuts** it, it does not refuse |
| Reader: occurrence from 1, confidence 0 to 1 | `parse_reply` in `feedforward/read.py` |
| Kinds: at most 12 | `read_kinds` keeps only known kinds, each once. No count of 12 is enforced; the list of kinds is the bound |

`tests/test_model_schemas.py` tests the first four rows and checks that no schema has such a keyword. Whether the API really rejected the old schemas is still unproven.

### A changed prompt reaches new sessions only

By reading: `hooks.py` `system_prompt_section` is rendered once, at a session's first prompt. A worker's contract is written per attempt, and each attempt is a new child session. The interview and the starter-team message are single calls. Bots that exist keep their SOUL.md.

## Left out

- **Draft 3 (the 250-word brief).** The number comes from contraprova's measured format, and a longer brief costs every worker. The draft itself says to measure first, and I could not.
- **N1 (name the default effort).** "Default" is the profile's own setting, and the engine fills in medium when a config names no level (`anthropic_adapter.py:633`). Showing the model's API default could be wrong.
- **N2 (hide `minimal` on Claude).** It is harmless, and Automatic has no model to decide by. It may also change the lab's golden images.
- **M3 in the UI.** Accepting a range in `model-name.ts` would fold a listed Opus 5.6 row into "Claude Opus" today, while that alias runs 5.5. After the switch, on an older Claude Code, "Claude Opus" is still named by tier only, but a separate 5.5 row appears and the thread may show a false "model changed" line. The right fix is to read which model the plugin recorded (`claude-code-models.json`), which v0.23.2 does not have. **This part needs code.**

## Checks

| Check | Output |
|---|---|
| Plugin, full pytest | 1 failed: `test_ledger.py::test_append_is_contraprovas_envelope_and_verifies_with_its_cli`, `No module named 'contraprova'`. CI installs that private package; this machine lacks it. Everything else passed |
| `ruff check .`, `ruff format --check .` | `All checks passed!`, `325 files already formatted` |
| `pyright` | `0 errors, 0 warnings, 0 informations` |
| `cargo test -p boopis-host --lib`, touched modules | `387 passed; 0 failed` |
| The same, `claude::models`, after a last change to one test's sample id | `8 passed; 0 failed` |
| `cargo clippy -p boopis-host --all-targets -- -D warnings` | `Finished`, exit 0 (before that sample id change) |
| `cargo test -p hx-proto` | `29 passed; 0 failed` |
| `cargo fmt --all --check` | exit 0 |
| `vitest`, the two touched files | `27 passed` |
| `pnpm typecheck` | no errors |
| `sync-shared-data.sh --check` | `shared data copies match their sources` |
| `check-structure.mjs` | `R12 117 files over the limit; R13 2342 long comments in 1039 files`, exit 0 |
| `check-q1.mjs vulture` | `53 in 46 entries`, exit 0 |
| Not run | `tests/e2e` (one message in it changed), the lab, the rest of the UI's tests |

**Literal ids.** A search of non-test Rust, Python, TypeScript, JavaScript, shell and workflow files outside data, `legacy/`, docs, stories and the vendored copy finds Claude ids and versions only in comments and docstrings, and in lab sample data (`ui/src/lab/fixtures.ts`, `live-bots.ts`, `settings-fixtures.ts`). None is used at run time. The older ladders' ids for other labs stay, to recognise what old versions wrote.

## Rulings I changed

- `setup/tests.rs` held the API-key default equal to the vendored contraprova. Removed: it made the switch wait for another repository.
- The interview's "keep replies short", written into every new bot. Removed (drafts 4 and 5).
- Comments that my changes made false are deleted. I wrote no new explaining comments. Two public Rust items keep a one-line doc, shortened, because the `missing_docs` lint requires one.
- `structure-red.json` was lowered with `--write`. Another branch that does the same will conflict there; run `--write` again.

## The day an engine release has 5.6

1. Move the engine pins (audit M1) and run the compatibility pass. Check that the release's plugin is 0.5.7 or later; aliases follow the installed Claude Code from 0.5.8.
2. `git apply switch-5-6.diff`. It changes:
   - `frontier-models.json`: aliases `opus` and `sonnet`.
   - `model-names.json`: `pinned` of `opus` and `sonnet`. Also update the plugin commit in its `about` text by hand.
   - `claude-models.json`: `api_key_default.model`, and `newest` (2.1.354) on `opus` and `sonnet`. `lowest` stays 5.5.
   - The three copies in `plugins/boopis/data/`.
3. Update the tests that fail with it (from the runs above):
   - Rust: `claude::tests::the_three_states_each_have_their_own_words`, `frontier::tests::a_route_alias_is_the_providers_own`, `model_names::tests::an_alias_and_the_id_it_points_at_are_one_model`, `setup::tests::on_an_anthropic_key_the_default_ladder_is_opus_alone_and_fable_is_the_same_opt_in`.
   - Plugin: `test_budgets.py::test_the_claude_subscription_s_aliases_are_priced_as_the_models_they_name` (its price list has only 5.5), `test_claude_models.py::test_an_alias_is_answered_today_by_its_one_model`, `test_ladder.py::test_the_default_is_the_data_files_one_frontier_tier`.
   - UI: `model-name.test.ts`, "folds an alias and the id it points at". I ran three UI test files with the switch, so others may fail.
4. Correct the sentence in `docs/CLI.md` that says `opus` is 5.5 until an engine update.
5. Do the UI part of M3.
6. Run the audit's section 6 on a real account. An organisation with zero data retention gets a 400 from Opus 5.6 and needs a plain message; that message does not exist yet.

## Noticed, not changed

- `rules/kinds.py` compares the answering model with the configured one exactly, unlike the reviewer. A reviewer set to an alias may be refused there today.
- `apps/desktop/AGENTS.md:132` still names `claude::ALIASES` and says `fable` is not in it. Both are wrong; the file was off limits.
- The orchestrator's text still says the system "climbs to a stronger one only when the gate blocks". On a one-tier ladder it never climbs.
