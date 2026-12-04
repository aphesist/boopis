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

Tried and dropped: reading a probe back through an SVG `foreignObject` drawn to a canvas. No engine draws backdrop-filter into an
image (WebKit GL and Chromium left the stripes sharp there too), so it would say "strip" everywhere.

Unit test: `scroll-frame.test.ts` ("scene: the edge look check"), with the engine described by what the check reads.
