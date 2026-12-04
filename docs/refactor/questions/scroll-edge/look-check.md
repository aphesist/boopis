# The edge look check (L-scroll-9)

The scroll frame shows the blur only where the engine really draws `backdrop-filter`, and the strip elsewhere
(`components/v7/scroll-frame/look.ts`). The check is `CSS.supports('backdrop-filter')` and `matchMedia('(-webkit-transform-3d)')`:
WebKit draws backdrop-filter only on composited layers, and reports `(-webkit-transform-3d)` false exactly when it cannot composite.
It runs once per session (the compositing mode is fixed before the page exists) and is said on the root as `data-edge-look`.
It never reads the user agent.

## Measured, 4 Dec, under Xvfb

`src/look-check.html` puts 2 px black and white stripes under a 4 px backdrop blur and runs the same expression; `src/look-check.py`
reads the drawn pixels from the X screen. Drawn, the stripes turn grey; not drawn, they stay black and white.

| Engine | `CSS.supports` | `(-webkit-transform-3d)` | Check says | Engine drew | Lab story `kit/scroll-frame` "auto" |
|---|---|---|---|---|---|
| WebKitGTK 2.52.6, `WEBKIT_DISABLE_DMABUF_RENDERER=1` (webkit-cpu, the owner's path) | yes | no | strip | nothing | strip |
| WebKitGTK 2.52.6, default (GL) | yes | yes | blur | blur | blur |
| WebKitGTK 2.52.6, `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1` | yes | yes | blur | blur | blur |
| WebKitGTK 2.52.6, `WEBKIT_DISABLE_COMPOSITING_MODE=1` | yes | no | strip | nothing | strip |
| Chromium 158 headless (SwiftShader) | yes | yes | blur | blur | blur |

How the rows were read: the WebKitGTK rows by `src/look-check.py` (the X screen under Xvfb, once per renderer switch). The Chromium
row by Playwright's Chromium 158 headless (SwiftShader) on the same page: `lookCheck()` evaluated in the page, then a screenshot of
the stripes read with PIL; the 32 px across them spanned 124 to 127 (grey: drawn), where an undrawn blur spans 0 to 255. The same
"more than 128 apart means nothing drew" rule as the WebKitGTK script. The lab column is `data-edge-look` read from the story's page.

## The masks on the bands are honoured (C, not a flat blur)

`look-gl-c.png`: the story's blur frame (`kit/scroll-frame`, "typical") in WebKitGTK 2.52.6's default GL renderer, 2x, grabbed
from the X screen (`wklab`-style grab, as `src/wkshot.py`), beside the same frame with the band masks switched off. Mean horizontal
contrast of the text per 2 px row, top edge, from the edge inward (0 to 28 px):

| | 0-10 px | 12-14 px | 16-20 px |
|---|---|---|---|
| C as drawn (masks on) | 0.04-0.55 | 1.4-5.4 | 10.4-14.2 |
| masks off (all four bands over the whole 28 px) | 0.14-0.46 | 0.28-0.41 | 0.49-0.54 |

With the masks the text sharpens toward the inner side of the edge as C's feathers say; without them it stays fully blurred across
the band. The bottom edge reads the same way (2.2-3.2 against 0.31-0.35 at 9-11 px from the edge).

Tried and dropped: reading a probe back through an SVG `foreignObject` drawn to a canvas. No engine draws backdrop-filter into an
image (WebKit GL and Chromium left the stripes sharp there too), so it would say "strip" everywhere.

Unit test: `scroll-frame.test.ts` ("scene: the edge look check"), with the engine described by what the check reads.
