# P3 scroll: journeys J4, J8, J13

`run.mjs` (journeys, timing, median of 3), 1800x1125 at 2x, Xvfb. Before: a dist-e2e of 2cfe1a3a (`--dist`), run in the same hour as
after. webkit-cpu runs add the busy probe, so its long tasks are unknown. Absolute numbers are for comparing builds (README).
The stored baseline is `docs/refactor/baseline/journeys.md` (4 Dec, an earlier session).

## G1 frames (p95 ms / frames over 20 ms / % over budget)

| Journey | Engine | baseline.md | before | after |
|---|---|---|---|---|
| J4 | chromium | 16.8 / 0 / 0% | 16.8 / 1 / 0.4% | 16.8 / 1 / 0.4% |
| J8 | chromium | 16.8 / 0 / 0% | 16.7 / 1 / 0.1% | 16.8 / 1 / 0.1% |
| J13 | chromium | 16.7 / 0 / 0% | 16.8 / 1 / 0.2% | 16.8 / 2 / 0.5% |
| J4 | webkit-cpu | 47 / 70 / 33.6% | 64 / 67 / 34.3% | 53 / 70 / 31.8% |
| J8 | webkit-cpu | 47 / 118 / 10.9% | 58 / 109 / 10.3% | 40 / 143 / 12.0% |
| J13 | webkit-cpu | 26 / 38 / 5.5% | 25 / 39 / 5.7% | 23 / 37 / 5.6% |

J8 webkit-cpu, three runs of three each (before = a build of 2cfe1a3a, same hour): over budget before 10.1, 10.7, 10.2%, after 12.6, 12.1, 12.1%;
frames over 20 ms 110, 111, 106 against 141, 138, 133; p95 58, 58, 60 against 43, 43, 46 ms; p99 71 against 52; max 135-161 against 86-114;
fps 79.7 against 83.4; wall time the same (14.3 s). By Q4's rule (worse by 10% and by more than its 1 point floor) the share over budget
is a real regression. Every other measure improved, and the share follows the number of frames, not their cost: with the sidebar frames
hidden (p95 27 ms) it is 13.2%, with the chat frame hidden 13.0%, and the edges, `.ui-scroll`, `--sb-a`, the squircle re-snap, the grid
item, the frame's radius and the sidebar frames are each not the cause (variants no-edges, page-plain, no-sb-alpha, no-resnap, page-abs,
no-frame-radius, no-side-frames, no-chat-frame). It arrives with 5fd9dfa0 (12.3-12.6%); the kit commit before it is not measured apart.
A frame at 18 ms counts as over, as a frame at 70 ms does, so a journey that trades long frames for more short ones reads worse.
I suggest Q4 judges a scroll journey by p95, p99 and the time over budget. J4 in webkit-cpu, three runs of three each: over budget before 34.3, 35.0, 33.7%; with the thread as a grid item of its frame
41.8 to 47.3%; by position (59fd760d) 31.8, 31.9, 32.6%.

## G3 scroll (largest step over the median step)

| Journey | Engine | baseline.md | before | after |
|---|---|---|---|---|
| J4 | chromium | 1.5 | 1.93 | 2.12 |
| J8 | chromium | 1.5 | 1.61 | 1.55 |
| J13 | chromium | 1.02 | 1.05 | 1.05 |
| J4 | webkit-cpu | 9.23 | 8.94 | 9.05 |
| J8 | webkit-cpu | 15.96 | 17.21 | 12.54 |
| J13 | webkit-cpu | 7.71 | 7.10 | 7.25 |

L-scroll-8 (uneven wheel steps in WebKitGTK) is not cured: the masks, the squircle re-snap storm and the scrollbar alpha are not the
cause. J4 webkit-cpu variants, 3 runs each: no-resnap 7.8x, no-sb-alpha 7.5x, no-edges 7.6x, against 8.4x.

`journey-check.mjs` against the local baseline (class local; its webkit-cpu baseline covers J2 and J8 only): chromium, 0 number
regressions, improved J4 g3 3.83 to 2.12, J8 g3 2.64 to 1.55, J13 g3 1.57 to 1.05; G1 and G3 findings are the baseline's flaky entries.
webkit-cpu, J8 p95 59 to 40 ms and g3 15.98 to 12.54 improved, one reported regression (J8 over20 123 to 143, the frame count above); J4
and J13 print "new" because the local webkit-cpu baseline has no entry for them.

## Stills

`<scene>-<engine>.png`, before beside after, dark, 2x, the bar held showing: chat at its start, middle and end; Settings (Keyboard page); Store;
palette; the dock's asks (stack lengthened by copies of the ask, the same on both builds). Chromium draws the blur, webkit-cpu the strip.
Made by `src/stills.mjs` (`src/stage.js`, `src/side.py`).
