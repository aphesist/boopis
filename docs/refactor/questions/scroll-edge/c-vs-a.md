# Blur construction C against A (L-scroll-10)

C is the owner's pick (4 Dec): four full-height bands of 1, 2, 4 and 8 px blur, each feathered by a mask on the band (`src/probe.html`,
`scroll-frame.css`). A is the nested bands measured for L-scroll-7 (`edge-blur`). Both are harness variants with the same overlay,
tint, 28 px edges and flag code (`tests/perf/edge-variants.mjs`: `edge-c`, `edge-blur`), so the two differ only in the construction.

Where it can be priced: **Chromium only.** WebKitGTK's GL path runs on llvmpipe under Xvfb here (software GL, 10 to 20 fps), which
would price software GL, not the blur; webkit-cpu draws no backdrop-filter at all, so C and A both cost nothing there and the frame
gives it the strip. WebKitGTK GL needs a machine with a GPU (`--display real`).

## Commands (from `apps/desktop/ui`, never beside another perf run)

```sh
D=../../../docs/refactor/questions/scroll-edge/runs-c
node tests/perf/run.mjs --scenarios j4,j8,j13 --engines chromium --passes timing --variants edge-blur,edge-c --out $D/r0-chromium.json
node tests/perf/run.mjs --scenarios j4,j8,j13 --engines chromium --passes timing --variants edge-c,edge-blur --out $D/r1-chromium.json
node tests/perf/run.mjs --scenarios j4,j8,j13 --engines chromium --passes timing --variants edge-blur,edge-c --out $D/r2-chromium.json
V=edge-blur,edge-c node ../../../docs/refactor/questions/scroll-edge/src/table.mjs $D
```

## Numbers

Not run yet: another worker's Chromium journey suites ran back to back on this machine from 10:20 to past 11:18 UTC on
4 Dec, and two perf suites must never run at once. Run the commands above when the machine is free.
