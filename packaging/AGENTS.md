# AGENTS.md: packaging

How boopis reaches a terminal: the installers (`scripts/install.sh`, `scripts/install.ps1`), the Arch install script (`arch/boopis.install`) and the art they and the app's binary (`boopis --version`, `boopis doctor`) draw. Why the art is data with three renderers: ADR-0026. Also the macOS bundle's Info.plist and entitlements (`macos/`).

The logo's rules and its static SVG files are in `brand/logo`, the app icons in `brand/icons`.

The host's `brand.rs` is the reference renderer; `brand/render.awk` and `brand/render.ps1` must print the bytes in `brand/golden/`. `install.sh` and `install.ps1` carry the art between `>>> brand` markers, written by `scripts/embed-brand.sh`.

`server/setup.sh` sets up a rented server over SSH (ADR-0070). The server checks its SHA-256 before it runs, and its standard output is one JSON line per stage and nothing else: the host parses it. The engine runs there as a user of its own with no password and no sudo, its only way in the app's key, because a gateway ticket goes to the gateway's own user alone and the administrator's login is used for the run only. The script never deletes what it finds in the engine's place, and sets `approvals.timeout` to a year so a bot that asks while nobody looks is not denied.

The macOS app and `hx` use the hardened runtime and never the App Sandbox (`docs/RELEASING.md`, "macOS"). `macos/Info.plist` has a usage sentence for everything the app or a tool it starts may ask macOS for. `macos/boopis.entitlements` has no code-signing exception, because the host needs no JIT and loads only system libraries. `macos/runtime.entitlements` follows Hermes's own desktop app: CPython's JIT and libffi need writable then executable memory, and the engine installs extensions later that library validation would refuse.

In the Arch package `hx` goes under `/usr/lib/boopis`, not `/usr/bin`: `hx` is Helix's command name. `brand/make-readme-terminal.py` replays a real release: its tag, size and hash change only to another real release's.

## The art format (`boopis.art`)
One line per record; `#` starts a comment line. A **cell** is 2x2 **pixels**, drawn with the quadrant blocks (`▘▝▀▖▌▞▛▗▚▐▜▄▙▟█`), so a pixel is half a cell wide and half a cell tall.
- `format 1`
- `color <name> <#rrggbb | -> [hole]`: `-` is the terminal's own foreground (the ink: the wordmark takes it, so it is right on a light and a dark theme). A `hole` colour (the bots' eyes) is not drawn without colour.
- `sprite <name> <color>` then rows of `.` (nothing), `#` (the sprite's colour) and `o` (the eye colour), then `end`.
- `text <name> <string>`: the one-line logo (`compact`, `compact.ascii`).
- `scene <name>` with `slot <slot> <x> <y> <sprite>` (pixels), then `end`.
- `anim <scene>` with `frame <ms> <slot>=<sprite>[@dy] ...` (dy in pixels, up is negative), then `end`. The parser refuses an animation over 1.5 s in total.
- A cell holds at most one body colour and the eye colour; anything else is refused by the parser.
- Colour: truecolor, 256, 16, then none (`mono`: no escape codes, eyes are holes). The 256 and 16 fallbacks are the nearest palette colour by squared RGB distance (rules in `brand.rs`, copied exactly in `render.awk` and `render.ps1`).

## Terminal rules (the same in all three renderers and in the installers)
- No colour: `NO_COLOR` set and non-empty, `TERM=dumb`, output that is not a terminal, or `--no-color`.
- Colour level: `COLORTERM` of `truecolor` or `24bit` (or Windows Terminal) is truecolor; a `TERM` ending in `256color` is 256; any other terminal is 16.
- Unicode (the blocks, `✓ ✗`, the rounded box): a UTF-8 locale. Otherwise ASCII marks and `boopis` in plain letters.
- Animation (at most 1.5 s, at the start only): an interactive UTF-8 terminal, `CI` unset, `BOOPIS_NO_ANIMATION` unset, empty or `0`. The installer starts the download before the banner, so the animation never holds the work up.
- Marks: ✓ in moss green, ! in terra, ✗ in nina red: the bots' own colours, never a colour of their own.

## The README's images
`.github/readme/` holds what the README shows: the hero and the terminal (made by the two scripts above, each with `--check`, so they cannot drift from the art, the logo or `install.sh`) and the app screenshots (`apps/desktop/ui/tests/readme-shots.mjs`, on the e2e build's mock data). Change the art or the installer's wording, then run `packaging/brand/make-readme-terminal.py` and read the diff.

## Changing the art
Edit `brand/boopis.art`, then run `UPDATE_GOLDEN=1 cargo test -p boopis-host brand` and read the diff, then `scripts/embed-brand.sh`, `scripts/test-brand.sh` and `scripts/test-install.sh`. The wordmark's letter shapes come from Libre Franklin (SIL OFL 1.1), as the logo's own do.

## What not to do
- Do not add a colour that is not the ink, a bot's colour or the eye ink. No gradients, no emoji.
- Do not pipe a download into a shell inside an installer; the installers only download a release file, check its sha256 and install it.
- Do not ask for `sudo` except under `--system`.
- Do not make the installers write anything that is not in the manifest: `--uninstall` removes exactly the manifest.
