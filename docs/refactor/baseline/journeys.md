# Journeys baseline (P0)

Measured 2026-12-04 by `apps/desktop/ui/tests/perf` (`run.mjs --journeys`), the e2e build on the mock provider, 1800x1125 at 2x, under Xvfb.
Engines: `chromium` (chromium 158.0.8127.36, timing median of 3), `webkit-cpu` (webkitgtk 2.52.6, timing median of 3), `webkit` (webkitgtk 2.52.6, timing median of 3).
Thresholds are PLAN.md section 2:
- G1: no frame over 20 ms, at most 5% over the 60 Hz budget (16.7 ms + 1 ms jitter), no long task over 50 ms.
- G2: every mover at least 5 intermediate positions, no one-frame jump over 24 px, the first change within one frame, nothing moving again after it settled.
- G3: the scroll position moves on at least 90% of frames while scrolling, no step over twice the median.
- G4: no rAF, timer or infinite animation at rest, the ambient orbs' drift excepted (owner, 4 December).
"unknown" means a number the run could not measure, never a pass.

How to read it:
- G1 is the timing run, with no sampling. Long tasks come from Chromium's longtask observer. WebKitGTK has none, so its column is the busy probe's gaps over 50 ms, from a run of its own ("probe").
- G2 comes from a second, identical run that reads every mover's box after layout each frame (a ResizeObserver tick). "First change frame" 1 means the change is in the first frame after the input; for J14's resizes it counts from the page's resize event, when the runner's resize lands.
- A G2 step is a distinct position between start and end (for an entering surface, a distinct opacity). Movers: the title pill, `.bt-col`/`.ss-col`, the composer zones, the dock, `.hx-right`, the notice, the sidebar and rail, the dialog card, menus, palette, tooltip, popover.
- G3 counts from the first frame the scroll moved to the last; the wait before the first is the input's latency. Wheel input: Chromium, CDP `Input.synthesizeScrollGesture` with a mouse source at 2500 px/s (100 px per 40 ms; Playwright's own wheel steps are not animated in headless Chromium). WebKitGTK, real X wheel clicks (XTest buttons 4 and 5, one every 40 ms), so GTK and WebKit handle them as a mouse wheel.
- Xvfb has no GPU and WebKitGTK's rAF is not tied to a display there (it runs past 60 fps when the main thread is free), so absolute numbers are for comparing builds, not machines (README).

## Summary

| Journey | Engine | G1 frames | G1 | G2 motion | G2 | G3 scroll | G3 | G4 rest | G4 |
|---|---|---|---|---|---|---|---|---|---|
| J1 | chromium | p95 16.8 / max 233.3 ms, >20 ms: 2, over budget 2.7%, long 1 (max 226) (interactive at 563 ms) | **fail** | - | n/a |  | n/a |  | n/a |
| J1 | webkit-cpu | p95 41 / max 418 ms, >20 ms: 13, over budget 12.7%, long unknown (interactive at 1032 ms) | **fail** | - | n/a |  | n/a |  | n/a |
| J1 | webkit | p95 473 / max 473 ms, >20 ms: 19, over budget 100%, long unknown (interactive at 1580 ms) | **fail** | - | n/a |  | n/a |  | n/a |
| J2 | chromium | p95 16.8 / max 33.4 ms, >20 ms: 2, over budget 0.9%, long 0 | **fail** | steps min 0, jump max 156.7 px, first change frame 1, snaps 8, late 12 | **fail** |  | n/a |  | n/a |
| J2 | webkit-cpu | p95 55 / max 137 ms, >20 ms: 27, over budget 10.1%, long 15 (max 125) probe | **fail** | steps min 0, jump max 161.5 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J2 | webkit | p95 267 / max 319 ms, >20 ms: 30, over budget 100%, long 6 (max 101) probe | **fail** | steps min 0, jump max 1069 px, first change frame 1, snaps 10, late 0 | **fail** |  | n/a |  | n/a |
| J3 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 170 px, first change frame 1, snaps 6, late 0 | **fail** |  | n/a |  | n/a |
| J3 | webkit-cpu | p95 16 / max 24 ms, >20 ms: 4, over budget 1%, long 0 probe | **fail** | steps min 0, jump max 170 px, first change frame 1, snaps 6, late 0 | **fail** |  | n/a |  | n/a |
| J3 | webkit | p95 95 / max 124 ms, >20 ms: 51, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 170 px, first change frame 1, snaps 6, late 0 | **fail** |  | n/a |  | n/a |
| J4 | chromium | p95 16.8 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | nothing moved | n/a | 100% of frames moved, max/median step 1.5 (63/42 px) | pass |  | n/a |
| J4 | webkit-cpu | p95 47 / max 82 ms, >20 ms: 70, over budget 33.6%, long 5 (max 82) probe | **fail** | nothing moved | n/a | 100% of frames moved, max/median step 9.23 (591/64 px) | **fail** |  | n/a |
| J4 | webkit | p95 526 / max 526 ms, >20 ms: 18, over budget 100%, long 2 (max 77) probe | **fail** | nothing moved | n/a | 100% of frames moved, max/median step 2.17 (1069/492 px) | **fail** |  | n/a |
| J5 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 3, jump max 66 px, first change frame 6, snaps 0, late 1 | **fail** |  | n/a |  | n/a |
| J5 | webkit-cpu | p95 15 / max 34 ms, >20 ms: 12, over budget 1%, long 1 (max 57) probe | **fail** | steps min 3, jump max 66 px, first change frame 4, snaps 0, late 1 | **fail** |  | n/a |  | n/a |
| J5 | webkit | p95 91 / max 160 ms, >20 ms: 129, over budget 100%, long 0 probe | **fail** | steps min 3, jump max 66 px, first change frame 2, snaps 0, late 1 | **fail** |  | n/a |  | n/a |
| J6 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 178 px, first change frame 1, snaps 7, late 0 | **fail** |  | n/a |  | n/a |
| J6 | webkit-cpu | p95 43 / max 65 ms, >20 ms: 45, over budget 10%, long 3 (max 63) probe | **fail** | steps min 0, jump max 247.2 px, first change frame 1, snaps 6, late 1 | **fail** |  | n/a |  | n/a |
| J6 | webkit | p95 163 / max 168 ms, >20 ms: 41, over budget 100%, long 1 (max 56) probe | **fail** | steps min 0, jump max 343 px, first change frame 1, snaps 7, late 1 | **fail** |  | n/a |  | n/a |
| J7 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 106 px, first change frame 1, snaps 4, late 2 | **fail** |  | n/a |  | n/a |
| J7 | webkit-cpu | p95 51 / max 67 ms, >20 ms: 32, over budget 9.2%, long 10 (max 85) probe | **fail** | steps min 0, jump max 153.9 px, first change frame 1, snaps 5, late 0 | **fail** |  | n/a |  | n/a |
| J7 | webkit | p95 274 / max 284 ms, >20 ms: 40, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 185.7 px, first change frame 1, snaps 6, late 0 | **fail** |  | n/a |  | n/a |
| J8 | chromium | p95 16.8 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 700 px, first change frame 1, snaps 2, late 0 | **fail** | 100% of frames moved, max/median step 1.5 (63/42 px) | pass |  | n/a |
| J8 | webkit-cpu | p95 47 / max 103 ms, >20 ms: 118, over budget 10.9%, long 12 (max 106) probe | **fail** | steps min 0, jump max 700 px, first change frame 1, snaps 2, late 0 | **fail** | 100% of frames moved, max/median step 15.96 (728/49 px) | **fail** |  | n/a |
| J8 | webkit | p95 162 / max 245 ms, >20 ms: 118, over budget 100%, long 1 (max 88) probe | **fail** | steps min 0, jump max 700 px, first change frame 1, snaps 2, late 0 | **fail** | 100% of frames moved, max/median step 1.47 (362/247 px) | pass |  | n/a |
| J9 | chromium | p95 16.7 / max 33.4 ms, >20 ms: 2, over budget 0.4%, long 0 | **fail** | steps min 0, jump max 520 px, first change frame 31, snaps 1, late 0 | **fail** |  | n/a |  | n/a |
| J9 | webkit-cpu | p95 15 / max 135 ms, >20 ms: 31, over budget 3.5%, long 3 (max 224) probe | **fail** | steps min 0, jump max 520 px, first change frame 71, snaps 1, late 2 | **fail** |  | n/a |  | n/a |
| J9 | webkit | p95 111 / max 224 ms, >20 ms: 100, over budget 100%, long 1 (max 93) probe | **fail** | steps min 0, jump max 520 px, first change frame 9, snaps 2, late 0 | **fail** |  | n/a |  | n/a |
| J10 | chromium | p95 16.7 / max 33.4 ms, >20 ms: 2, over budget 0.4%, long 0 | **fail** | steps min 0, jump max 460 px, first change frame 5, snaps 3, late 1 | **fail** |  | n/a |  | n/a |
| J10 | webkit-cpu | p95 19 / max 59 ms, >20 ms: 39, over budget 8.6%, long 3 (max 77) probe | **fail** | steps min 0, jump max 460 px, first change frame 8, snaps 3, late 1 | **fail** |  | n/a |  | n/a |
| J10 | webkit | p95 162 / max 346 ms, >20 ms: 93, over budget 100%, long 2 (max 87) probe | **fail** | steps min 0, jump max 460 px, first change frame 2, snaps 3, late 1 | **fail** |  | n/a |  | n/a |
| J11 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 360 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J11 | webkit-cpu | p95 19 / max 36 ms, >20 ms: 19, over budget 7.5%, long 0 probe | **fail** | steps min 0, jump max 360 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J11 | webkit | p95 93 / max 133 ms, >20 ms: 67, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 360 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J12 | chromium | p95 16.7 / max 99.9 ms, >20 ms: 1, over budget 0.4%, long 1 (max 92) | **fail** | steps min 0, jump max 640 px, first change frame 14, snaps 2, late 0 | **fail** |  | n/a |  | n/a |
| J12 | webkit-cpu | p95 21 / max 214 ms, >20 ms: 18, over budget 5.3%, long 5 (max 249) probe | **fail** | steps min 0, jump max 640 px, first change frame 14, snaps 4, late 0 | **fail** |  | n/a |  | n/a |
| J12 | webkit | p95 494 / max 753 ms, >20 ms: 33, over budget 100%, long 5 (max 261) probe | **fail** | steps min 0, jump max 1125 px, first change frame 3, snaps 5, late 0 | **fail** |  | n/a |  | n/a |
| J13 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 640 px, first change frame 1, snaps 1, late 0 | **fail** | 100% of frames moved, max/median step 1.02 (42/41 px) | pass |  | n/a |
| J13 | webkit-cpu | p95 26 / max 102 ms, >20 ms: 38, over budget 5.5%, long 4 (max 192) probe | **fail** | steps min 0, jump max 640 px, first change frame 1, snaps 1, late 0 | **fail** | 100% of frames moved, max/median step 7.71 (54/8 px) | **fail** |  | n/a |
| J13 | webkit | p95 141 / max 214 ms, >20 ms: 65, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 640 px, first change frame 1, snaps 1, late 0 | **fail** | 100% of frames moved, max/median step 1.12 (131/130 px) | pass |  | n/a |
| J14 | chromium | p95 16.8 / max 33.5 ms, >20 ms: 3, over budget 1.3%, long 0 | **fail** | steps min 0, jump max 240 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J14 | webkit-cpu | p95 37 / max 68 ms, >20 ms: 49, over budget 16.5%, long 23 (max 125) probe | **fail** | steps min 0, jump max 240 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J14 | webkit | p95 277 / max 278 ms, >20 ms: 34, over budget 100%, long 9 (max 107) probe | **fail** | steps min 0, jump max 240 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J15 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | nothing moved | n/a |  | n/a | everything but the orbs: rAF 0, timers 10, message ports 0, infinite animations 0; the orbs on the page: rAF 0, timers 0; worker messages 0 (10 s, 33 orbs in view) | **fail** |
| J15 | webkit-cpu | p95 16 / max 37 ms, >20 ms: 1, over budget 0.1%, long 0 probe | **fail** | nothing moved | n/a |  | n/a | everything but the orbs: rAF 0, timers 10, message ports 0, infinite animations 0; the orbs on the page: rAF 0, timers 0; worker messages 0 (10 s, 33 orbs in view) | **fail** |
| J15 | webkit | p95 85 / max 116 ms, >20 ms: 673, over budget 100%, long 0 probe | **fail** | nothing moved | n/a |  | n/a | everything but the orbs: rAF 0, timers 10, message ports 0, infinite animations 0; the orbs on the page: rAF 0, timers 0; worker messages 0 (10 s, 33 orbs in view) | **fail** |
| J16 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 1, jump max 84 px, first change frame 7, snaps 0, late 2 | **fail** |  | n/a |  | n/a |
| J16 | webkit-cpu | p95 19 / max 51 ms, >20 ms: 43, over budget 6.4%, long 1 (max 51) probe | **fail** | steps min 1, jump max 84 px, first change frame 5, snaps 0, late 2 | **fail** |  | n/a |  | n/a |
| J16 | webkit | p95 109 / max 171 ms, >20 ms: 110, over budget 100%, long 2 (max 76) probe | **fail** | steps min 1, jump max 84 px, first change frame 2, snaps 0, late 2 | **fail** |  | n/a |  | n/a |

What each journey drives:

- J1 launch to interactive (the boot, recorded from the first frame).
- J2 Sessions and Bots tab switch, by the segmented control (x2).
- J3 open a bot's chat from the sidebar (atlas, iris, moss).
- J4 scroll a 60-message conversation with the wheel (30 turns seeded into a session, up then down).
- J5 a reply streaming while the bot works (iris: send, think, stream, work, stream).
- J6 open and close the bot panel from the title pill (kai, a notice up; x2).
- J7 collapse the sidebar to the rail and back, by its button (x2).
- J8 Settings: open, every page (wheel through those that overflow), close. pages that overflow at this window: bots 338px, keys 3310px.
- J9 a tooltip, two menus, the command palette and a popover, each in and out. the popover is opened through __hx.popover on the title pill (the mock has no hover card in view).
- J10 New bot: the menu, the dialog, a name, Create, the first message.
- J11 dock: a bot's card open and closed, expand, minimise (compact), restore (through __hx.dock). driven through the e2e dock API, as the existing dock scenarios are; the v7 dock has no pages (no goPage), so none are switched.
- J12 onboarding: the welcome, the model step, Use, into the app (?firstrun=welcome, the scripted host).
- J13 Store: open, wheel down and up, open an item, back, close.
- J14 window resize (60 steps of 16 px) and maximise and restore (one step each; no window manager under Xvfb).
- J15 60 s at rest with six bots in view (a room of six; G4 over 10 s after the recording, rest pass only).
- J16 a room with six bots replying (two messages).

## G2 detail: what snapped and what moved late

**J2**
- chromium: snapped: to Bots: pill (157 px); to Bots: dock (null px); to Sessions: pill (157 px); to Sessions: dock (null px). moved again after settling: to Bots: listS x2; to Bots: viewS x2; to Bots: ssCol x2; to Sessions: listB x2; to Sessions: viewB x2; to Sessions: col x2
- webkit-cpu: snapped: to Bots: pill (162 px); to Bots: dock (null px); to Sessions: pill (162 px); to Sessions: dock (null px)
- webkit: snapped: to Bots: viewS (null px); to Bots: pill (162 px); to Bots: dock (null px); to Bots: ssCol (null px); to Sessions: pill (162 px); to Sessions: dock (null px)
- first input in chromium ("to Bots"), per mover (class, steps, largest jump px, first frame): listS animated 8/4/1, listB animated 11/1/1, viewS animated 7/4/3, viewB animated 10/2.2/1, pill snapped 0/156.7/1, dock snapped 0/72/1, col animated 10/2.2/1, ssCol animated 7/4/3

**J3**
- chromium: snapped: open atlas: col (170 px); open atlas: pill (4 px); open iris: col (26 px); open iris: pill (13 px); open moss: col (32 px); open moss: pill (17 px)
- webkit-cpu: snapped: open atlas: col (170 px); open atlas: pill (3 px); open iris: col (26 px); open iris: pill (12 px); open moss: col (32 px); open moss: pill (16 px)
- webkit: snapped: open atlas: col (170 px); open atlas: pill (3 px); open iris: col (26 px); open iris: pill (12 px); open moss: col (32 px); open moss: pill (16 px)
- first input in chromium ("open atlas"), per mover (class, steps, largest jump px, first frame): col snapped 0/170/1, pill snapped 0/4.3/1

**J4**
- chromium: no mover changed after: wheel up, wheel down
- webkit-cpu: no mover changed after: wheel up, wheel down
- webkit: no mover changed after: wheel up, wheel down
- first input in chromium ("wheel up"), per mover (class, steps, largest jump px, first frame): 

**J5**
- chromium: moved again after settling: send: col x4
- webkit-cpu: moved again after settling: send: col x4
- webkit: moved again after settling: send: col x4
- first input in chromium ("send"), per mover (class, steps, largest jump px, first frame): col animated 3/66/6

**J6**
- chromium: snapped: open panel: pill (178 px); open panel: notice (178 px); close panel: pill (178 px); close panel: notice (178 px)
- webkit-cpu: snapped: open panel: pill (178 px); open panel: notice (178 px); close panel: pill (178 px); close panel: notice (178 px). moved again after settling: close panel: notice x2
- webkit: snapped: open panel: pill (178 px); open panel: notice (178 px); close panel: pill (178 px); close panel: notice (178 px). moved again after settling: close panel: notice x2
- first input in chromium ("open panel"), per mover (class, steps, largest jump px, first frame): pill snapped 0/178/1, col animated 13/42.2/3, composer animated 14/120/1, right animated 14/84.4/3, notice snapped 0/178/1

**J7**
- chromium: snapped: to rail: pill (106 px); open: pill (106 px). moved again after settling: to rail: rail x2
- webkit-cpu: snapped: to rail: pill (106 px); open: pill (106 px); to rail: listS (0 px)
- webkit: snapped: to rail: pill (106 px); to rail: listS (0 px); open: rail (null px); open: pill (106 px)
- first input in chromium ("to rail"), per mover (class, steps, largest jump px, first frame): side animated 13/50.4/3, rail animated 11/0/1, ssCol animated 12/25.2/3, ssComposer animated 12/25.2/3, dock animated 12/25.2/3, pill snapped 0/106/2, listS animated 2/0/2

**J8**
- chromium: snapped: close: dialog (null px); close: page (null px). no mover changed after: page general, page sessions, page bots, wheel down, wheel up, page models, page connectors, page appearance, page keys
- webkit-cpu: snapped: close: dialog (null px); close: page (null px). no mover changed after: page general, page sessions, page bots, wheel down, wheel up, page models, page connectors, page appearance, page keys
- webkit: snapped: close: dialog (null px); close: page (null px). no mover changed after: page general, page sessions, page bots, wheel down, wheel up, page models, page connectors, page appearance, page keys
- first input in chromium ("open"), per mover (class, steps, largest jump px, first frame): dialog animated 9/6.1/1, page animated 9/4.7/1

**J9**
- chromium: snapped: palette out: palette (null px)
- webkit-cpu: snapped: palette out: palette (null px). moved again after settling: menu out: menu x2; composer menu out: menu x2
- webkit: snapped: tip out: tip (3 px); palette out: palette (null px)
- first input in chromium ("tip in"), per mover (class, steps, largest jump px, first frame): tip animated 4/1.5/31

**J10**
- chromium: snapped: create: dialog (null px); create: col (78 px); create: pill (21 px). moved again after settling: first message: col x3. no mover changed after: name
- webkit-cpu: snapped: create: dialog (null px); create: col (78 px); create: pill (21 px). moved again after settling: first message: col x3. no mover changed after: name
- webkit: snapped: create: dialog (null px); create: col (78 px); create: pill (21 px). moved again after settling: first message: col x3. no mover changed after: name
- first input in chromium ("new menu"), per mover (class, steps, largest jump px, first frame): menu animated 4/2.7/1

**J11**
- chromium: snapped: open card: dock (168 px); close card: dock (168 px); close card: ssComposer (0 px); expand: dock (360 px); normal: dock (360 px); normal: ssComposer (0 px); minimise: dock (156 px); restore: dock (156 px)
- webkit-cpu: snapped: open card: dock (168 px); close card: dock (168 px); close card: ssComposer (0 px); expand: dock (360 px); normal: dock (360 px); normal: ssComposer (0 px); minimise: dock (166 px); restore: dock (166 px)
- webkit: snapped: open card: dock (168 px); close card: dock (168 px); close card: ssComposer (0 px); expand: dock (360 px); normal: dock (360 px); normal: ssComposer (0 px); minimise: dock (166 px); restore: dock (166 px)
- first input in chromium ("open card"), per mover (class, steps, largest jump px, first frame): dock snapped 0/168/1, ssComposer animated 5/0/3

**J12**
- chromium: snapped: use: pill (null px); use: side (null px). no mover changed after: start
- webkit-cpu: snapped: use: pill (null px); use: ssCol (null px); use: side (null px); use: dock (null px). no mover changed after: start
- webkit: snapped: use: setup (null px); use: pill (null px); use: ssCol (null px); use: side (null px); use: dock (null px). no mover changed after: start
- first input in chromium ("start"), per mover (class, steps, largest jump px, first frame): 

**J13**
- chromium: snapped: close: dialog (null px). no mover changed after: wheel down, wheel up, open item, back
- webkit-cpu: snapped: close: dialog (null px). no mover changed after: wheel down, wheel up, open item, back
- webkit: snapped: close: dialog (null px). no mover changed after: wheel down, wheel up, open item, back
- first input in chromium ("open"), per mover (class, steps, largest jump px, first frame): dialog animated 9/6/1

**J14**
- chromium: snapped: restore down: pill (240 px); restore down: ssCol (240 px); restore down: ssComposer (240 px); restore down: dock (240 px); maximise: pill (240 px); maximise: ssCol (240 px); maximise: ssComposer (240 px); maximise: dock (240 px)
- webkit-cpu: snapped: restore down: pill (240 px); restore down: ssCol (240 px); restore down: ssComposer (240 px); restore down: dock (240 px); maximise: pill (240 px); maximise: ssCol (240 px); maximise: ssComposer (240 px); maximise: dock (240 px)
- webkit: snapped: restore down: pill (240 px); restore down: ssCol (240 px); restore down: ssComposer (240 px); restore down: dock (240 px); maximise: pill (240 px); maximise: ssCol (240 px); maximise: ssComposer (240 px); maximise: dock (240 px)
- first input in chromium ("drag narrower"), per mover (class, steps, largest jump px, first frame): pill animated 20/16/2, ssCol animated 29/8/1, ssComposer animated 29/8/1, dock animated 20/16/2

**J16**
- chromium: moved again after settling: send: col x7; send @kai: col x2
- webkit-cpu: moved again after settling: send: col x7; send @kai: col x2
- webkit: moved again after settling: send: col x7; send @kai: col x2
- first input in chromium ("send"), per mover (class, steps, largest jump px, first frame): col animated 6/73/7

## R1: animated properties other than transform and opacity

Every `document.getAnimations()` entry seen in a frame of the sample runs (transitions, CSS animations, WAAPI), by element and property. Discrete `visibility`/`display` transitions are left out.

| Element | Property | Kind | Journeys | Engines |
|---|---|---|---|---|
| `span.k7-status__phrase.k7-shimmer` | `backgroundPositionX` | css-animation k7-sweep | J3 J5 J6 J10 J16 | chromium, webkit-cpu, webkit |
| `span.k7-status__phrase.k7-shimmer` | `backgroundPositionY` | css-animation k7-sweep | J3 J5 J6 J10 J16 | chromium, webkit-cpu, webkit |
| `div.ss-scroll.ui-scroll` | `--sb-a` | transition | J4 J8 J13 | chromium, webkit-cpu, webkit |
| `div.k7-composer__box` | `box-shadow` | transition | J5 J10 J16 | chromium, webkit-cpu, webkit |
| `div.k7-lrow` | `background-color` | transition | J3 J10 | chromium, webkit-cpu, webkit |
| `button.k7-reset.k7-tile` | `background-color` | transition | J3 J10 | chromium, webkit-cpu, webkit |
| `div.ss-composer` | `--hx-center-x` | transition | J6 J7 | chromium, webkit-cpu, webkit |
| `div.bt-col` | `--hx-col-left` | transition | J6 J7 | chromium, webkit-cpu, webkit |
| `div.bt-composer-zone` | `--hx-center-x` | transition | J6 J7 | chromium, webkit-cpu, webkit |
| `div.dk` | `--hx-center-x` | transition | J6 J7 | chromium, webkit-cpu, webkit |
| `button.k7-reset.k7-mrow` | `background-color` | transition | J9 J10 | chromium, webkit-cpu, webkit |
| `section#hx-view-session.hx-view.ss-view` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `div.ss-col` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `div.ss-composer` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `section.bt-room` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `div.bt-scroll.ui-scroll` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `div.bt-composer-zone` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `section#hx-view-bots.hx-view.bt-view` | `--hx-shift` | transition | J2 | chromium, webkit-cpu, webkit |
| `section#hx-view-session.hx-view.ss-view` | `--hx-shift` | transition | J2 | chromium, webkit-cpu, webkit |
| `button.k7-reset.k7-seg__item` | `background-color` | transition | J2 | chromium, webkit-cpu, webkit |
| `button.k7-reset.k7-seg__item` | `color` | transition | J2 | chromium, webkit-cpu, webkit |
| `button#hx-tab-session.k7-reset.k7-seg__item` | `background-color` | transition | J2 | chromium, webkit-cpu, webkit |
| `button#hx-tab-session.k7-reset.k7-seg__item` | `color` | transition | J2 | chromium, webkit-cpu, webkit |
| `button#hx-tab-bots.k7-reset.k7-seg__item` | `background-color` | transition | J2 | chromium, webkit-cpu, webkit |
| `button#hx-tab-bots.k7-reset.k7-seg__item` | `color` | transition | J2 | chromium, webkit-cpu, webkit |
| `section#hx-view-session.hx-view.ss-view` | `--hx-view-right` | transition | J6 | chromium, webkit-cpu, webkit |
| `section#hx-view-bots.hx-view.bt-view` | `--hx-view-right` | transition | J6 | chromium, webkit-cpu, webkit |
| `aside#hx-right-shell.hx-right` | `--hx-right-vw` | transition | J6 | chromium, webkit-cpu, webkit |
| `aside#hx-right-shell.hx-right` | `background-color` | transition | J6 | chromium, webkit-cpu, webkit |
| `aside#hx-side.hx-side` | `--hx-side-w` | transition | J7 | chromium, webkit-cpu, webkit |
| `section#hx-view-session.hx-view.is-active` | `--hx-view-left` | transition | J7 | chromium, webkit-cpu, webkit |
| `section#hx-view-bots.hx-view.bt-view` | `--hx-view-left` | transition | J7 | chromium, webkit-cpu, webkit |
| `div.bt-col` | `--hx-view-left` | transition | J7 | chromium, webkit-cpu, webkit |
| `div.bt-composer-zone` | `--hx-view-left` | transition | J7 | chromium, webkit-cpu, webkit |
| `button.k7-reset.k7-ib` | `color` | transition | J10 | chromium, webkit-cpu, webkit |
| `button.k7-reset.k7-btn` | `background-color` | transition | J10 | chromium, webkit-cpu, webkit |
| `button.k7-reset.k7-btn` | `color` | transition | J10 | chromium, webkit-cpu, webkit |

Animated `filter` (allowed on small leaves only), element and area: none.

## R5: scrollers with a mask or a clip-path

Every element with `overflow` auto or scroll whose computed `mask-image` or `clip-path` is not `none`, scanned before each input of every journey.

| Scroller | mask-image | clip-path | Overflows | Journeys | Engines |
|---|---|---|---|---|---|
| `div#hx-settings-page.k7-dialog__page` | `linear-gradient(rgb(245, 245, 245) calc(100% - 28px), rgba(0, 0, 0, 0))` | `none` | yes | J2 J3 J4 J5 J6 J7 J8 J9 J10 J11 J12 J13 J14 J15 J16 | chromium, webkit-cpu, webkit |

## R10: reduced motion (Chromium, `prefers-reduced-motion: reduce`)

Per input and mover: animated (intermediate positions), dipped (position snapped under an opacity dip), snapped (neither). R10 wants a dip, never a snap. WebKitGTK is not run: the runner has no switch for the media query (WebKitGTK may follow `gtk-enable-animations`; not verified).

| Journey | animated | dipped | snapped | What snapped |
|---|---|---|---|---|
| J2 | 4 | 0 | 28 | to Bots: listB; to Bots: viewS; to Bots: viewB; to Bots: pill; to Bots: dock; to Bots: col; to Bots: ssCol; to Sessions: listS; to Sessions: viewS; to Sessions: viewB; ... |
| J3 | 0 | 0 | 6 | open atlas: col; open atlas: pill; open iris: col; open iris: pill; open moss: col; open moss: pill |
| J4 | 0 | 0 | 0 |  |
| J5 | 1 | 0 | 0 |  |
| J6 | 5 | 2 | 13 | open panel: pill; open panel: col; open panel: right; open panel: notice; close panel: pill; close panel: col; close panel: right; ... |
| J7 | 0 | 4 | 24 | to rail: side; to rail: rail; to rail: ssCol; to rail: ssComposer; to rail: dock; to rail: pill; open: side; open: rail; open: ssCol; open: ssComposer; ... |
| J8 | 2 | 0 | 2 | close: dialog; close: page |
| J9 | 6 | 1 | 4 | menu out: menu; composer menu out: menu; palette out: palette; popover out: pop |
| J10 | 3 | 0 | 4 | New bot: menu; create: dialog; create: col; create: pill |
| J11 | 0 | 2 | 8 | open card: dock; close card: dock; close card: ssComposer; expand: dock; normal: dock; normal: ssComposer; minimise: dock; restore: dock |
| J12 | 2 | 0 | 3 | use: setup; use: pill; use: side |
| J13 | 1 | 0 | 1 | close: dialog |
| J14 | 8 | 0 | 8 | restore down: pill; restore down: ssCol; restore down: ssComposer; restore down: dock; maximise: pill; maximise: ssCol; maximise: ssComposer; maximise: dock |
| J15 | 0 | 0 | 0 |  |
| J16 | 2 | 0 | 0 |  |

## G4 detail (J15)

The rest pass: J15 again, with the counters on (they wrap the page's rAF, timers, message ports and its orb worker, so no other pass has them). The 10 s window starts after the frame recorder has stopped, so the harness requests no frame in it. A source counts as the orbs' when its source-mapped file names an orb (`components/orb-*`, `vendor/orb-avatar`).

- chromium (median of 3): rAF 0, timeouts 0, interval ticks 10, message-port posts 0, posts to the orb worker 0, messages from it 0, infinite animations 0; by source: `interval src/data/mock-provider.ts:442 every 1000` 10.
- webkit-cpu (median of 3): rAF 0, timeouts 0, interval ticks 10, message-port posts 0, posts to the orb worker 0, messages from it 0, infinite animations 0; by source: `interval src/data/mock-provider.ts:442 every 1000` 10.
- webkit (median of 3): rAF 0, timeouts 0, interval ticks 10, message-port posts 0, posts to the orb worker 0, messages from it 0, infinite animations 0; by source: `interval src/data/mock-provider.ts:442 every 1000` 10.

The drift's own cost over the same 10 s, with the orbs drifting and with `orbs-static` (every orb still). The worker's numbers come from inside it: its draw calls, and its timer and rAF callbacks timed. Main-thread busy time is the ping-pong gaps over max(1 ms, 3x the median gap); the median reads 0 where the clock is coarse, so busy ms/s compares runs of one engine, not engines.

| Engine | Orbs | Orbs in view | Worker frames/s that drew | Canvases repainted/s | Per orb/s | Worker script ms/s | Main busy ms/s | Same, orbs still | Main long tasks |
|---|---|---|---|---|---|---|---|---|---|
| chromium | worker | 33 | 60.2 | 844.2 | 25.6 | 156.9 | 50.8 | 48.6 | 0 |
| webkit-cpu | worker | 33 | 66.4 | 945.1 | 28.6 | 278 | 295.5 | 213.3 | 0 |
| webkit | worker | 33 | 66 | 786.8 | 23.8 | 391.7 | 616.9 | 214.3 | 0 |

## Frame strips

One JPEG per journey and engine, from the first input marked for it. Chromium: CDP screencast frames (a frame only when the screen changed) from 40 ms before the input. WebKitGTK: ffmpeg x11grab at 30 fps, every second frame from the input (about 66 ms apart, 800 ms). J1 spreads 12 frames from navigation to just after interactive, J15 over one second at rest. Offsets are from the input; the grab's clock is quantised to 33 ms.

- chromium: [j1](strips/chromium/j1.jpg), [j2](strips/chromium/j2.jpg), [j3](strips/chromium/j3.jpg), [j4](strips/chromium/j4.jpg), [j5](strips/chromium/j5.jpg), [j6](strips/chromium/j6.jpg), [j7](strips/chromium/j7.jpg), [j8](strips/chromium/j8.jpg), [j9](strips/chromium/j9.jpg), [j10](strips/chromium/j10.jpg), [j11](strips/chromium/j11.jpg), [j12](strips/chromium/j12.jpg), [j13](strips/chromium/j13.jpg), [j14](strips/chromium/j14.jpg), [j15](strips/chromium/j15.jpg), [j16](strips/chromium/j16.jpg)
- webkit-cpu: [j1](strips/webkit-cpu/j1.jpg), [j2](strips/webkit-cpu/j2.jpg), [j3](strips/webkit-cpu/j3.jpg), [j4](strips/webkit-cpu/j4.jpg), [j5](strips/webkit-cpu/j5.jpg), [j6](strips/webkit-cpu/j6.jpg), [j7](strips/webkit-cpu/j7.jpg), [j8](strips/webkit-cpu/j8.jpg), [j9](strips/webkit-cpu/j9.jpg), [j10](strips/webkit-cpu/j10.jpg), [j11](strips/webkit-cpu/j11.jpg), [j12](strips/webkit-cpu/j12.jpg), [j13](strips/webkit-cpu/j13.jpg), [j14](strips/webkit-cpu/j14.jpg), [j15](strips/webkit-cpu/j15.jpg), [j16](strips/webkit-cpu/j16.jpg)
- webkit: [j1](strips/webkit/j1.jpg), [j2](strips/webkit/j2.jpg), [j3](strips/webkit/j3.jpg), [j4](strips/webkit/j4.jpg), [j5](strips/webkit/j5.jpg), [j6](strips/webkit/j6.jpg), [j7](strips/webkit/j7.jpg), [j8](strips/webkit/j8.jpg), [j9](strips/webkit/j9.jpg), [j10](strips/webkit/j10.jpg), [j11](strips/webkit/j11.jpg), [j12](strips/webkit/j12.jpg), [j13](strips/webkit/j13.jpg), [j14](strips/webkit/j14.jpg), [j15](strips/webkit/j15.jpg), [j16](strips/webkit/j16.jpg)

## Suspects ranked (webkit-cpu, J6 and J8, one cause off at a time)

Timing runs, median of 3. Variants (`variants.mjs`): `no-mask` (every mask off), `no-squircle-clip` (the squircle clip-paths off), `orbs-static` (every orb still), `no-resnap` (the squircle re-snap pass never runs), `no-sb-alpha` (`--sb-a` held at one value, so its inherited transition never runs).

| Journey | Variant | p50 | p95 | max | >20 ms | over budget | fps | G3 moved | G3 max/median | p95 vs baseline |
|---|---|---|---|---|---|---|---|---|---|---|
| J6 | baseline | 7 | 47 | 64 | 41 | 8.8% | 98.9 | - | - |  |
| J6 | no-mask | 8 | 46 | 74 | 36 | 7.9% | 97 | - | - | -1.0 ms |
| J6 | no-squircle-clip | 8 | 49 | 70 | 40 | 9.1% | 95.6 | - | - | +2.0 ms |
| J6 | orbs-static | 16 | 49 | 60 | 36 | 16.2% | 48.9 | - | - | +2.0 ms |
| J6 | no-resnap | 8 | 52 | 77 | 38 | 9.2% | 90.4 | - | - | +5.0 ms |
| J6 | no-sb-alpha | 9 | 52 | 83 | 38 | 10.4% | 82.5 | - | - | +5.0 ms |
| J8 | baseline | 8 | 51 | 131 | 116 | 11.1% | 81.7 | 100% | 14.33 |  |
| J8 | no-mask | 8 | 41 | 105 | 129 | 12.8% | 86 | 100% | 12.85 | -10.0 ms |
| J8 | no-squircle-clip | 8 | 53 | 140 | 112 | 11.1% | 79.6 | 100% | 13.8 | +2.0 ms |
| J8 | orbs-static | 16 | 30 | 75 | 144 | 22.8% | 52.2 | 100% | 13.5 | -21.0 ms |
| J8 | no-resnap | 8 | 55 | 149 | 108 | 10.9% | 79.2 | 100% | 15.16 | +4.0 ms |
| J8 | no-sb-alpha | 8 | 54 | 145 | 108 | 10.7% | 79.4 | 100% | 16.17 | +3.0 ms |

<!-- notes -->
## Notes

### How this baseline was made
- Every number here comes from the committed harness at this commit (`run.mjs --journeys`, see the README) on the e2e build of this tree, w35/light merged in. That holds for all three engines and for the variant table.
- The counters that change how the page runs exist only in J15's rest pass: the timer, rAF and message-port wraps, and the orb worker wrapper. `run.mjs` sets `window.__perfRestPass` before boot for that pass alone.
- Every other pass runs the app unwrapped: timing, sample, probe, reduced and strip.

### What could not be driven as written
Every journey ran in every engine. Where it is not quite what a person does:
- J4: the 60 messages are 30 `sessions.send` calls into a session (30 of yours, 30 stopped agent turns), then the session is opened from the sidebar. J4 has no mover in G2: the conversation moving with the scroll is the scroll itself (G3).
- J9: the popover is opened with `__hx.popover` on the title pill, because the mock has no hover card on screen.
- J11: driven through `__hx.dock`, as the existing dock scenarios are. The v7 dock has no pages (no `goPage`), so no page is switched. Minimise is `setMode('compact')`.
- J12: `?firstrun=welcome`, the e2e build's first run over a scripted host.
- J14: maximise and restore are one-step resizes, because Xvfb has no window manager.
- J15 and J16: the room of six is made with `groups.create` and opened from the sidebar.
- R10 ran in Chromium only.

### How to read some of the fails
- J9's first change comes 31 to 71 frames after the hover. That is the tooltip's delay, by design, and it fails G2's "within one frame" only for that reason.
- A conversation that grows while a reply streams (J5, J16: `.bt-col` growing with each chunk) is counted as "moved again after settling". Whether streaming growth should count as a late pop is debatable; it is reported as measured.
- G2 has a coverage gap: some inputs change the screen without moving a box the harness watches, and these show as "no mover changed".
  - J8's page switches change the page's content, not the dialog's box.
  - J13's open item and back do the same inside the Store.
  - J12's Start changes the setup card's content.
- J14's first-change frames count from the page's resize event, so the runner's own latency is not in them. Wheel inputs have no G2 mover; their latency is left out of G3 too, which counts from the first frame that scrolled.

### Readings worth knowing (as measured, nothing fixed)
- J6 reproduces the audit (section A):
  - The title pill and the notice jump 178 px in one frame.
  - The composer's box changes by 120 px in the click frame.
  - The column and the pane start one to two frames after the click (the rAF hop).
  - Their intermediate positions: 13 to 14 in Chromium, 4 to 5 in webkit-cpu.
- In the webkit-cpu J6 strip, the pane's area stays empty until about +170 ms, then the panel appears in one frame, laid out narrow. The owner's recording shows a 170 ms blank.
- In that strip, the panel is gone again in one grabbed frame (+638 ms) after it had appeared. This is either the CPU renderer presenting partial damage (the audit's "header buttons vanish") or a race in the x11grab capture. It is not established.
- G3 is now counted from the first frame that scrolled. With that, every engine moves on 100% of frames while scrolling, so the lead-in frames were the whole of the earlier "85%".
- What still fails is the step ratio, a stall that then catches up:

  | Journey | webkit-cpu max/median step | Chromium max/median step |
  |---|---|---|
  | J8 | 16.0× (728/49 px) | 1.5× |
  | J4 | 9.2× | 1.5× |
  | J13 | 7.7× | 1.02× |

- J8 at 1800x1125: Settings > General does not overflow. Only Bots (338 px) and Keyboard (3310 px) scroll.
- Suspects (webkit-cpu, p95 against baseline, median of 3 each):
  - J8: `orbs-static` -21 ms and `no-mask` -10 ms.
  - J8, the others: `no-squircle-clip` +2, `no-resnap` +4 and `no-sb-alpha` +3. That is within the noise between two recordings: the first recording had them at -1, -4 and -3.
  - On J6 every variant is within ±5 ms of 47 ms.
  - Only `orbs-static` and `no-mask` move J8 in both recordings.
  - Read p95 and max across variants, not ">20 ms" or "over budget": under Xvfb, WebKitGTK's rAF rate follows the load (51 to 55 fps with every orb still, over 80 with them live), so the frame counts differ.
- J15 (G4), what was counted on the main thread over 10 s at rest, with no harness frame running: the app's rAF callbacks, setTimeout fires, setInterval ticks, MessagePort posts, messages to and from the orb worker, and infinite animations. Counted the same way in both engines:
  - rAF 0, MessagePort posts 0, worker messages 0 either way, infinite animations 0.
  - One timer: the mock provider's 1 s run clock (`src/data/mock-provider.ts:442`), 10 ticks. That is mock code; whether the live provider has an equivalent is not measured here. That timer is the only G4 fail.
- The drift is for 33 orbs in view: the room's six, the sidebar list, the title stack and the dock.
  - In the worker: about 60 frames per second that drew (Chromium) and 66 (webkit-cpu and webkit).
  - Canvases repainted: 844, 945 and 787 per second, that is 25.6, 28.6 and 23.8 per orb per second (the alternate-frame policy).
  - Worker script: 157, 278 and 392 ms/s.
- Main-thread busy time at rest, with the orbs drifting and with every orb still: Chromium 51 and 49 ms/s, webkit-cpu 296 and 213 ms/s, webkit 617 and 214 ms/s.
  - So the drift costs webkit-cpu's main thread about 80 ms/s and webkit's about 400 ms/s. That is likely the page painting or compositing the canvases the worker commits; the probe cannot tell which.
  - Busy ms/s is not comparable across engines: the probe's cut is relative to each engine's idle gap, which reads 0 on WebKitGTK's coarse clock.
  - With the orbs still, the main thread is still not idle. The probe does not say why.
- R5: the only masked scroller found in any scan is the Settings page (`mask-image`, bottom fade only). The `.ui-scroll` edge masks are applied only while their `data-more-*` flags are set, and none was set at a scan point. So R5 here is a lower bound; a scan during scrolling would be needed.
- R1: the shimmer animates `background-position`. The shell's layout lengths travel as transitions of registered custom properties (`--hx-col-left`, `--hx-center-x`, `--hx-right-vw`, `--hx-side-w`, `--hx-view-*`, `--hx-dock-space`, `--hx-shift`). Also seen: `--sb-a`, `box-shadow` on the composer box, and colour transitions on rows and buttons.

### The harness itself
- It did not run in this tree before this change. The boot wait looked for `#hx-dock .dk-row`, which the v7 dock no longer has (it is `.k7-dock__row`), so every run timed out at boot. Fixed. `dock-keys` used `.dk-bot`; it now uses `.k7-dock__orb`.
- `P.reset` called `dock.goPage`, which the v7 dock no longer has; it is now guarded.
- Stale for the v7 dock, not rewritten:
  - `dock-pages`, `dock-pages-load` and `dock-pages-stall` call `goPage`. `dock-pages` is out of the default list.
  - `dock-morph`, `dock-morph-load` and `dock-morph-stall` ask for `minimal`, which the v7 dock treats as `normal`.
- WebKitGTK accepts `PerformanceObserver.observe({type: 'longtask'})` without throwing and never reports one. The journeys check `supportedEntryTypes`.
  - Where no long-task data exists, the column reads "unknown", and G1 can only fail or read "unknown", never pass.
  - WebKitGTK's long tasks come from the busy probe, in a run of its own.
- J15's orb worker wrapper is a blob module that imports the real worker, with the asset base pointed back at the real URL. A first version used a top-level await and lost the worker's first message, so the orbs fell back to the main thread; it now uses static imports.
- webkit (GL on llvmpipe, software at 3600x2250) runs at roughly 5 to 15 fps, so it fails G1 everywhere. Its numbers are for comparing builds only.
