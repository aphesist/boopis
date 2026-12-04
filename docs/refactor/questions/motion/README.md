# Motion and the selected mark, measured (L-code-17, L-motion-11, L-motion-12)

| File | What it shows |
|---|---|
| `tile-slide.png` | The SelectedMark tile mid-slide, forward (1 to 4) and back (4 to 0), at 40 and 190 ms on Smooth, equal faces and words of different widths, Chromium 158 and WebKitGTK 2.52.6 (CPU path), 2x. The faces stay over the tile; the tile takes the interpolated width (measured equal to the spring's progress in both engines) and its corners stay 12 px. |
| `tile-slide-measured.png` | The same slides where the tile is measured instead of anchored (forced with `data-sel-measure`; the path WKWebView before Safari 26 and older WebKitGTK take): the same widths and progress in both engines. |
| `press-120ms.mp4` | Button (primary, default), Chip, IconButton and a labs Tile pressed and released, real time then 1/4 speed, 60 fps: scale .96 (.98 for the tile) over 120 ms. |
| `appearance-dark.png`, `appearance-light.png` | Settings › Appearance before and after the Motion row (lab story v7/settings, state appearance; dark is the catalog preset, light is bone). |

Rebuild: build the kit (`npx vite build -c vite.kit.config.ts --outDir <kit>` in apps/desktop/ui), then from `src/`: `node slide.mjs <kit> [?measure=1]` (Chromium; the page posts its numbers to WebKitGTK too, under `xvfb-run` with `wkshot.py`), `node press.mjs <kit> <out.mp4>` (needs ffmpeg), and `node stills.mjs <ui dir> <prefix>` after `pnpm lab:check` has built `dist-e2e`.
