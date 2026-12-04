# Q-10: how a selected item is marked

Renders of today's v7 kit beside each option, for the owner. Nothing in the app changed. Stills are 2x (the methods still 3x, the WebKitGTK one 2x), dark and light in each; clips are 60 fps, and the `-slow` ones are one move at 1/8 speed, every frame real. Each picture is labelled in the picture. The inventory of today's selected states is `inventory.md`.

Rebuild: `src/build-kit.sh <dir>` builds the real kit to a folder outside the repo, then `KIT_DIR=<dir> TMP_DIR=<scratch> node src/render.mjs` (stills and clips; needs `ffmpeg` and Python with Pillow) and `KIT_DIR=<dir> TMP_DIR=<scratch> node src/perf.mjs` (WebKitGTK timings) and `node src/webkit-still.mjs` (the WebKitGTK still), both needing `xvfb-run`, ImageMagick's `import` and the system's `python3.12` with WebKit2 4.1. The page `src/q10.html` draws the kit's own Swatches, Avatar faces, Card and Segmented from the kit's CSS; the options are overrides in `src/options.css`, one class per column. The shape grid is drawn as the New bot popup draws it today (`look-picker.ts`, `bots.css:66-71`): still orbs at 28 px in even rows, not the bot miniatures the feature track is making.

## The options

| | What changes | Exact values |
|---|---|---|
| **D** (first, the owner's reference) | A neutral ring, not the accent, around the selected item's own contour, with a gap. The item itself does not change. A colour swatch gets the same ring and gap as a circle. | Ring colour: the surface under the picker moved 12% in OKLCH lightness toward the ink, `oklch(from var(--sel-ground) calc(l + var(--sel-step)) c h)`, with `--sel-ground: var(--bg-3)` and `--sel-step: .12` (dark) or `-.12` (light). On the popup's `--bg-3` that is `#3d3d3d` on `#1f1f1f` (L 23.9 to 35.9) in dark and `#d7d7d7` on `#ffffff` in light. On the reference's `#2b2b2b` the same rule gives `#4a4a4a` (the reference measured about `#494949`, L 28.9 to 40.5). Ring width `--sel-w: 1.5px`, gap `--sel-gap: 2px`. Shapes: an SVG filter on the face. The silhouette (the face's alpha cut at half) is dilated by 2 px and by 3.5 px, each dilation a Gaussian blur of `stdDeviation` D / 2.15 (0.930 and 1.628) cut low (`feFuncA linear`, slope 40, intercept -0.124), which gives an even offset on any shape; the band between the two is flooded with the ring colour, the gap with the ground, and the face is drawn on top. Swatches: `box-shadow: 0 0 0 2px var(--sel-ground), 0 0 0 3.5px var(--sel-ring)`. Segmented: the ring inside the pill, `inset 0 0 0 1.5px` (a 2 px track has no room for a gap outside). |
| **today** | The kit as is. | Swatches: `box-shadow: 0 0 0 2px var(--focus)` (`swatches.css:9`), `#8b8dff` dark, `#4546c8` light. Segmented: `--seg-on` (a grey pill in dark, a raised white pill in light), no ring. |
| **A** | A neutral tile behind the selected item, no ring. | `--q10-tile: var(--current)`, the ink at 8% (`#f5f5f514` dark, `#1c1c1c14` light): flattened, `#303030` on `#1f1f1f` and `#ededed` on white. 5 px out from the 28 px item (a 38 px tile), corner `var(--r-tile)` 12 px. Segmented: the pill is `--current` in both themes. |
| **B** | The selected item scales up, nothing else. | `--q10-scale: 1.1` (28 px to 30.8 px; the face scales, the hit area does not). Segmented: no fill, the chosen word scales 1.1 and keeps today's colour change. |
| **C** | A and B together. | as A and B; the tile does not scale. |

Keyboard focus is the kit's own in every column: a 2 px `--focus` outline, 2 px out (inside the pill on a Segmented). Each still shows a focused item that is not selected and one that is. One change in D: on a swatch the focus outline sits past the ring, `outline-offset: calc(var(--sel-gap) + var(--sel-w) + var(--focus-off))` = 5.5 px, so the two never touch.

## Stills

| File | What it shows |
|---|---|
| `q10-shapes.png` (181 KB) | The popup's shape grid (15 shapes, Soft selected) and the focus strip, D, today, A, B, C, dark over light. |
| `q10-swatches.png` (89 KB) | The popup's colour swatches (12, Mint selected), same layout. |
| `q10-segmented.png` (148 KB) | Settings › Appearance, the Interface size row (Larger selected), same layout. |
| `q10-d-methods.png` (207 KB, 3x) | D drawn three ways on all 15 shapes, dark and light: a chain of 16 hard drop-shadows (CSS), an SVG `feMorphology` filter, and the SVG blur-and-cut filter the other renders use. |
| `q10-d-webkit.png` (89 KB) | The same three in WebKitGTK 2.52.6 on the owner's path (CPU painting), so the engine the app ships in is seen too. |

## Clips

The selection moves four times: shapes 1, 2, 3, then down a row, then back up; the Segmented Default, Larger, Largest, Larger, Default. The colour of a Segmented word keeps the kit's own 100 ms fade. Moves start at 0.3, 1.3, 2.3 and 3.3 s.

| File | What it shows |
|---|---|
| `q10-d-today.mp4`, `q10-d-spring-A.mp4`, `-B`, `-C`, `-D` (each with `-slow`) | D, dark and light. A ring cannot travel between two different silhouettes, so it fades out on the old item and in on the new one, on the spring's curve (an overshoot is clipped at full). The Segmented's ring fades the same way. |
| `q10-c-today.mp4`, `q10-c-spring-A.mp4`, `-B`, `-C`, `-D` (each with `-slow`) | C, dark and light. The tile slides from item to item (as the Q-3 thumb does) and the faces scale on the same spring; the Segmented's pill slides too. |
| `q10-options.mp4` | D, today, A, B and C side by side, dark, all on today's `--spring`. |

Springs, from `../q3-springs.json`: today `cubic-bezier(.22, 1, .36, 1)` 300 ms; spring A Apple .smooth 592 ms; B .snappy 539 ms (0.6% over); C .bouncy 557 ms (4.6% over); D the MOTION-SPEC 2.1 panel fit 320 ms. Each is the `linear()` curve in that file.

Sizes: full clips 4.2 s, D 64 to 74 KB, C 80 to 95 KB, `q10-options.mp4` 152 KB; slow clips (one move, 3.2 to 5.6 s) D 44 to 84 KB, C 49 to 93 KB.

## D in WebKitGTK: SVG filter or drop-shadows

Measured in WebKitGTK 2.52.6 on the owner's path (`WEBKIT_DISABLE_DMABUF_RENDERER=1`, CPU painting), 2x, under Xvfb, orbs in their worker, by `src/perf.mjs` with `src/perf-webkit.py` (the repo's `tests/perf/webkit-runner.py` waits for the app's own boot, so it cannot load a bare page; this runner is a cut-down copy of it). The page shows six popup shape grids (90 still faces). Median of 3 runs of 300 frames each; frame intervals in ms (Xvfb runs at 60 Hz, so 16 to 17 is a full-rate frame).

| Load | No mark | Today's ring | D, SVG blur and cut | D, SVG feMorphology | D, 16 drop-shadows (1 px) |
|---|---|---|---|---|---|
| The selection moves in every grid each frame (6 faces change per frame) | 62 fps, p50 16, p95 17 | 62, 16, 17 | 62, 16, 17 | 61.1, 16, 18 | 62, 16, 17 |
| Half of the 90 faces take the mark anew each frame (45 per frame) | 61.9, 16, 17 | 62, 16, 17 | **17.2 fps, p50 58, p95 66** | **9.4, 106, 118** | **26.9, 37, 42** |

Per face newly marked, from the second load ((p50 - 16.7) / 45): drop-shadows about 0.45 ms, SVG blur and cut about 0.9 ms, SVG feMorphology about 2.0 ms. Today's box-shadow ring costs nothing measurable. So the drop-shadow chain is about twice as cheap as the SVG filter that draws D correctly, but it cannot draw D's values (see below); at one or two faces changing per selection both stay inside a frame. A static mark costs nothing once drawn. The D fade in the clips repaints two faces per frame for the length of the spring (about 2 ms a frame here with the SVG filter).

## What did not read

- **B on the colour swatches.** 28 to 30.8 px is hard to see among twelve circles of different colours; in the focus strip it reads only beside a neighbour. B reads better on the shapes, where the outline changes size.
- **A on the colour swatches reads**, in both themes: the grey tile shows as a 5 px margin round the dot. It is weakest round Pewter and Ink in dark (grey on grey).
- **A on the Segmented** changes nothing in dark (the kit's pill is already `--current`) and swaps the raised white pill for a grey one in light.
- **D on the Segmented** has no gap: the track's 2 px padding leaves no room, so the ring sits inside the pill.
- **D drawn with drop-shadows does not hold its values.** A contour from shadows needs offsets under 1 px (eight shadows at 0.41 r and 0.29 r make an octagon of radius r). Chromium snaps them to whole CSS pixels, so the ring sits up and to the left (`q10-d-methods.png`, left column); WebKitGTK draws them as 0, so no ring at all. With whole-pixel offsets (what `q10-d-webkit.png` and the timings use) the ring is about 2 px wide and 2 px out, not 1.5 and 2. WebKitGTK also computes `calc()` offsets inside `drop-shadow()` as 0.
- **D drawn with `feMorphology` is not an even offset**: it dilates by a square, so round shapes get flat sides (a circle's ring is a rounded square; middle column). The blur-and-cut filter does not have that problem.
- **WebKitGTK clips a filter's result at the filtered element's box**, whatever the filter region says, so the ring is cut on the right and bottom. Padding the face by the ring's reach and giving it back as negative margin fixes it there (`perf.html`); `q10.html` (Chromium) does not need it.
- **Today's swatch ring and its focus ring are the same look**: focused and selected merge into one 4 px band, and focused-but-not-selected differs only by a 2 px gap.

## Approximations

- The SVG filter's colours are read from the tokens once per theme and written into the filter (an SVG filter cannot read a `var()` of the element it filters), so the renders carry one filter per theme. A shipped primitive would rebuild it when the theme changes.
- The blur-and-cut offset rounds convex corners (as any true offset does) and fills very narrow notches a little (the star's inner corners).
- D's fade in the clips: a filter cannot be interpolated, so the old and new faces take an "out" and an "in" copy of the filter whose ring opacity is set each frame from the spring's curve.
- Focus is forced with the browser's pseudo-state tool, so the stills are repeatable; no real keyboard.
- Clips step every animation by hand (paused, then seeked), so timing is exact, not measured from a live frame rate. Today's Segmented fill change (a 100 ms fade in the kit) is drawn as instant in the clips.

## What it takes

Whichever option is chosen becomes one kit part, a selected mark the way `--focus-w`/`--focus-off` already are for focus: tokens for its colour (derived from the surface token it sits on, so light follows from dark), width, gap or tile size and scale, and one attribute or class that Swatches, Tiles, Segmented, the dock and any later picker put on the chosen item instead of their own rule; its motion is the Q-3 spring. A guard test in `apps/desktop/ui/src/guards/` (beside `motion.guard.test.ts` and `mask.guard.test.ts`, with its own red list, run by `pnpm test`) would then fail on any `box-shadow`, `outline` or `border` in an accent or focus colour under an `aria-checked`, `aria-selected`, `aria-pressed`, `aria-current`, `aria-expanded` or `data-chosen` selector outside that part, and on any `:focus-visible` rule that takes the selected mark's look, so focus and selection cannot drift back together.
