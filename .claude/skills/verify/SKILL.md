---
name: verify
description: Run boopis headless and look at it, to check a change by using the app the way a person would. Use after a change to the UI, the desktop host, the plugin or hx, before committing it, and when asked to run, start or screenshot the app.
---

# Verify a change in the running app

Go through the part that changed, try one thing that should be refused or fail, and look at every screenshot you take. Report what you did, what you saw and the console errors. Use test data only: the mock build and the fake model need no key.

Take the smallest of these that can show the change.

## The UI alone: seconds

The `e2e` build draws the whole app on mock data in Chromium.

```sh
cd apps/desktop/ui
pnpm install --frozen-lockfile
pnpm exec vite build --mode e2e
cd ../../..
node .claude/skills/verify/shot.mjs /tmp/shot.png '' 1440x900 Bots
node .claude/skills/verify/shot.mjs /tmp/first-run.png '?firstrun=journey'
```

The arguments are the picture, the page's query, the window's size, then the exact texts to press in order. It exits 1 on a console error.

To drive a flow, `node tests/smoke/run.mjs <part>` in `apps/desktop/ui` runs one part of the smoke. The parts are listed at the top of `tests/smoke/run.mjs`; `first-run` takes about 45 seconds.

One state of one component: `pnpm lab:check --story <id>` (unverified here).

Chromium is not what ships. On Linux the app draws in WebKitGTK, so a change to motion, blur, masks or canvases needs the next section too.

## The whole app: about three minutes, once you have a build

This is the packaged app under Xvfb with a real Hermes gateway and the fake model. It makes a session, sends a message, makes a bot and goes through its interview.

It needs `xvfb-run`, `WebKitWebDriver` (`webkit2gtk-driver`), `xdotool` and `uv`.

```sh
SP=$HOME/hermes-e2e bash scripts/install-hermes-e2e.sh
HX_E2E_HERMES_ENV=$HOME/hermes-e2e HX_BIN=<app>/usr/bin/hx HX_SMOKE_HIDE=5 \
  uv run --no-project --python 3.11 --with ruamel.yaml \
  python tests/e2e/smoke_desktop.py <app>/AppRun /tmp/smoke.png
```

The first line takes about a minute and is needed once. The driver's port is fixed (4455), so run one at a time. The smoke stops everything it started however it ends, and refuses to start while another program holds the port, naming it; only `kill -9` on the smoke itself leaves a driver behind.

Getting `<app>`:

- **From CI**. List a run's artifacts with `gh api repos/aphesist/boopis/actions/runs/<run>/artifacts`, download `ci-appimage` from a `ci.yml` run (kept one day) with `gh api repos/aphesist/boopis/actions/artifacts/<id>/zip > app.zip`, or `boopis-linux-x86_64-appimage` from a `release.yml` run (kept 30 days; that one is unverified), unzip it, then `chmod +x` the AppImage and run it with `--appimage-extract` in an empty folder. `<app>` is `squashfs-root`. Check that the run's commit is the one you mean to test.
- **From your tree**. The host takes 4 to 7 minutes on this machine once its dependencies are built. Install the packages in the `rust` job of `.github/workflows/ci.yml`. Run `pnpm build:desktop` in `apps/desktop/ui`, then `cargo build -p boopis-host --bin boopis --features tauri/custom-protocol`, and `cargo build -p hx` if you changed it (that step is unverified). Copy an extracted AppImage and replace `usr/bin/boopis`, `usr/bin/hx` and `usr/lib/boopis/plugin/boopis` with yours. The bundled engine stays that build's.

A change to the plugin alone: `smoke_desktop.py` copies `plugins/boopis` from your tree into the test home, so any recent build will do (read in `tests/e2e/stack.py`; not tried with a changed plugin).

## What this does not show

- A real model, a real sign-in, real containers and the Arch package. Only the owner's machine has them. Say so when the change touches one.
- Speed. The machine draws in software and is shared, so compare a run with another run on the same machine, never with a desktop.
- WebDriver's own screenshot hangs on the Bots view in WebKitGTK. Grab the X display instead (`ffmpeg -f x11grab`).

If a step here is wrong, fix this file in the same change.
