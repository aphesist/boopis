<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/boopis-hero-on-dark.svg">
    <img src=".github/readme/boopis-hero-on-light.svg" alt="boopis" width="560" height="213">
  </picture>
</p>

<p align="center">
  A personal agentic harness. Each bot is an agent of its own that learns how you work and works for you.<br>
  On the subscriptions you already pay for, your own keys, or free models. No new monthly fee.
</p>

<p align="center">
  <a href="LICENSE"><img alt="Apache-2.0" src="https://img.shields.io/github/license/aphesist/boopis"></a>
  <a href="https://github.com/aphesist/boopis/releases"><img alt="latest release" src="https://img.shields.io/github/v/release/aphesist/boopis?include_prereleases&label=release"></a>
</p>

<p align="center">
  <a href="#meet-the-bots">The bots</a> ·
  <a href="#install">Install</a> ·
  <a href="#first-run">First run</a> ·
  <a href="#give-a-bot-a-computer">A computer</a> ·
  <a href="#rules-and-approvals">Rules</a> ·
  <a href="#sessions-and-governance">Sessions</a> ·
  <a href="#the-ledger">Ledger</a> ·
  <a href="#build-from-source">Build</a> ·
  <a href="#docs">Docs</a>
</p>

<p align="center">
  <img src=".github/readme/boopis-installer.svg" alt="A terminal running the boopis installer: the banner with six bots, a download, a checked hash, and a box that says boopis is ready." width="640">
</p>

> boopis is under construction. The latest release, `v0.1.10`, is a pre-release from November 2026. This page describes the current source: the bots' computers, the rules list, the first run with the boopis bot, feedforward and questions that wait in the reply came after that release and are not in one yet. Linux is where boopis is developed and tested; [Platforms and status](#platforms-and-status) says what the rest does.

## Meet the bots

boopis is a desktop app. You work with bots.

- **Each bot is its own agent**, with a name, a look, a role and its own instructions, memory and skills. It keeps what it learns about how you work.
- **It works when you are not there.** A bot runs routines on a schedule, in plain words, and you can pause one.
- **It has a computer of its own**, rules it follows, and a ledger of what it did. The sections below say how each works.
- **One click to talk to any of them.** The dock holds every bot as an orb. Bots also work together in rooms.
- **The boopis bot is your main bot.** It makes and runs the others.

Bots run on the models you already have. Sign in with your Claude subscription (through your own Claude Code), your ChatGPT subscription or your Antigravity plan (through your own `agy`), paste a key (Anthropic, OpenAI, Gemini, OpenRouter and more), or use free models with no account. Settings › Models lists every way there is.

## Install

Every route installs the same app, with its engine inside. Nothing else is needed first.

### Windows

```powershell
irm https://raw.githubusercontent.com/aphesist/boopis/main/scripts/install.ps1 | iex
```

This downloads the setup from the latest release, checks its sha256 against the release's `SHA256SUMS`, and runs it for your user. It needs no administrator rights. From a pipe the switches are not available: set `$env:BOOPIS_VERSION = 'v0.1.10'` first to choose a release.

Or download `boopis_<version>_x64-setup.exe` from [Releases](https://github.com/aphesist/boopis/releases) and run it.

- **SmartScreen will warn you.** The installer is not signed. Click **More info**, then **Run anyway**.
- WebView2 is downloaded by the installer if your machine lacks it.
- The Windows build is early. [Platforms and status](#platforms-and-status) says what does not work yet.

### Linux

```sh
curl -fsSL https://raw.githubusercontent.com/aphesist/boopis/main/scripts/install.sh | bash
```

This puts the AppImage in `~/.local/share/boopis/`, a `boopis` launcher in `~/.local/bin/`, and a menu entry with icons. It asks for no `sudo` unless you pass `--system`. Flags go after `bash -s --`, for example `| bash -s -- --version v0.1.10`.

| Flag | What it does |
|---|---|
| `--version vX.Y.Z` | install that release instead of the latest |
| `--file PATH`, `--sha256 HEX` | install a file you already have, and the hash it must have |
| `--prefix DIR` | where to install (default `~/.local`) |
| `--system` | install for every user, with `sudo` (the only place it is asked for) |
| `--icon light\|dark` | which icon the menu entry uses (both are installed) |
| `--yes`, `--quiet`, `--no-color` | ask nothing, print nothing, or print no colour |
| `--uninstall` | remove exactly what the installer installed |

**On Arch**, use the native package from [Releases](https://github.com/aphesist/boopis/releases). It is built against the system's WebKitGTK and updates through pacman:

```sh
sudo pacman -U boopis-*.pkg.tar.zst
boopis
```

**The AppImage** on its own:

```sh
chmod +x boopis_*.AppImage
./boopis_*.AppImage                              # needs FUSE 2 (on Arch: sudo pacman -S fuse2)
./boopis_*.AppImage --appimage-extract-and-run   # without FUSE 2
```

Keys you type into boopis go to your system keychain. With no keychain running, boopis keeps them in an encrypted file in its own data folder.

### macOS

**Not usable in a release yet.** The disk image in `v0.1.10` carries the app window and not its engine, so setup cannot finish. The current source builds a complete app for Apple silicon (macOS 13 or later); it is not in a release yet. Until a build is signed and notarised, macOS asks you to allow it in System Settings › Privacy and Security. `install.sh` installs the disk image to `~/Applications` with a launcher in `~/.local/bin/`.

### Verify, and uninstall

Every release carries a `SHA256SUMS` file over all of its files, and the installers check it for you. To check by hand, in the folder with your download:

```sh
sha256sum -c SHA256SUMS --ignore-missing
```
```powershell
Get-FileHash .\boopis_0.1.10_x64-setup.exe -Algorithm SHA256
```

Uninstalling removes what the installer put there, from the list it wrote, and nothing else. Your data is kept; on Linux, delete `~/.local/share/dev.aphesist.boopis` to remove it too.

```sh
bash ~/.local/share/boopis/uninstall.sh                     # Linux, the uninstaller the installer left
curl -fsSL https://raw.githubusercontent.com/aphesist/boopis/main/scripts/install.sh | bash -s -- --uninstall
```

On Windows, use Settings › Apps › boopis, or the script's switch (a script run from a file needs the execution policy bypassed):

```powershell
irm https://raw.githubusercontent.com/aphesist/boopis/main/scripts/install.ps1 -OutFile install.ps1
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall
```

The Windows script takes `-Version`, `-File`, `-Sha256`, `-Yes`, `-Quiet`, `-NoColor` and `-Uninstall`. On Arch, `sudo pacman -R boopis` removes the package.

## First run

boopis says hi, then gets its engine ready: it unpacks the engine it carries into its own folder and gives it a private home. Nothing else on your computer is touched.

1. **Pick a model.** boopis shows what this computer already has, the plans you can sign in with, the keys you can paste and the free models. Change it later in Settings › Models.
   - **Your Claude subscription.** boopis runs the official Claude Code you installed, and **Sign in** runs Claude Code's own login. boopis never sees your Claude credentials.
   - **Your ChatGPT subscription.** Sign in on OpenAI's own page with a code. The tokens go to your keychain, and boopis renews them.
   - **Your Antigravity plan.** On Linux and macOS, boopis finds the `agy` program you installed and signed in to, and runs it with a clean environment, so no other provider's key reaches it. boopis never sees your Google login. Gemini models are used by themselves; the Claude models your plan includes are there to pick by name.
   - **Your own keys.** A key goes to your keychain and reaches the engine from there, never through a config file or the chat.
   - **Free models.** Nous's free tier needs no key and no sign-up; OpenRouter's free models need an OpenRouter key. Their limits are theirs.
2. **Try it.** boopis reads a draft in front of you and marks what it would otherwise ask you later. Open a mark, pick a reading, then keep the reading on or turn it off. With no model connected yet, it shows a recorded example and says so.
3. **Sessions.** The app opens around the same two eyes that said hi. They ask for a project folder, then how careful sessions should be, and tell you when you're set.
4. **Meet boopis.** The eyes say there is one more thing, turn into the boopis bot, and the Bots tab opens by itself. In its chat the bot asks what you want help with, where your bots should work and what to call you, then proposes a starter team. You read the plan and hold to build it.

It is one sequence, start to end. Close boopis halfway and it picks up where you left off; **Later** leaves the bot waiting for you in Bots.

Already run the engine yourself? Start with `boopis --engine existing`; [`docs/ENGINE.md`](docs/ENGINE.md) has the details.

## Give a bot a computer

A bot does its work on a computer of its own. You choose where, once for all bots, and change it for one bot in its sheet. A change applies from the bot's next conversation.

- **This computer.** Each bot gets its own container on your machine, with nothing of yours inside by default. Add one project folder per bot if you want it to see one. boopis works with the Docker or Podman you have, and can install Docker through your system's own password prompt.
- **A server you rent.** Give its address and your login. boopis sets up its own engine there, with a container per bot, or joins one that already runs there. The admin password is asked once, for the setup run only, and is never stored. Move a bot to the server and back; its memory, skills and conversations go with it.
- **A computer of yours.** Pair it by comparing a code both computers show, then lend it over SSH. boopis can wake it from here when it sleeps. Bots there work over SSH, without a container.

**Watch the screen.** A bot in a container has a live screen. Watch it work, or take control: the bot pauses and says so, and carries on when you say you're done.

All of this is new and not in a release yet. The automated tests stand in for the engine on a server; the check on a real rented server is a manual release step ([`docs/RELEASING.md`](docs/RELEASING.md)). Docker on a lent computer of yours is built but not offered yet.

## Rules and approvals

A bot runs everything no rule covers. It stops and asks only where you told it to.

- **One rules list for every bot**, in plain sentences, in Settings › Approvals. It ships with eight rules, each editable and removable. Three are about the world outside and always ask: rewriting git history or deleting cloud resources, sending messages or publishing, and spending money. Five are about the computer the work runs on: deleting files outside the workspace, running as root or installing packages, touching the system, reading secrets, and changing the network.
- **A bot on a computer of its own is not asked about that computer.** In a container, on a server or on another computer of yours, `sudo` and `rm -rf` are the bot's own business, so those five do not stop it. They ask only when a bot works directly on your computer, and a rule you edited or wrote yourself always asks.
- **A bot can have its own rules** on top: extra asks, things it may never do, and things it may do without asking.
- **A pattern check and a reviewer** (the cheapest model you have connected, changeable) decide whether a step matches a rule. If the reviewer fails, the step waits.
- **The card.** When a bot stops, its card says what it wants and which rule it met. Allow once, Allow all this turn, Deny, or Always allow, which drafts a narrow exception you edit before it is saved. Approving is a one-second hold.
- **A bot never answers for you.** Approvals come only from you, and a bot's question waits with no time limit.
- **Budgets.** A cap per run for each bot and a monthly budget for the team. Reaching one pauses and asks you.

## Sessions and governance

The Sessions tab is the coding harness: point an agent at a folder and work with it there, next to your bots.

Underneath runs the governance, published separately as [contraprova](https://github.com/aphesist/contraprova). In governed mode, the default:

- **The model you talk to plans.** It reads the code and writes briefs. It cannot change files.
- **The cheapest model executes.** Each brief goes to the bottom of a ladder of models.
- **A gate decides.** Your project's check, your tests for example, runs in an OS sandbox. Only `ship` writes your files, and a failed gate puts them back byte for byte.
- **Only a gate failure buys a stronger model.** It climbs one rung, carrying the brief and what failed. boopis picks the model, never the model itself.

The measured results are contraprova's; read them there. An ungoverned mode runs the one model you choose, with the same ledger. A bot can be governed too, wherever it works.

Also in a session:
- **Feedforward.** The agent reads your draft while you type and marks what is ambiguous, missing or assumed. Open a mark to pick a reading or type your own, or leave it. The answers go with the message, so the reply starts from what you meant and nobody has to ask back. The draft is read by the cheapest fast model of the provider the message goes to. On by default.
- **Questions that wait in the reply.** When a governed session's agent needs something from you, it asks inside its reply and waits there for 60 seconds. Answer, and it goes on with your answer in the same reply. Say nothing, and it goes on with its guess, marked "(my guess)". The question stays as a card, and a late answer reaches it as one correction, not a second reply. Bots never do this: a bot asks only where your rules say it must, and waits for you.
- **Forms.** When the agent needs a key, a choice, a sign-in or a permission, it asks with a card and you answer in place. A secret goes to the keychain and never to the agent.
- **Connectors and the store.** One store for skills, connectors (MCP servers), plugins and mods, each marked by how much it was checked, with what it reaches shown before you install. Any other MCP server works too.
- **Claude Code mods and formats.** Claude Code skills, plugins, hooks, commands, subagents and MCP servers load unchanged, as do several other agents' formats ([`docs/COMPAT.md`](docs/COMPAT.md), [`docs/MODS.md`](docs/MODS.md)).

## The ledger

Every session, a bot's included, writes a ledger: one line per event, each carrying the hash of the one before it, so a line changed afterwards breaks the chain. Tool calls, gate verdicts, ships, approvals and what each model used are all in it. Tool arguments are hashed, never stored, and dollars are computed from tokens, never stored.

Each ledger is a file in the bot's own folder (`boopis/ledger/<session>.jsonl`). The format is contraprova's, byte for byte, so contraprova's own `verify`, `cost` and `report` read a boopis ledger as it is. [`docs/LEDGER.md`](docs/LEDGER.md) lists every event.

## From a terminal

`boopis` is also a command: `boopis doctor` reports on this machine, and `boopis bots`, `boopis team`, `boopis groups`, `boopis run` and `boopis connectors` manage bots, teams, group chats and connectors from a terminal. [`docs/CLI.md`](docs/CLI.md) has every command. Your own tools can read boopis through its local API ([`docs/LOCAL-API.md`](docs/LOCAL-API.md)).

## Platforms and status

| Platform | Install | Status |
|---|---|---|
| **Linux x86-64** | `install.sh`, AppImage, Arch package | Developed and tested here. |
| **Windows x86-64** | `install.ps1`, setup `.exe` | Early. Keys typed into boopis do not reach the engine yet (the free models and the Claude subscription need none). The command sandbox has never run on Windows, mods are off. Unsigned. |
| **macOS, Apple silicon** | `install.sh`, a `.dmg` | Not usable in a release yet: see [macOS](#macos). |

## Build from source

You need Rust (1.97 or newer; `rust-toolchain.toml` picks it), Node with pnpm, and Python 3 with `ruff`, `pyright` and `pytest` for the plugin. On Linux, Tauri needs its prerequisites, and dictation needs ALSA's headers, CMake and clang:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev build-essential pkg-config \
  libasound2-dev cmake clang
```

The checks that gate every change:

```sh
cargo fmt --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
(cd plugins/boopis && ruff check . && pyright && pytest)
(cd apps/desktop/ui && pnpm install --frozen-lockfile && pnpm typecheck && pnpm test)
shellcheck scripts/install.sh scripts/embed-brand.sh scripts/test-brand.sh scripts/test-install.sh && scripts/test-brand.sh && scripts/test-install.sh
```

Run the app with the UI live, on an engine you have installed:

```sh
cargo install tauri-cli --locked
cd apps/desktop/src-tauri && cargo tauri dev
```

Build the Linux AppImage with the engine inside it (the steps and what they need are in [`docs/RELEASING.md`](docs/RELEASING.md)):

```sh
scripts/build-runtime.sh                  # the engine's runtime, once
scripts/stage-bundle.sh                   # the plugin, hx and the runtime, into the app
cd apps/desktop && NO_STRIP=true cargo tauri build --bundles appimage --config src-tauri/tauri.bundle.conf.json
```

Read [`AGENTS.md`](AGENTS.md) first if you mean to change something: it has the invariants and where everything lives.

## Docs

- [`AGENTS.md`](AGENTS.md): the invariants and where everything lives
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/STANDARDS.md`](docs/STANDARDS.md): how it is built and written
- [`docs/DECISIONS.md`](docs/DECISIONS.md): why, one record per decision
- [`docs/specs/README.md`](https://github.com/aphesist/boopis/blob/w33/repass/docs/specs/README.md): one spec per feature, among them [the bot's computer](https://github.com/aphesist/boopis/blob/w33/repass/docs/specs/bots-computer.md) and [the rules](https://github.com/aphesist/boopis/blob/w33/repass/docs/specs/rules-engine.md)
- [`docs/ENGINE.md`](docs/ENGINE.md), [`docs/CLI.md`](docs/CLI.md), [`docs/LOCAL-API.md`](docs/LOCAL-API.md): the engine, the command line, the local API
- [`docs/STORE.md`](docs/STORE.md), [`docs/CONNECTORS.md`](docs/CONNECTORS.md), [`docs/FORMS.md`](docs/FORMS.md), [`docs/MODS.md`](docs/MODS.md), [`docs/COMPAT.md`](docs/COMPAT.md): the store, connectors, forms, mods, and the formats it reads
- [`docs/PROTOCOL.md`](docs/PROTOCOL.md) and [`docs/LEDGER.md`](docs/LEDGER.md): the wire and the event log
- [`docs/RELEASING.md`](docs/RELEASING.md): releases, the installers, Arch, Windows, macOS, the bundled engine
- [`docs/BRANDING.md`](docs/BRANDING.md) and [`packaging/AGENTS.md`](packaging/AGENTS.md): the name, and the terminal art the bots are drawn from

## Acknowledgements

- [Hermes Agent](https://github.com/NousResearch/hermes-agent) by Nous Research is the engine, bundled and used unmodified. The app never names it; this page does.
- [contraprova](https://github.com/aphesist/contraprova) is where the governance comes from: the ladder, the gate, the hash-chained ledger, and the measurements.
- The wordmark's letters are Libre Franklin (SIL OFL 1.1). Everything else third-party that boopis includes, and its licence, is in [`NOTICE`](NOTICE).

## Licence

Apache License 2.0. See [`LICENSE`](LICENSE).
