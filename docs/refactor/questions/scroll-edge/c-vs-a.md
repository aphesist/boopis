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

Chromium 158 headless (SwiftShader), the e2e build on the mock provider, 1800x1125 at 2x under Xvfb, `--passes timing`; three
rounds with the order of the two variants rotated; each cell is the median of the three (`V=edge-blur,edge-c src/table.mjs runs-c`;
the run JSONs are in `runs-c/`). Run 4 Dec, 11:15-11:49 UTC, with no other perf suite running, but the box was busy (load average
6-8.5): A's own numbers are noisier than in L-scroll-7's table (J4 max 66.7 ms here against 33.3 then), so read C against A in the
same rounds, not against that table.

| Journey | Construction | runs | p95 ms | max ms | % over budget | >20 ms | G3 % frames moved | G3 max/median step |
|---|---|---|---|---|---|---|---|---|
| J4 | A (`edge-blur`) | 3 | 16.8 | 66.7 | 1.2 | 3 | 100 | 3.83 (161/42 px) |
| J4 | C (`edge-c`) | 3 | 33.3 | 83.4 | 5.4 | 13 | 100 | 5.23 (222/42 px) |
| J8 | A | 3 | 16.7 | 50 | 0.7 | 5 | 100 | 2.05 (86/42 px) |
| J8 | C | 3 | 16.8 | 50.1 | 0.7 | 5 | 100 | 2.48 (104/42 px) |
| J13 | A | 3 | 16.8 | 116.7 | 1 | 4 | 100 | 1.82 (60/39 px) |
| J13 | C | 3 | 16.8 | 116.6 | 1.7 | 7 | 100 | 1.98 (81/41 px) |

J4 round by round (A, then C): p95 16.7, 16.8, 16.8 against 33.3, 33.4, 16.8 ms; frames over 20 ms 2, 3, 5 against 13, 25, 6;
% over budget 0.8, 1.2, 2.0 against 5.4, 11.1, 2.4.

What the numbers say:
- **J4, the chat (the widest edges): C costs clearly more.** In every round C had more slow frames than A, and in two of three its
  p95 doubled to 33 ms and it went over G1's 5% budget. Its step ratio is worse too (5.23x against 3.83x; both over G3's 2x on this
  busy box). C blurs up to 8 px over the full width; A at most 3 px, over narrowing bands.
- **J8 and J13 (Settings, the Store):** the same within noise: equal p95 and max, C with a few more frames over 20 ms on J13 (7
  against 4) and a slightly larger step ratio.
- Per L-scroll-10, these go to the lead before C ships as the blur: C is the owner's pick and looks right (`look-gl-c.png`), and on
  the chat it costs about twice A's slow frames in Chromium. WebKitGTK GL is not priced here (llvmpipe), and webkit-cpu draws the
  strip, so neither construction costs anything on the owner's current path.
