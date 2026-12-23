# Connectors

The **connector collection** (`apps/shared/data/connectors.json`, schema `connectors.schema.json`) is the curated list of MCP servers boopis knows how to install, configure and trust. Any MCP server still works without being listed (COMPAT §6); listing adds a one-click install, the right forms and verified settings.

## What an entry promises
- **Pinned.** An exact package version or image digest, never `latest`. A server only its publisher hosts has nothing to pin: the store lists it by its address at the version its publisher's registry entry showed on the check (`remote:<url>`), with the standing caution that the publisher can change the service (the owner's decision of 21 November 2026, ADR-0038). Bumps are reviewed changes to the file.
- **Verified.** Checked against the publisher's own sources on the date in `verified`, with those sources listed. Nothing in an entry is guessed: a value we couldn't confirm becomes a setup field the user fills in.
- **Variants.** One connector can run several ways, for example local, hosted, or a package with a key. The default variant is the one that keeps the most on the user's machine.
- **Honest network.** Each variant states its egress: `loopback`, a host list, or `any`. The sandbox and the policy use it, and the install form shows it.
- **Credentials through forms.** Every key is a `credential` field of the review card (FORMS.md). The key goes to the keychain and reaches the server through Hermes's secret source (the config holds a `${VAR}` reference), never through config files or the transcript. OAuth variants use a `signin` form.

## How it's installed
Built: Settings > Connectors (`apps/desktop/ui/src/host/connectors.ts`), driven by the host (`apps/desktop/src-tauri/src/connectors/`). Hermes owns MCP configuration and tokens; the host drives Hermes's own mechanisms and never writes one of Hermes's files.

1. **Pick a source.** A collection entry (each variant is a row), a **URL** (a remote HTTP server: name, URL, a sign-in choice of none, a key or OAuth, other headers, an optional OAuth client), or a **command** (a local stdio program: name, command, arguments one per line, environment, an optional variable for a key). Agents can say "add Firecrawl" and the app opens the same flow; Grok Bot's Remote HTTPS and Command connectors are these two sources (COMPAT section 7).
2. **The inputs** are a `connector` form (the host builds it; `connector_inputs`). The host reads every value as text and validates it again (below).
3. **The review** is the `connector` card (`connector_review`): exactly what will be added.
   - the **command and its arguments**, or the URL;
   - the **hosts it reaches** (the entry's verified egress; for a URL its host; for a command, "not known", because a local program runs as the user and boopis cannot say what it connects to);
   - the **pinned version** (`package@version` for a stdio entry; "not pinned" for a hosted server, a URL or a command, and it says so);
   - the **keys it needs**, each a `credential` field with `x-secret-ref: secret://connector.<name>/<field>`;
   - the **config diff** (`mcp_servers.<name>.*`, and the `secrets.boopis_host.*` wiring when a key is given), where a key is only ever a `${BOOPIS_...}` reference;
   - a **hash** of all of it. The install names that hash and the host rebuilds the plan: if anything changed since the form was shown (the collection, the request), nothing is installed (`hx.connectors.plan_changed`).
   Submitting is a hold, like every consequential action.
4. **The install** (`connector_install`), in this order so a failure leaves nothing behind: Hermes adds the server (`mcp.servers.add`, which validates it again); each key goes to the OS keychain; the keys are wired to Hermes's secret source (`hermes config set secrets.boopis_host.env.<VAR> secret://...`, `secrets.boopis_host.enabled true`); Hermes restarts once so it reads them (it reads its secret sources once per process, and connects MCP servers as it starts); then **Hermes tests the connection** (`mcp.servers.test`) and the result is shown, with the tools it found or its own reason. One that does not connect, and does not only owe a sign-in, is **switched off** and shown as not connected (below). A failure after the add removes the server and deletes the keys that call saved.
5. **Sign-in** (a `signin` form) follows when the server uses OAuth, or from the list's Sign in button (and the session details panel's).
6. **Switching off and on** is `hermes config set mcp_servers.<name>.enabled`. Switching on tests the connection first: one that does not connect stays off, with the reason. **Removing** is `hermes mcp remove`, which also drops an OAuth server's tokens (the gateway's `mcp.servers.remove` does not). Its keys stay in the keychain unless the user says to delete them, and the card asks when there are any.

**Restarting Hermes is never silent.** An install that gives a key restarts the gateway, which would end a turn running in any open session. The review card says "boopis restarts Hermes to load the key" and how many sessions have a turn running (`session.active_list`: any status but `idle`). When none does, it restarts at once, and without `--yes`, so Hermes itself refuses if work started in between (the host then waits instead). When some do, or Hermes cannot say, the card asks: **Install, restart when idle** (the default: the server and key are saved now and the host restarts Hermes the moment no session has a turn running, tests the connection and says so with a notice; one waiter serves every connector that waits, and it gives up after `Limits::restart_wait_max`) or **Install and restart now** (ends the turns). The host refuses a key install that does not say when while a turn runs (`hx.connectors.restart_choice`), before it changes anything.

Open sessions keep the tools they started with. Hermes can reload MCP into them (`reload.mcp`), but that resets the prompt cache (invariant 4), so boopis never does it for the user; new sessions use the change.

### One that does not connect is not left on
The engine waits for every connector that is on before it finishes starting, and tries one that fails four times over about 7 s (1, 2 and 4 s apart). Measured on the shipped runtime: 8.2 to 8.6 s held at every start, against 0.5 s. So a failed add (its test, or the one after a restart that waited) and a failed switching on leave the connector off, and the report says so (`switched_off`). Pressing Test changes no switch: the person asked a question. One that only owes its sign-in stays on: the engine does not retry it. boopis does not switch off a connector that worked before because a start could not reach it: a laptop that starts offline would lose them all.

**The person's own Node and uv.** The engine starts a bare `npx`, `npm`, `node`, `uvx` or `uv` from its own copies, which boopis does not ship and does not let it fetch (ADR-0023), so such a connector never connected, Node or no Node. The engine leaves a full path to the person, so the plan names the program found on the `PATH` by its full path (`connectors/programs.rs`), and the review shows it. Test and the switch do the same for one added before, or before Node was there. A way whose program is not on this computer carries `missing` in the catalog: the first run offers only a connector with a way that can run here, and only those ways.

### Where it lives
Settings > Connectors: the servers Hermes has (a switch, Test, Remove, and Sign in where one is owed), then a row for each collection entry, then "From a URL" and "From a command". No board draws a connectors view, so the tab is **composed from those patterns for the owner's review** (settings rows, the form cards, no new component). The details panel's Connectors section now works too: its switch and Sign in go through the same host commands.

### Connectors per bot
Each bot is a profile with its own home and its own `mcp_servers`, so a connector is the bot's, not the app's. Settings > Connectors has a **Connectors for** choice at the top (a select from the kit: the main profile, or a bot). Picking a bot sends every list, switch, test, sign-in, add and removal to that bot's own link (the host's connector commands already took a `profile`); the main profile and the other bots are not touched. The choice is not remembered: the tab opens on the main profile.

From a terminal, the same engine runs without a window and without a question (`apps/desktop/src-tauri/src/cli/connectors.rs`):

```text
boopis connectors list [--bot NAME] [--json]
boopis connectors add NAME --command PROGRAM [--args ARG...] [--env K=V]... [--bot NAME] [--yes] [--json]
boopis connectors test NAME [--bot NAME] [--json]
boopis connectors remove NAME [--bot NAME] [--keep-keys] --yes [--json]
```

- **It never drives the engine's own `mcp add`**, which cancels without a terminal. It builds the same request as the "From a command" form and runs the same review, hash and install, over the gateway's `mcp.servers.*` on the bot's link.
- **Nothing asks.** `add` and `remove` print what they would do (the command, the arguments, the config keys) and stop with exit code 3 until `--yes` is given. Exit codes: 0 done, 1 failed (the reason on standard error, in boopis's words), 2 not understood, 3 waiting for `--yes`.
- **`--args` takes every value up to the next flag of the command**, so `--args -y some-mcp@1.2.3` is two arguments; `--args=VALUE` and a repeated `--args` add one each, and a lone `--` makes the rest arguments.
- **A key is never a literal.** The same validators apply as in the form: a value in `--env` that reads as a key is refused. Keys that belong in the keychain are given in the app, in the connector's review form.
- **A bot that does not exist** is said so before anything is asked of the engine.
- A sign-in (OAuth) is finished in the app: the CLI has no browser to open.

### What the host refuses (before Hermes sees anything)
- **Names**: `a-z`, `0-9`, `-`, `_`, up to 48. They become a config key and part of every tool name.
- **URLs**: `https` only; plain `http` only for `127.0.0.1`, `localhost` or `::1` (a server being developed); no user name or password; no `#` fragment; no credential in the query (`token=`, `api_key=`, `key=`, ...). The reason says where the key goes instead.
- **Commands**: one program, never a shell string. No spaces or shell characters in it; not a shell (`sh`, `bash`, `cmd`, `powershell`, ...) and not a wrapper that runs another program (`env`, `sudo`, `xargs`, `nohup`, ...); arguments are a vector (one per line, bounded, no line breaks or NUL), and an interpreter (`python`, `node`, ...) is refused any flag that takes program text (`-c`, `-e`, `--eval`, ...).
- **Environment and headers**: names are plain; a variable that changes how programs start (`PATH`, `LD_PRELOAD`, `NODE_OPTIONS`, ...) is refused; a value in a variable or header that reads as a key (`*KEY*`, `*TOKEN*`, `Authorization`, `Bearer ...`) must be a `${VAR}` reference, so **a key is never a literal in anything boopis writes**.

### Sign-in
- **A remote server with OAuth uses Hermes's own flow** (`mcp.servers.oauth.start`, `.poll`, `.cancel`), so Hermes's token store holds the result (`<hermes home>/mcp-tokens/<server>*.json`, which the host never reads). Hermes starts a loopback listener of its own on `127.0.0.1` with a random port; the listener takes one callback, checks `state`, and closes with the flow. Hermes does discovery, registration, PKCE and the exchange. The host opens the page Hermes names, but only after it checks it: `https`, no credentials in the address, a `state`, and a `redirect_uri`, if present, that is loopback with a port. It then polls, cancels at the user's request, and cancels at the timeout (which closes Hermes's listener).
- **A provider's own `login` command is the host's, never a form's.** An `x-signin` field names a **provider id**; the host looks it up in its own table (`apps/shared/data/logins.json`, reviewed data shipped with the app, plus the `login` a curated collection entry may name for itself) and runs exactly that program and argument vector, as a vector with no shell, in an allowlisted environment, with a timeout and an output cap. Whoever writes a form's schema (an agent through `request_input`, a teammate, a mod's `$.ui.ask`) can name a provider and nothing more: a `command` or `args` in the field is ignored and makes the card say "This sign-in is not one boopis knows" with the control disabled, as does a provider outside the table, and `connector_login` refuses an id it does not have (`hx.connectors.unknown_login`). Governed mode removed `terminal` so the model cannot run host programs; this keeps a form from putting one back. The card shows the line it will run, and the host reports the exit status and the end of the output with anything that reads as a credential masked. Output shows when the command ends and stdin is closed, so a command that needs the user to read a code while it runs does not belong in the table.
  The table today: `gcloud auth login --brief` (browser flow that returns to localhost, checked against `gcloud auth login --help`) and `claude-code`, `claude auth login --claudeai` (the official Claude Code's own subscription sign-in: it opens a loopback link and needs no code at the terminal; see `docs/HOST-NOTES.md`, "Sign-ins", for what its fallback link needs). Not here yet: every login that prints a one-time code to read while it runs, such as `gh auth login`; they join the table when the host streams a command's output as it runs. Model sign-ins are not table entries: the ChatGPT subscription is boopis's own sign-in on OpenAI's Sign in with ChatGPT program run by the host, and GitHub Copilot's a device sign-in run by the host (ADR-0030, ADR-0039, `apps/desktop/src-tauri/src/chatgpt/`), and the engine's own `hermes auth` logins are never run (ADR-0030). The Claude form in setup uses the `claude-code` entry. Every entry is checked by a test (a plain program, no shell, no wrapper, no inline program text) and cites its sources and date. To add one: read the tool's own `--help` and docs, add the entry, and bump nothing else.
- Not built: Hermes's **device flow** for MCP servers (`oauth.flow: device`) has no gateway method, so only the browser flow runs; and `client_redirect_uri` (the client hosts the loopback, for a gateway on another machine) is the seam for a Remote endpoint, which does not exist yet.

## Adding an entry
- Read the publisher's README, docs and releases, and its entry in the official MCP Registry when it has one.
- Pin the version: the npm or PyPI version, the image digest (read from the registry of the image, not from a tag), or for a
  hosted-only server the version its registry entry shows.
- Fill `verified` with the date and the sources (the repository, the registry entry, the package or image manifest).
- Record its `popularity`: the publisher's official repository, and its stars when the order is read again (below).
- Validate against the schema. CI validates the file.

## The order
The array is the store's order: the front page and Browse show boopis's list most popular first (within a search, the better
match first). The signal is **the GitHub stars of each publisher's official repository**, read through the GitHub API on one
date by one run, both recorded in the file's top-level `popularity` (`read`, `evidence`) and each count in the entry's own
`popularity.stars`. Stars were chosen because every entry has an official repository, the count is public and anyone can read
it again, and it is the same kind of number for a package, an image and a hosted server; install counts are not (npm counts
downloads, a hosted server has none, an image has pulls). A repository that holds many servers (the MCP project's reference
servers) has a count that is the collection's, not one server's, so those entries (`shared: true`) follow the ones with a
repository of their own. The `popularity` job of `.github/workflows/live-store.yml` reads the stars again every week and says
when the recorded order no longer follows them; reorder only after reading the list again from its sources. A test
(`connectors::catalog`, `the_list_is_ordered_by_its_cited_popularity`) holds the file to this order.

Which servers is an editorial choice, and the order is the signal: widely used MCP servers that have an official server kept
by their publisher (its own repository and its entry in the official MCP Registry, or the MCP project's reference servers), a
licence that allows it, and a way boopis can install it (a pinned npm package, an image digest, or a hosted address). A server
whose official repository is archived, or that runs only inside one vendor's desktop app, is left out. The list grows by the
steps above.

## Entries
In the file's order, with the stars read on 22 November 2026 by the `popularity` job of
[this run](https://github.com/aphesist/boopis/actions/runs/44982090776/job/137084587857). "Needs" is what the person gives at
install; a hosted server signs in with OAuth through the engine's flow.

| Connector | Publisher | Variants (default first) | Pinned to | Needs | Licence | Stars, 22 November 2026 |
|---|---|---|---|---|---|---|
| Context7 | Upstash | **local** (npx), hosted (OAuth or a key) | `@upstash/context7-mcp@4.7.3` | nothing; a key raises its limits | MIT | `upstash/context7`, 65,246 |
| Chrome DevTools | Google (Chrome DevTools) | **local** (npx) | `chrome-devtools-mcp@1.13.0` | Google Chrome | Apache-2.0 | `ChromeDevTools/chrome-devtools-mcp`, 58,713 |
| Playwright | Microsoft | **local** (npx) | `@playwright/mcp@0.0.86` | a browser Playwright can drive | Apache-2.0 | `microsoft/playwright-mcp`, 39,982 |
| GitHub | GitHub | **Docker** with a personal access token | `ghcr.io/github/github-mcp-server@sha256:040c4e99…` (release 2.2.0) | Docker, a GitHub token | MIT | `github/github-mcp-server`, 34,660 |
| Firecrawl | Firecrawl | **local** (Firecrawl Local), hosted (OAuth or a key), package with a key | `firecrawl-mcp@3.40.0` | Firecrawl Local, or a key | MIT | `firecrawl/firecrawl-mcp-server`, 7,877 |
| Exa | Exa | **hosted** | `remote:https://mcp.exa.ai/mcp` (3.5.1) | a sign-in, or a key | MIT | `exa-labs/exa-mcp-server`, 5,254 |
| Notion | Notion | **hosted** | `remote:https://mcp.notion.com/mcp` (1.0.1) | a Notion sign-in | MIT | `makenotion/notion-mcp-server`, 4,721 |
| Supabase | Supabase | **hosted** | `remote:https://mcp.supabase.com/mcp` (0.19.0) | a Supabase sign-in | Apache-2.0 | `supabase-community/supabase-mcp`, 3,022 |
| Brave Search | Brave | **local** (npx) | `@brave/brave-search-mcp-server@2.2.0` | a Brave Search API key | MIT | `brave/brave-search-mcp-server`, 1,585 |
| Atlassian | Atlassian | **hosted** | `remote:https://mcp.atlassian.com/v2/mcp` (2.0.0) | an Atlassian sign-in | Apache-2.0 | `atlassian/atlassian-mcp-server`, 1,185 |
| MongoDB | MongoDB | **local** (npx) | `mongodb-mcp-server@3.3.0` | a connection string | Apache-2.0 | `mongodb-js/mongodb-mcp-server`, 1,163 |
| Sentry | Sentry | **hosted** | `remote:https://mcp.sentry.dev/mcp` (0.50.0) | a Sentry sign-in | FSL-1.1-ALv2 | `getsentry/sentry-mcp`, 973 |
| Neon | Neon | **hosted** | `remote:https://mcp.neon.tech/mcp` (2.0.0) | a Neon sign-in | MIT | `neondatabase/mcp-server-neon`, 667 |
| Sequential Thinking | MCP reference servers | **local** (npx) | `@modelcontextprotocol/server-sequential-thinking@2.2.0` | nothing | Apache-2.0 and MIT | `modelcontextprotocol/servers`, 92,150 (shared) |
| Memory | MCP reference servers | **local** (npx) | `@modelcontextprotocol/server-memory@2.2.1` | nothing | Apache-2.0 and MIT | `modelcontextprotocol/servers`, 92,150 (shared) |

Firecrawl Local (announced 2026-11-18) runs scrape, crawl and map as Rust primitives on the user's machine; the MCP server talks
to it through `FIRECRAWL_API_URL`. The engine's own web tools also use Firecrawl, and pointing them at the same local instance
is a follow-up **[verify]**.
