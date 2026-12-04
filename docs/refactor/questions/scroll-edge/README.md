# Scroll edges: strip, mask, blur (L-scroll-7, owner Q-1)

A measurement for the owner. No choice is made here, and app source is unchanged. The three treatments are harness variants
(`apps/desktop/ui/tests/perf/edge-variants.mjs`, registered in `variants.mjs` as `edge-strip`, `edge-mask`, `edge-blur`),
injected after boot like every other variant.

## The one configuration

The same code and the same values in all three scrollers:

| Scroller | Element | Ground under the edge | Bottom edge sits at |
|---|---|---|---|
| Session chat (J4) | `#hx-view-session .ss-scroll` | `--bg-2` | the composer's top (the zone under it stays solid ground, as today) |
| Settings (J8) | `#hx-settings-page` | the dialog's `--sq-bg` (`--bg-pane`) | the page's foot |
| Store (J13) | `#hx-store .k7-dialog__body` | the dialog's `--sq-bg` (`--bg-pane`) | the body's foot |

- Edge height: **28 px** top and bottom. That is the Settings bottom fade today (`dialog.css`: `calc(100% - var(--sp-6) + var(--sp-1))`,
  board 14's `.setbody`), mirrored at the top as the owner asked. Strip and mask use the same 28 px, so the three differ only in
  what the edge does. (Today's chat strip is 16 px, `--scroll-fade`; the "today" rows below are the app as it ships.)
- An edge shows only while more content lies beyond it (scrolled away from the start or the end), as today.
- One overlay box (`.pe-edges`) is laid over each scroller (a sibling, positioned from the scroller's offset box by one
  ResizeObserver), holding a top band and a bottom band. The bands leave the scrollbar's column clear. One passive capture
  scroll listener reads `scrollTop` and writes the band flags in the next frame (reads first, then writes), the same model as
  `components/scroll-edges.ts`.
- Each variant hides today's edges (the chat's `.ss-view::before/::after` strips and the Settings page's bottom mask).

### strip
A band of the ground fading to transparent toward the content: `linear-gradient(ground, transparent)` at the top,
`linear-gradient(transparent, ground)` at the bottom. Text under it dims; it is not blurred.

### mask (reference only; PLAN R5 forbids a mask on a scroller)
`mask-image` on the scroller itself: `linear-gradient(transparent, #000 28px, #000 calc(100% - foot - 28px), transparent calc(100% - foot))`,
where `foot` is the composer zone on the chat and 0 elsewhere, and each 28 px stop drops to 0 while that edge has nothing beyond.

### blur (progressive)
Four nested bands, each its own `backdrop-filter: blur()`, all anchored at the edge, so the blurs compound toward it, plus a light
tint of the ground drawn over them:

| Layer (from the edge) | Height | `backdrop-filter` | Blur where it alone covers (compounded) |
|---|---|---|---|
| 1 | 28 px | `blur(1px)` | 21-28 px from the edge: 1 px |
| 2 | 21 px | `blur(1.5px)` | 14-21 px: about 1.8 px |
| 3 | 14 px | `blur(2px)` | 7-14 px: about 2.7 px |
| 4 | 7 px | `blur(3px)` | 0-7 px: about 4 px |
| tint | 28 px | none; `linear-gradient(color-mix(in srgb, ground 50%, transparent), transparent)` | |

Five plain elements per edge, no mask, no clip-path, nothing on the scroller. The values are `EDGE` in `edge-variants.mjs`.

Constructions tried (`src/probe.html`, `probe-engines.jpg`):
- **A, nested bands** (above): kept. Smooth to the eye at 2x, the cheapest that looks progressive.
- **B, adjacent 7 px tiles** of 4, 3, 2, 1 px: each tile blurs only its own box, so a seam shows at every tile boundary.
- **C, four full-height bands of 1, 2, 4, 8 px, each feathered by a `mask-image` on the band** (the usual web "progressive blur"):
  looks about the same as A at 28 px, but needs four masks and blurs twice as wide; its cost was not measured.

## What does not render: `backdrop-filter` in webkit-cpu

**WebKitGTK 2.52 with `WEBKIT_DISABLE_DMABUF_RENDERER=1` (the owner's path, no GL, acceleration policy `never`) draws nothing for
`backdrop-filter`.** In the stills marked `webkit-cpu` the content under the blur edge is sharp; only the tint shows, so there the
"blur" treatment is a 50% ground tint (a weaker strip). `probe-engines.jpg` shows the same page in the three engines: WebKitGTK's
default GL path and Chromium draw the blur; webkit-cpu does not. Plain `filter: blur()` does draw in webkit-cpu (checked), but it
blurs an element's own content, not what is behind it; a blur there would need a filtered copy of the scrolling content kept in
step with every scroll, which is not cheap and was not built.

So on the owner's current path the blur edge cannot be seen. It is seen with GL compositing (WebKitGTK's default path, when
the dmabuf renderer is not turned off) and in Chromium.

## Numbers

"today" is the app as it ships: the chat's 16 px strips, the Settings page's bottom-only mask, no edge on the Store.

| Journey | Engine | Treatment | runs | p95 ms | max ms | % over budget | >20 ms | G3 % frames moved | G3 max/median step | idle CPU % |
|---|---|---|---|---|---|---|---|---|---|---|
| J4 | chromium | today | 3 | 16.7 | 33.3 | 0.4 | 1 | 100 | 1.88 (79/42 px) | 2.2 |
| J4 | chromium | strip | 3 | 16.7 | 33.3 | 0.4 | 1 | 100 | 1.93 (81/42 px) | 2.4 |
| J4 | chromium | mask | 3 | 16.8 | 50 | 0.8 | 2 | 100 | 2.86 (120/42 px) | 2.99 |
| J4 | chromium | blur | 3 | 16.8 | 33.4 | 0.4 | 1 | 100 | 1.93 (81/42 px) | 2.3 |
| J4 | webkit-cpu | today | 3 | 61 | 109 | 35.9 | 67 | 100 | 9.66 (708/73 px) | 1.2 |
| J4 | webkit-cpu | strip | 3 | 57 | 96 | 33.8 | 69 | 100 | 8.86 (623/71 px) | 1.2 |
| J4 | webkit-cpu | mask | 3 | 222 | 297 | 22.7 | 21 | 100 | 20.37 (2505/123 px) | 1.2 |
| J4 | webkit-cpu | blur | 3 | 63 | 104 | 34.5 | 67 | 100 | 8.03 (562/75 px) | 1.2 |
| J8 | chromium | today | 3 | 16.8 | 50.1 | 0.3 | 2 | 100 | 1.55 (65/42 px) | 1.9 |
| J8 | chromium | strip | 3 | 16.7 | 16.8 | 0 | 0 | 100 | 1.5 (63/42 px) | 1.8 |
| J8 | chromium | mask | 3 | 16.8 | 33.4 | 0.8 | 6 | 100 | 1.57 (66/42 px) | 1.8 |
| J8 | chromium | blur | 3 | 16.8 | 33.3 | 0.1 | 1 | 100 | 1.52 (64/42 px) | 1.9 |
| J8 | webkit-cpu | today | 3 | 57 | 164 | 10.6 | 103 | 100 | 14.56 (829/59 px) | 0.8 |
| J8 | webkit-cpu | strip | 3 | 43 | 83 | 13.5 | 136 | 100 | 12.73 (649/51 px) | 0.8 |
| J8 | webkit-cpu | mask | 3 | 77 | 155 | 9.1 | 79 | 100 | 20.7 (1509/64 px) | 0.7 |
| J8 | webkit-cpu | blur | 3 | 41 | 90 | 12.5 | 131 | 100 | 9.91 (510/53 px) | 0.8 |
| J13 | chromium | today | 3 | 16.7 | 33.4 | 0.2 | 1 | 100 | 1.05 (43/41 px) | 2.5 |
| J13 | chromium | strip | 3 | 16.8 | 33.3 | 0.2 | 1 | 100 | 1.05 (43/41 px) | 2.3 |
| J13 | chromium | mask | 3 | 16.8 | 50.1 | 1.4 | 6 | 100 | 1.46 (60/41 px) | 2.2 |
| J13 | chromium | blur | 3 | 16.7 | 16.8 | 0 | 0 | 100 | 1.15 (46/41 px) | 2.2 |
| J13 | webkit-cpu | today | 3 | 29 | 114 | 6.3 | 41 | 100 | 7.22 (65/9 px) | 1 |
| J13 | webkit-cpu | strip | 3 | 21 | 155 | 5.3 | 37 | 100 | 6.22 (57/9 px) | 1 |
| J13 | webkit-cpu | mask | 3 | 19 | 210 | 5.7 | 28 | 100 | 11.89 (107/9 px) | 1.1 |
| J13 | webkit-cpu | blur | 3 | 29 | 146 | 5.8 | 39 | 100 | 7.44 (67/9 px) | 1.2 |

Method: `run.mjs --scenarios j4,j8,j13 --passes timing`, the e2e build on the mock provider, 1800x1125 at 2x under Xvfb; three rounds,
each engine running all four variants once per round in a rotated order (so load from other work on the box spreads over the
variants); each cell is the median of the three. Chromium 158 headless (SwiftShader); WebKitGTK 2.52.6 `webkit-cpu`.
- G1: p95 and max of the rAF frame interval, and % of frames over 16.7 ms + 1 ms. Budget: no frame over 20 ms, at most 5% over.
- G3: % of frames on which the scroll position moved while scrolling, and the largest step over the median step. Budget: at least
  90%, at most 2x.
- Idle CPU: CPU of the engine's processes (WebKitGTK: the web process and its helpers, not the GTK UI process; Chromium: browser,
  renderer and GPU processes) over 10 s, with the scroller still in the middle of its content, both edges showing, the orbs held static so only
  the page is measured; median of 3 fresh pages (`src/stills.mjs idle`, `idle.json`). A still page should repaint nothing, so
  any number above the noise is the edge costing something at rest.
- Xvfb has no GPU and its webkit-cpu rAF is not tied to a display: numbers compare treatments with each other, not machines.

What the numbers say (no choice made):
- **Chromium, where all three draw:** strip and blur are the same as today within noise on all three journeys (p95 16.7-16.8 ms,
  0-0.4% over budget, G3 100% of frames and 1.05-1.93x). The mask raises the max frame to 50 ms on every journey and the J4 step
  ratio to 2.86x (over G3's 2x).
- **webkit-cpu:** today already fails G1 and G3 on all three journeys, and so do all three treatments. Blur and strip are the
  same within noise, as expected: the blur's backdrop layers draw nothing there, so what it costs is four empty layers and a tint.
  The mask is the outlier: J4 p95 222 ms against 57-63 ms for the others, G3 steps of 20x. (Its "% over budget" is lower only
  because it drew far fewer frames, each one slow.)
- Taking away today's Settings bottom mask (today vs strip or blur on J8, webkit-cpu): p95 57 to 41-43 ms, max 164 to 83-90 ms.
- **Idle:** a still scroller with both edges up costs the same with every treatment, within run-to-run noise (webkit-cpu 0.7-1.2%,
  Chromium 1.8-3.0%, the same floor as today). The one reading above the others is the mask on the chat in Chromium (3.0 vs 2.2-2.4).
- Not measured: the blur's cost where WebKitGTK does draw it (its GL path). Under Xvfb that path runs on llvmpipe at 10-20 fps
  (perf README), which would price software GL, not the blur.

## C against A (L-scroll-10, 4 Dec)

The owner's construction C (masked bands) against A, Chromium only; the method and the reading are in `c-vs-a.md`.

| Journey | Construction | runs | p95 ms | max ms | % over budget | >20 ms | G3 % frames moved | G3 max/median step |
|---|---|---|---|---|---|---|---|---|
| J4 | A (`edge-blur`) | 3 | 16.8 | 66.7 | 1.2 | 3 | 100 | 3.83 (161/42 px) |
| J4 | C (`edge-c`) | 3 | 33.3 | 83.4 | 5.4 | 13 | 100 | 5.23 (222/42 px) |
| J8 | A | 3 | 16.7 | 50 | 0.7 | 5 | 100 | 2.05 (86/42 px) |
| J8 | C | 3 | 16.8 | 50.1 | 0.7 | 5 | 100 | 2.48 (104/42 px) |
| J13 | A | 3 | 16.8 | 116.7 | 1 | 4 | 100 | 1.82 (60/39 px) |
| J13 | C | 3 | 16.8 | 116.6 | 1.7 | 7 | 100 | 1.98 (81/41 px) |

C costs clearly more on the chat (J4): p95 33.3 against 16.8 ms, 5.4% over budget against 1.2%. On Settings and the Store the
two are the same within noise.

### Lighter C, and C again on a quiet box

Lighter C (three masked bands, 1, 2 and 4 px) against A, quiet box:

| Journey | Construction | runs | p95 ms | max ms | % over budget | >20 ms | G3 % frames moved | G3 max/median step |
|---|---|---|---|---|---|---|---|---|
| J4 | A (`edge-blur`) | 3 | 16.8 | 33.4 | 0.8 | 2 | 100 | 1.95 (82/42 px) |
| J4 | lighter C (`edge-c-lite`) | 3 | 16.8 | 33.4 | 0.8 | 2 | 100 | 1.98 (83/42 px) |
| J8 | A | 3 | 16.7 | 33.3 | 0.3 | 2 | 100 | 1.95 (80/42 px) |
| J8 | lighter C | 3 | 16.7 | 33.4 | 0.4 | 3 | 100 | 1.57 (66/42 px) |
| J13 | A | 3 | 16.8 | 33.3 | 0.2 | 1 | 100 | 1.07 (43/40 px) |
| J13 | lighter C | 3 | 16.8 | 16.8 | 0 | 0 | 100 | 1.05 (43/41 px) |

Full C against A again on the same quiet box: the same within noise on J4, J8 and J13 (J4 p95 16.8 both, 0.8% over budget both).
The kit draws A until the owner answers; details in `c-vs-a.md`.

## Files

| File | What |
|---|---|
| `chat-strip.png`, `chat-mask.png`, `chat-blur.png` | the chat's top edge (upper crop) and bottom edge at the composer (lower crop), dark, Chromium, 2x |
| `chat-blur-light.png` | the same, blur, light theme |
| `settings-*.png`, `store-*.png` | the same for Settings (Keyboard page) and the Store |
| `*-blur-webkit-cpu.png` | the blur treatment as webkit-cpu draws it (tint only) |
| `probe-engines.jpg` | constructions A, B, C and a strip in webkit-cpu, WebKitGTK GL and Chromium |
| `chat-blur-vs-strip.mp4` | the chat scrolled 700 px down and back, blur left, strip right, 60 fps, Chromium |
| `idle.json` | the idle CPU readings, every run |
| `runs/r<round>-<engine>.json` | the perf harness output of each round (`src/table.mjs runs` rebuilds the table) |
| `src/stage.js` | puts a scroller mid-content with a line of text across each edge |
| `src/stills.mjs` | stills, clip and idle CPU (`node ../../../docs/refactor/questions/scroll-edge/src/stills.mjs stills\|clip\|idle` from `apps/desktop/ui`) |
| `src/wkshot.py`, `src/shot.py`, `src/compose.py` | WebKitGTK screen grabs and CPU sampling; the labelled crops |
| `src/probe.html` | the construction probe |
| `src/table.mjs` | the table above from the run JSONs |
| `audit.md` | L-scroll-11: every scroller today, its edges, what is wrong |
| `look-check.md`, `src/look-check.html`, `src/look-check.py`, `look-gl-c.png` | L-scroll-9: the blur-or-strip check, measured in every engine |
| `*-before.png`, `*-after.png`, `chat-after-start.png`, `chat-after-end.png`, `*-bar.png`, `src/frame-shots.mjs`, `src/bars.py` | L-scroll-11: today, then the kit's ScrollFrame (variant `edge-frame`), webkit-cpu, 2x |
| `c-vs-a.md`, `runs-c/`, `runs-clite/`, `runs-c-quiet/`, `chat-c-lite-a.png`, `src/c-lite-still.mjs`, `src/side.py` | L-scroll-10: C, lighter C (`edge-c-lite`) and A (`edge-blur`), the run JSONs and the still |

The stills are screenshots of the real e2e build with the variant injected. The clip's frames come from a fixed clock: `scrollTop`
is set once per 1/60 s along a cosine ease and each frame is screenshotted, so it shows the look while moving, not the frame rate.
