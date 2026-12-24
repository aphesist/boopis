# AGENTS.md: apps/desktop

A Tauri host (`src-tauri/`, Rust) and a UI (`ui/`, TypeScript and Vite, no framework). Read the half you are changing. This file
holds only what the code does not show. When it disagrees with the code, trust the code and say so in your report. A rule that no
longer makes sense is worth challenging: say why, and what you would do instead.

# The UI half: `ui/`

## The screen is its board

The owner designs the UI. An earlier build made from written specs passed every check and was rejected because it looked nothing
like his boards, so the order is fixed.

1. **What decides**, highest first: the owner's latest words; his recorded decisions (`docs/design/v7/DECISIONS.md`, and
   `docs/refactor/OWNER.md` word for word); the latest approved board; the kit; the written spec. The v6 design system was
   retired on 23 December and its folder is gone: a rule id that cites it (`R-...`) means what its check in
   `ui/tests/lab/rules.mjs` does, and nothing more.
2. **Find the reference before you write code.** `docs/design/v7/COVERAGE.md` has one row per screen and state and names its board
   or decision. Several boards were replaced by later ones; its header says which wins. The board sources are in
   `docs/design/v7/boards/`. The approved images are on another branch:
   `git fetch origin w33/boards-archive:refs/remotes/origin/w33/boards-archive`, then `git show origin/w33/boards-archive:<path> > <file>`.
   Open the image and look at it. A description of a board, in any document, is not the board.
3. **Compare the real app screen with it**, dark and light: `pnpm lab:board <board>`, then open the sheet it writes.
4. **Green checks prove rules, not looks.** The lab, the unit tests and CI can all pass on a screen that is not its board. Report a
   screen as matching only with the sheet, and say which states you did not compare.
5. **Where no board or decision covers what a person sees or how it moves**, build it from kit parts after the nearest board, and list
   it in your report as your choice, with a picture. It is not decided until the owner has seen it.
6. **A board draws one state.** A finished component works in all of them: empty, long names, narrow, hover, focus, keyboard,
   loading, failed. Nothing that worked before is lost.
7. **A control whose feature does not exist is not shown** (`later()` in `modules/chat/compose.ts`). The voice circle is the
   owner's one exception: it always shows and says what it needs.
8. Where a lab rule flags what a board draws, the board wins: change the rule and name the board beside it.

Read the rows of `docs/design/v7/DECISIONS.md` for the surface you touch. Several undo what a board or an older document shows.

## How the code is kept

- **Looks live in the kit** (`src/components/v7/`, imported as `@boopis/ui`). Modules compose and place, so one fix reaches every
  screen. To add or change a component, read `docs/kit/RULES.md` first. Before writing a helper, look in the reuse registry
  (`docs/STANDARDS.md` section 9): scrolling, enter and exit, layout moves, live patching, selection and progress each have one.
- **Modules read data only through `DataProvider`** (`src/data/README.md`). An unknown value is `null` and is shown as unknown.
  Mock content never appears in a live session.
- **A governed session that fails to get its mode is closed**, never used ungoverned (`ensureLive`, `host/live-provider.ts`).
- **Every word a person reads** follows `docs/kit/RULES.md` section 7: short, one sentence, no mechanics. The engine is never
  named (ADR-0031): an error is shown as its catalog sentence (`host/errors.ts`), never as the engine's words.
- **A reason no test can hold** is in `docs/ui-notes/`, one file an area. Read your area's before changing it.
- WCAG 2.2 AA is the floor, and an accessible name contains the visible text, in order. The lab runs axe on every story.
- No new dependency or framework without an ADR.
- The guards in `src/guards/` have red lists (`red.json`, and `scripts/structure-red.json` for file and comment length). A count may
  only go down. New files stay under 400 lines (Rust 600).
- A comment is not a rule, and a rule is not left in a comment: it goes in a check, in this file, or in the decisions list.

## The engine is WebKitGTK

Some machines paint every frame on the CPU, at large buffer sizes. Chromium hides the faults that shows, so check motion on WebKitGTK
at 30 frames a second or more (`tests/perf/README.md`, `tests/e2e/dock_webkit.py`).

- Animate `transform` and `opacity`. In a handler read layout first and write after (`core/frame`): one read after a write restyles
  the whole page.
- No mask, `clip-path` or `filter` on something that scrolls or moves. Text painted through a mask or a clipped gradient has
  come out invisible here.
- **An orb is never taken out of the page, put back or redrawn.** Its canvas is empty until the worker paints again. Change its
  attributes in place.
- Reduced motion dips; it never snaps and never freezes an orb.
- Do not add a second always-moving thing far from the first: above ten changed rectangles a frame, the box around all of them repaints.
- Corners are paths, because this engine has no `corner-shape`. A container declares `--r-outer` and `--pad` and the rest is derived
  (`components/corners.css`); hand-set radii and tooltip offsets are what broke before.

## Check your work

In `apps/desktop/ui`, after `pnpm install --frozen-lockfile`:

```sh
pnpm typecheck && pnpm exec vitest run <the tests of what you changed>
pnpm lab:check --story <id>            # the stories you touched
pnpm lab:board <board>                 # every board the screen stands on, then open the sheet
pnpm test && pnpm lab:static           # once, at the end
pnpm test:smoke [part]                 # once, at the end; the parts are listed at the top of tests/smoke/run.mjs
```

The full lab takes over an hour: leave it to CI unless asked. Accept a golden (`--update`) only for a change you meant, after looking
at it. On a machine with its own Chromium, do not run `playwright install`.

# The host half: `src-tauri/`

The host is the machine authority (`docs/ARCHITECTURE.md` section 1): the engine's lifecycle, the gateway link, secrets, windows,
files, the microphone. It decides no work and draws nothing. Before changing the gateway, secrets, sign-ins, the window or the
microphone, read that section of `docs/HOST-NOTES.md`: the reasons there cannot be seen in the code.

## What must stay true

- **The web view never holds a ticket, a token or a secret**, and no command returns one. It holds a connection id. No secret
  reaches a log at any level.
- **The UI opens no socket.** A browser always sends `Origin`, which the gateway refuses. The local engine is dialled on loopback only;
  a rented server is dialled only at the address the person trusted.
- **A frame's `params` and `result` pass through byte for byte.** Responses are never dropped, and every queue has a bound.
- **Only the gateway this run started may read secrets**, checked by process, not by token alone: tools an agent runs are its
  children and are refused. The token is written to no file.
- **The engine owns its files.** Change its configuration through its own CLI or RPC. Setup changes three of its settings and no
  others (`bots::SETUP_SETTINGS`).
- **Never stop the engine over running work, or a gateway boopis did not start.** The person's own engine may be serving other
  programs. A restart for a new key while something runs is the person's choice.
- **An agent, a form or a mod never chooses what the host runs.** A sign-in names a provider id; the program comes from
  `apps/shared/data/logins.json`.
- **boopis never reads a Claude credential.** It asks the person's own `claude`, always with `--claudeai`: `--console` bills API use.
- **Only the person's press opens the microphone** (`dictation_start`). Audio and dictated words go to no file, log or socket.
- **A bot may propose a team change, never apply or approve one** (ADR-0061).
- **Fail closed:** what cannot be answered is declined, and what cannot be checked is refused. Never run an installer in a test.
- **Labs, models and routes are data** (`apps/shared/data/`), and heavy models join a ladder only on the person's word (ADR-0037).
- Every limit is a value in `config::Limits`. A blocking call goes to `spawn_blocking`.
- What a server or parser said goes to Diagnostics (`error::kept`, or `error::kept_hiding` with the secret in play). The person
  reads one plain sentence.
- Every HTTPS agent uses `tls::config()`: one that names no crypto provider panics at run time.
- Renderer and GPU switches are decided per machine (ADR-0024). A blanket `WEBKIT_DISABLE_DMABUF_RENDERER=1` puts every machine on
  CPU painting; for a blank window try `BOOPIS_RENDERER=shm`.

## Check your work

```sh
cargo fmt --all --check && cargo clippy -p boopis-host --all-targets -- -D warnings
cargo test -p boopis-host --lib <module>      # while working; the whole package once at the end
HX_UPDATE_BINDINGS=1 cargo test -p boopis-host bindings   # after changing a command or its types; never edit bindings.ts
```

Packages to build on Linux: `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev
build-essential pkg-config libasound2-dev cmake clang`. The tests against a real engine skip without `HX_E2E_HERMES_ENV`, and a skipped
test proves nothing: say so. Bundles and releases: `docs/RELEASING.md`. Running the app: `cargo tauri dev` from `src-tauri`.

## Where to look

| For | Read |
|---|---|
| connectors, forms, sign-ins | `docs/CONNECTORS.md`, `docs/FORMS.md`, ADR-0030, ADR-0039 |
| where bots work, servers | `docs/specs/bots-computer.md`, ADR-0067, ADR-0070 |
| host protections, team plans | `docs/specs/host-protections.md`, `docs/specs/team-ops.md` |
| the store, mods, the local API | `docs/STORE.md`, `docs/MODS.md`, `docs/LOCAL-API.md` |
| dictation | ADR-0059, `crates/boopis-dictation/README.md` |
| choosing another engine | `docs/ENGINE.md` |
| the UI lab and its checks | `docs/UI-LAB.md` |
