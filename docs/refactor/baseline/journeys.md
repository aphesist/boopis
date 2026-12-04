# Journeys baseline (P0)

Measured 2026-12-04 by `apps/desktop/ui/tests/perf` (`run.mjs --journeys`), the e2e build on the mock provider, 1800x1125 at 2x, under Xvfb.
Engines: `chromium` (chromium 158.0.8127.36, timing median of 3), `webkit-cpu` (webkitgtk 2.52.6, timing median of 3), `webkit` (webkitgtk 2.52.6, timing median of 3).
Thresholds are PLAN.md section 2: G1 no frame over 20 ms, at most 5% over the 60 Hz budget (16.7 ms + 1 ms jitter), no long task over 50 ms;
G2 every mover at least 5 intermediate positions, no one-frame jump over 24 px, the first change within one frame, nothing moving again after it settled;
G3 the scroll position moves on at least 90% of frames while scrolling, no step over twice the median; G4 no rAF, timer or infinite animation at rest.

How to read it:
- G1 is the timing run (no sampling). Long tasks: Chromium's longtask observer; WebKitGTK has none, so its column is the busy probe's gaps over 50 ms, from a run of its own ("probe").
- G2 comes from a second, identical run that reads every mover's box after layout each frame (a ResizeObserver tick). "First change frame" 1 means the change is in the first frame after the input. A step is a distinct position between start and end (an entering surface: a distinct opacity). Movers: the title pill, `.bt-col`/`.ss-col`, the composer zones, the dock, `.hx-right`, the notice, the sidebar and rail, the dialog card, menus, palette, tooltip, popover.
- G3 wheel input: Chromium, CDP `Input.synthesizeScrollGesture` with a mouse source at 2500 px/s (100 px per 40 ms; Playwright's own wheel steps are not animated in headless Chromium, so they measure the input, not the page). WebKitGTK, real X wheel clicks (XTest buttons 4 and 5, one every 40 ms) into the window, so GTK and WebKit handle them as a mouse wheel.
- Xvfb has no GPU and WebKitGTK's rAF is not tied to a display there (it runs past 60 fps when the main thread is free), so absolute numbers are for comparing builds, not machines (README).

## Summary

| Journey | Engine | G1 frames | G1 | G2 motion | G2 | G3 scroll | G3 | G4 rest | G4 |
|---|---|---|---|---|---|---|---|---|---|
| J1 | chromium | p95 16.8 / max 366.6 ms, >20 ms: 3, over budget 3.8%, long 1 (max 336) (interactive at 840 ms) | **fail** | - | n/a |  | n/a |  | n/a |
| J1 | webkit-cpu | p95 42 / max 400 ms, >20 ms: 14, over budget 12.7%, long - (interactive at 980 ms) | **fail** | - | n/a |  | n/a |  | n/a |
| J1 | webkit | p95 373 / max 398 ms, >20 ms: 20, over budget 84.6%, long - (interactive at 1347 ms) | **fail** | - | n/a |  | n/a |  | n/a |
| J2 | chromium | p95 33.4 / max 66.6 ms, >20 ms: 23, over budget 12.9%, long 1 (max 62) | **fail** | steps min 0, jump max 156.7 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J2 | webkit-cpu | p95 61 / max 147 ms, >20 ms: 26, over budget 10.8%, long 16 (max 110) probe | **fail** | steps min 0, jump max 161.5 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J2 | webkit | p95 245 / max 252 ms, >20 ms: 36, over budget 100%, long 6 (max 104) probe | **fail** | steps min 0, jump max 1069 px, first change frame 1, snaps 10, late 0 | **fail** |  | n/a |  | n/a |
| J3 | chromium | p95 16.8 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 170 px, first change frame 1, snaps 6, late 0 | **fail** |  | n/a |  | n/a |
| J3 | webkit-cpu | p95 16 / max 36 ms, >20 ms: 3, over budget 0.9%, long 0 probe | **fail** | steps min 0, jump max 170 px, first change frame 1, snaps 6, late 0 | **fail** |  | n/a |  | n/a |
| J3 | webkit | p95 78 / max 106 ms, >20 ms: 56, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 170 px, first change frame 1, snaps 6, late 0 | **fail** |  | n/a |  | n/a |
| J4 | chromium | p95 16.8 / max 33.4 ms, >20 ms: 1, over budget 0.4%, long 0 | **fail** | nothing moved | n/a | 97.2% of frames moved, max/median step 1.93 (81/42 px) | pass |  | n/a |
| J4 | webkit-cpu | p95 48 / max 81 ms, >20 ms: 71, over budget 34.4%, long 2 (max 79) probe | **fail** | nothing moved | n/a | 93.2% of frames moved, max/median step 8.6 (559/65 px) | **fail** |  | n/a |
| J4 | webkit | p95 389 / max 391 ms, >20 ms: 26, over budget 100%, long 1 (max 62) probe | **fail** | nothing moved | n/a | 100% of frames moved, max/median step 4.28 (876/206 px) | **fail** |  | n/a |
| J5 | chromium | p95 16.8 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 3, jump max 66 px, first change frame 6, snaps 0, late 1 | **fail** |  | n/a |  | n/a |
| J5 | webkit-cpu | p95 15 / max 38 ms, >20 ms: 12, over budget 0.9%, long 0 probe | **fail** | steps min 3, jump max 66 px, first change frame 4, snaps 0, late 1 | **fail** |  | n/a |  | n/a |
| J5 | webkit | p95 76 / max 138 ms, >20 ms: 142, over budget 100%, long 0 probe | **fail** | steps min 3, jump max 66 px, first change frame 2, snaps 0, late 1 | **fail** |  | n/a |  | n/a |
| J6 | chromium | p95 16.8 / max 66.5 ms, >20 ms: 8, over budget 2.9%, long 1 (max 70) | **fail** | steps min 0, jump max 178 px, first change frame 1, snaps 6, late 1 | **fail** |  | n/a |  | n/a |
| J6 | webkit-cpu | p95 45 / max 61 ms, >20 ms: 40, over budget 8.3%, long 2 (max 69) probe | **fail** | steps min 0, jump max 251.8 px, first change frame 1, snaps 6, late 1 | **fail** |  | n/a |  | n/a |
| J6 | webkit | p95 141 / max 167 ms, >20 ms: 45, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 333 px, first change frame 1, snaps 7, late 0 | **fail** |  | n/a |  | n/a |
| J7 | chromium | p95 16.8 / max 33.4 ms, >20 ms: 2, over budget 0.8%, long 0 | **fail** | steps min 0, jump max 106 px, first change frame 1, snaps 4, late 2 | **fail** |  | n/a |  | n/a |
| J7 | webkit-cpu | p95 51 / max 68 ms, >20 ms: 32, over budget 9.1%, long 5 (max 78) probe | **fail** | steps min 0, jump max 149.9 px, first change frame 1, snaps 5, late 0 | **fail** |  | n/a |  | n/a |
| J7 | webkit | p95 180 / max 286 ms, >20 ms: 46, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 173 px, first change frame 1, snaps 5, late 0 | **fail** |  | n/a |  | n/a |
| J8 | chromium | p95 16.8 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 700 px, first change frame 1, snaps 2, late 0 | **fail** | 95.9% of frames moved, max/median step 1.52 (64/42 px) | pass |  | n/a |
| J8 | webkit-cpu | p95 48 / max 91 ms, >20 ms: 119, over budget 11%, long 12 (max 114) probe | **fail** | steps min 0, jump max 700 px, first change frame 1, snaps 2, late 0 | **fail** | 85% of frames moved, max/median step 13.86 (707/51 px) | **fail** |  | n/a |
| J8 | webkit | p95 144 / max 222 ms, >20 ms: 130, over budget 100%, long 2 (max 118) probe | **fail** | steps min 0, jump max 700 px, first change frame 1, snaps 2, late 0 | **fail** | 100% of frames moved, max/median step 1.38 (317/229 px) | pass |  | n/a |
| J9 | chromium | p95 16.8 / max 33.4 ms, >20 ms: 3, over budget 0.7%, long 0 | **fail** | steps min 0, jump max 520 px, first change frame 31, snaps 1, late 0 | **fail** |  | n/a |  | n/a |
| J9 | webkit-cpu | p95 15 / max 122 ms, >20 ms: 31, over budget 3.6%, long 3 (max 125) probe | **fail** | steps min 0, jump max 520 px, first change frame 68, snaps 1, late 2 | **fail** |  | n/a |  | n/a |
| J9 | webkit | p95 126 / max 210 ms, >20 ms: 113, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 520 px, first change frame 10, snaps 1, late 0 | **fail** |  | n/a |  | n/a |
| J10 | chromium | p95 16.7 / max 33.3 ms, >20 ms: 1, over budget 0.2%, long 0 | **fail** | steps min 0, jump max 460 px, first change frame 5, snaps 3, late 1 | **fail** |  | n/a |  | n/a |
| J10 | webkit-cpu | p95 21 / max 63 ms, >20 ms: 50, over budget 9.1%, long 4 (max 79) probe | **fail** | steps min 0, jump max 460 px, first change frame 8, snaps 3, late 1 | **fail** |  | n/a |  | n/a |
| J10 | webkit | p95 133 / max 332 ms, >20 ms: 108, over budget 100%, long 2 (max 76) probe | **fail** | steps min 0, jump max 460 px, first change frame 2, snaps 3, late 1 | **fail** |  | n/a |  | n/a |
| J11 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 360 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J11 | webkit-cpu | p95 19 / max 40 ms, >20 ms: 16, over budget 6.6%, long 0 probe | **fail** | steps min 0, jump max 360 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J11 | webkit | p95 73 / max 89 ms, >20 ms: 82, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 360 px, first change frame 1, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J12 | chromium | p95 16.7 / max 116.7 ms, >20 ms: 2, over budget 0.8%, long 1 (max 111) | **fail** | steps min 0, jump max 640 px, first change frame 13, snaps 2, late 0 | **fail** |  | n/a |  | n/a |
| J12 | webkit-cpu | p95 18 / max 204 ms, >20 ms: 18, over budget 5.2%, long 4 (max 358) probe | **fail** | steps min 0, jump max 640 px, first change frame 13, snaps 4, late 0 | **fail** |  | n/a |  | n/a |
| J12 | webkit | p95 246 / max 628 ms, >20 ms: 45, over budget 100%, long 4 (max 267) probe | **fail** | steps min 0, jump max 1125 px, first change frame 3, snaps 5, late 0 | **fail** |  | n/a |  | n/a |
| J13 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 0, jump max 640 px, first change frame 1, snaps 1, late 0 | **fail** | 75% of frames moved, max/median step 1.05 (43/41 px) | **fail** |  | n/a |
| J13 | webkit-cpu | p95 25 / max 97 ms, >20 ms: 39, over budget 5.4%, long 4 (max 176) probe | **fail** | steps min 0, jump max 640 px, first change frame 1, snaps 1, late 0 | **fail** | 77.5% of frames moved, max/median step 8 (56/7 px) | **fail** |  | n/a |
| J13 | webkit | p95 118 / max 189 ms, >20 ms: 71, over budget 100%, long 0 probe | **fail** | steps min 0, jump max 640 px, first change frame 1, snaps 1, late 0 | **fail** | 100% of frames moved, max/median step 1.85 (141/74 px) | pass |  | n/a |
| J14 | chromium | p95 16.8 / max 33.4 ms, >20 ms: 9, over budget 4%, long 0 | **fail** | steps min 0, jump max 240 px, first change frame 2, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J14 | webkit-cpu | p95 38 / max 66 ms, >20 ms: 49, over budget 16%, long 21 (max 94) probe | **fail** | steps min 0, jump max 240 px, first change frame 7, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J14 | webkit | p95 251 / max 255 ms, >20 ms: 40, over budget 100%, long 5 (max 91) probe | **fail** | steps min 0, jump max 240 px, first change frame 2, snaps 8, late 0 | **fail** |  | n/a |  | n/a |
| J15 | chromium | p95 16.7 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | nothing moved | n/a |  | n/a | everything but the orbs: rAF 0, timers 10, infinite animations 0; the orbs on the page: rAF 0, timers 0 (10 s, 33 orbs in view) | **fail** |
| J15 | webkit-cpu | p95 16 / max 31 ms, >20 ms: 2, over budget 0.1%, long 0 probe | **fail** | nothing moved | n/a |  | n/a | everything but the orbs: rAF 0, timers 10, infinite animations 0; the orbs on the page: rAF 0, timers 0 (10 s, 33 orbs in view) | **fail** |
| J15 | webkit | p95 72 / max 84 ms, >20 ms: 929, over budget 100%, long 0 probe | **fail** | nothing moved | n/a |  | n/a | everything but the orbs: rAF 0, timers 10, infinite animations 0; the orbs on the page: rAF 0, timers 0 (10 s, 33 orbs in view) | **fail** |
| J16 | chromium | p95 16.8 / max 16.8 ms, >20 ms: 0, over budget 0%, long 0 | pass | steps min 1, jump max 84 px, first change frame 6, snaps 0, late 2 | **fail** |  | n/a |  | n/a |
| J16 | webkit-cpu | p95 17 / max 52 ms, >20 ms: 39, over budget 4.3%, long 2 (max 52) probe | **fail** | steps min 1, jump max 84 px, first change frame 4, snaps 0, late 2 | **fail** |  | n/a |  | n/a |
| J16 | webkit | p95 87 / max 131 ms, >20 ms: 135, over budget 100%, long 0 probe | **fail** | steps min 1, jump max 84 px, first change frame 2, snaps 0, late 2 | **fail** |  | n/a |  | n/a |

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
- J15 60 s at rest with six bots in view (a room of six; G4 counted over the last 10 s).
- J16 a room with six bots replying (two messages).

## G2 detail: what snapped and what moved late

**J2**
- chromium: snapped: to Bots: pill (157 px); to Bots: dock (null px); to Sessions: pill (157 px); to Sessions: dock (null px)
- webkit-cpu: snapped: to Bots: pill (162 px); to Bots: dock (null px); to Sessions: pill (162 px); to Sessions: dock (null px)
- webkit: snapped: to Bots: viewS (null px); to Bots: pill (162 px); to Bots: dock (null px); to Bots: ssCol (null px); to Sessions: pill (162 px); to Sessions: dock (null px)
- first input in Chromium ("to Bots"), per mover (class, steps, largest jump px, first frame): listS animated 5/4/1, listB animated 4/2.2/1, viewS animated 4/5.2/3, viewB animated 4/5.1/1, pill snapped 0/156.7/1, dock snapped 0/72/1, col animated 4/5.1/1, ssCol animated 4/5.2/3

**J3**
- chromium: snapped: open atlas: col (170 px); open atlas: pill (4 px); open iris: col (26 px); open iris: pill (13 px); open moss: col (32 px); open moss: pill (17 px)
- webkit-cpu: snapped: open atlas: col (170 px); open atlas: pill (3 px); open iris: col (26 px); open iris: pill (12 px); open moss: col (32 px); open moss: pill (16 px)
- webkit: snapped: open atlas: col (170 px); open atlas: pill (3 px); open iris: col (26 px); open iris: pill (12 px); open moss: col (32 px); open moss: pill (16 px)
- first input in Chromium ("open atlas"), per mover (class, steps, largest jump px, first frame): col snapped 0/170/1, pill snapped 0/4.3/1

**J4**
- chromium: no mover changed after: wheel up, wheel down
- webkit-cpu: no mover changed after: wheel up, wheel down
- webkit: no mover changed after: wheel up, wheel down
- first input in Chromium ("wheel up"), per mover (class, steps, largest jump px, first frame): 

**J5**
- chromium: moved again after settling: send: col x4
- webkit-cpu: moved again after settling: send: col x4
- webkit: moved again after settling: send: col x4
- first input in Chromium ("send"), per mover (class, steps, largest jump px, first frame): col animated 3/66/6

**J6**
- chromium: snapped: open panel: pill (178 px); open panel: notice (178 px); close panel: pill (178 px); close panel: notice (178 px). moved again after settling: close panel: notice x2
- webkit-cpu: snapped: open panel: pill (178 px); open panel: notice (178 px); close panel: pill (178 px); close panel: notice (178 px). moved again after settling: close panel: notice x2
- webkit: snapped: open panel: pill (178 px); open panel: notice (178 px); close panel: pill (178 px); close panel: notice (178 px)
- first input in Chromium ("open panel"), per mover (class, steps, largest jump px, first frame): pill snapped 0/178/1, col animated 13/42.3/3, composer animated 14/120/1, right animated 14/84.7/3, notice snapped 0/178/1

**J7**
- chromium: snapped: to rail: pill (106 px); open: pill (106 px). moved again after settling: to rail: rail x2
- webkit-cpu: snapped: to rail: pill (106 px); open: pill (106 px); to rail: listS (0 px)
- webkit: snapped: to rail: pill (106 px); to rail: listS (0 px); open: pill (106 px)
- first input in Chromium ("to rail"), per mover (class, steps, largest jump px, first frame): side animated 13/50.1/3, rail animated 11/0/1, ssCol animated 12/25.1/3, ssComposer animated 12/25.1/3, dock animated 12/25.1/3, pill snapped 0/106/2, listS animated 2/0/3

**J8**
- chromium: snapped: close: dialog (null px); close: page (null px). no mover changed after: page general, page sessions, page bots, wheel down, wheel up, page models, page connectors, page appearance, page keys
- webkit-cpu: snapped: close: dialog (null px); close: page (null px). no mover changed after: page general, page sessions, page bots, wheel down, wheel up, page models, page connectors, page appearance, page keys
- webkit: snapped: close: dialog (null px); close: page (null px). no mover changed after: page general, page sessions, page bots, wheel down, wheel up, page models, page connectors, page appearance, page keys
- first input in Chromium ("open"), per mover (class, steps, largest jump px, first frame): dialog animated 9/6.1/1, page animated 9/4.7/1

**J9**
- chromium: snapped: palette out: palette (null px)
- webkit-cpu: snapped: palette out: palette (null px). moved again after settling: menu out: menu x2; composer menu out: menu x2
- webkit: snapped: palette out: palette (null px)
- first input in Chromium ("tip in"), per mover (class, steps, largest jump px, first frame): tip animated 4/1.5/31

**J10**
- chromium: snapped: create: dialog (null px); create: col (78 px); create: pill (21 px). moved again after settling: first message: col x3. no mover changed after: name
- webkit-cpu: snapped: create: dialog (null px); create: col (78 px); create: pill (21 px). moved again after settling: first message: col x3. no mover changed after: name
- webkit: snapped: create: dialog (null px); create: col (78 px); create: pill (21 px). moved again after settling: first message: col x3. no mover changed after: name
- first input in Chromium ("new menu"), per mover (class, steps, largest jump px, first frame): menu animated 4/2.7/1

**J11**
- chromium: snapped: open card: dock (168 px); close card: dock (168 px); close card: ssComposer (0 px); expand: dock (360 px); normal: dock (360 px); normal: ssComposer (0 px); minimise: dock (156 px); restore: dock (156 px)
- webkit-cpu: snapped: open card: dock (168 px); close card: dock (168 px); close card: ssComposer (0 px); expand: dock (360 px); normal: dock (360 px); normal: ssComposer (0 px); minimise: dock (166 px); restore: dock (166 px)
- webkit: snapped: open card: dock (168 px); close card: dock (168 px); close card: ssComposer (0 px); expand: dock (360 px); normal: dock (360 px); normal: ssComposer (0 px); minimise: dock (166 px); restore: dock (166 px)
- first input in Chromium ("open card"), per mover (class, steps, largest jump px, first frame): dock snapped 0/168/1, ssComposer animated 5/0/3

**J12**
- chromium: snapped: use: pill (null px); use: side (null px). no mover changed after: start
- webkit-cpu: snapped: use: pill (null px); use: ssCol (null px); use: side (null px); use: dock (null px). no mover changed after: start
- webkit: snapped: use: setup (null px); use: pill (null px); use: ssCol (null px); use: side (null px); use: dock (null px). no mover changed after: start
- first input in Chromium ("start"), per mover (class, steps, largest jump px, first frame): 

**J13**
- chromium: snapped: close: dialog (null px). no mover changed after: wheel down, wheel up, open item, back
- webkit-cpu: snapped: close: dialog (null px). no mover changed after: wheel down, wheel up, open item, back
- webkit: snapped: close: dialog (null px). no mover changed after: wheel down, wheel up, open item, back
- first input in Chromium ("open"), per mover (class, steps, largest jump px, first frame): dialog animated 9/6/1

**J14**
- chromium: snapped: restore down: pill (240 px); restore down: ssCol (240 px); restore down: ssComposer (240 px); restore down: dock (240 px); maximise: pill (240 px); maximise: ssCol (240 px); maximise: ssComposer (240 px); maximise: dock (240 px)
- webkit-cpu: snapped: restore down: pill (240 px); restore down: ssCol (240 px); restore down: ssComposer (240 px); restore down: dock (240 px); maximise: pill (240 px); maximise: ssCol (240 px); maximise: ssComposer (240 px); maximise: dock (240 px)
- webkit: snapped: restore down: pill (240 px); restore down: ssCol (240 px); restore down: ssComposer (240 px); restore down: dock (240 px); maximise: pill (240 px); maximise: ssCol (240 px); maximise: ssComposer (240 px); maximise: dock (240 px)
- first input in Chromium ("drag narrower"), per mover (class, steps, largest jump px, first frame): pill animated 23/16/3, ssCol animated 29/8/2, ssComposer animated 29/8/2, dock animated 23/16/3

**J16**
- chromium: moved again after settling: send: col x7; send @kai: col x2
- webkit-cpu: moved again after settling: send: col x7; send @kai: col x2
- webkit: moved again after settling: send: col x7; send @kai: col x2
- first input in Chromium ("send"), per mover (class, steps, largest jump px, first frame): col animated 6/73/6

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
| `button.k7-reset.k7-seg__item` | `background-color` | transition | J2 | chromium, webkit-cpu, webkit |
| `button.k7-reset.k7-seg__item` | `color` | transition | J2 | chromium, webkit-cpu, webkit |
| `section#hx-view-session.hx-view.ss-view` | `--hx-shift` | transition | J2 | chromium, webkit-cpu, webkit |
| `section#hx-view-session.hx-view.ss-view` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `div.ss-col` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `div.ss-composer` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `section.bt-room` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `div.bt-scroll.ui-scroll` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `div.bt-composer-zone` | `--hx-dock-space` | transition | J2 | chromium, webkit-cpu, webkit |
| `section#hx-view-bots.hx-view.bt-view` | `--hx-shift` | transition | J2 | chromium, webkit-cpu, webkit |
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

- chromium: rAF 0, timeouts 0, interval ticks 10, infinite animations 0; by source: `interval src/data/mock-provider.ts:442 every 1000` 10.
- webkit-cpu: rAF 0, timeouts 0, interval ticks 10, infinite animations 0; by source: `interval src/data/mock-provider.ts:442 every 1000` 10.
- webkit: rAF 0, timeouts 0, interval ticks 10, infinite animations 0; by source: `interval src/data/mock-provider.ts:442 every 1000` 10.

G4 is judged on everything but the ambient orbs' drift, the one exemption at rest (owner, 4 December: the worker, alternate frames, paused when hidden or off-screen). A source counts as the orbs' when its source-mapped file names an orb (`components/orb-*`, `vendor/orb-avatar`). The drift's own cost, over the same 10 s: the worker is wrapped by the harness (its draw calls and its timer and rAF callbacks timed inside it), and the main thread's busy time comes from the busy probe in the same window, with and without the orbs (`orbs-static` holds every orb still).

| Engine | Orbs | Worker frames/s that drew | Canvases repainted/s | Worker script ms/s | Posts to the worker | Main thread busy ms/s | Same with orbs-static | Main-thread long tasks |
|---|---|---|---|---|---|---|---|---|
| chromium | worker | 60.3 | 851.7 | 168.1 | 0 | 55.7 | 49 | 0 |
| webkit-cpu | worker | 66.4 | 953.1 | 247.1 | 0 | 266.1 | 209.8 | 0 |
| webkit | worker | 67 | 915.2 | 347.4 | 0 | 625.9 | 212.5 | 0 |

## Frame strips

One JPEG per journey with visible motion and engine, from the first input marked for it: Chromium, CDP screencast frames (a frame only when the screen changed) from 40 ms before the input; WebKitGTK, ffmpeg x11grab at 30 fps, every second frame from the input (about 66 ms apart, 800 ms). Offsets are from the input; the grab's clock is quantised to its 33 ms frames.

- chromium: [j2](strips/chromium/j2.jpg), [j3](strips/chromium/j3.jpg), [j4](strips/chromium/j4.jpg), [j5](strips/chromium/j5.jpg), [j6](strips/chromium/j6.jpg), [j7](strips/chromium/j7.jpg), [j8](strips/chromium/j8.jpg), [j9](strips/chromium/j9.jpg), [j10](strips/chromium/j10.jpg), [j11](strips/chromium/j11.jpg), [j12](strips/chromium/j12.jpg), [j13](strips/chromium/j13.jpg), [j14](strips/chromium/j14.jpg), [j16](strips/chromium/j16.jpg)
- webkit-cpu: [j2](strips/webkit-cpu/j2.jpg), [j3](strips/webkit-cpu/j3.jpg), [j4](strips/webkit-cpu/j4.jpg), [j5](strips/webkit-cpu/j5.jpg), [j6](strips/webkit-cpu/j6.jpg), [j7](strips/webkit-cpu/j7.jpg), [j8](strips/webkit-cpu/j8.jpg), [j9](strips/webkit-cpu/j9.jpg), [j10](strips/webkit-cpu/j10.jpg), [j11](strips/webkit-cpu/j11.jpg), [j12](strips/webkit-cpu/j12.jpg), [j13](strips/webkit-cpu/j13.jpg), [j14](strips/webkit-cpu/j14.jpg), [j16](strips/webkit-cpu/j16.jpg)
- webkit: [j2](strips/webkit/j2.jpg), [j3](strips/webkit/j3.jpg), [j4](strips/webkit/j4.jpg), [j5](strips/webkit/j5.jpg), [j6](strips/webkit/j6.jpg), [j7](strips/webkit/j7.jpg), [j8](strips/webkit/j8.jpg), [j9](strips/webkit/j9.jpg), [j10](strips/webkit/j10.jpg), [j11](strips/webkit/j11.jpg), [j12](strips/webkit/j12.jpg), [j13](strips/webkit/j13.jpg), [j14](strips/webkit/j14.jpg), [j16](strips/webkit/j16.jpg)

## Suspects ranked (webkit-cpu, J6 and J8, one cause off at a time)

Timing runs, median of 3. Variants (`variants.mjs`): `no-mask` (every mask off), `no-squircle-clip` (the squircle clip-paths off), `orbs-static` (every orb still), `no-resnap` (the squircle re-snap pass never runs), `no-sb-alpha` (`--sb-a` held at one value, so its inherited transition never runs).

| Journey | Variant | p50 | p95 | max | >20 ms | over budget | fps | G3 moved | G3 max/median | p95 vs baseline |
|---|---|---|---|---|---|---|---|---|---|---|
| J6 | baseline | 8 | 45 | 58 | 42 | 9% | 95.3 | - | - |  |
| J6 | no-mask | 8 | 44 | 69 | 39 | 8.3% | 97.8 | - | - | -1.0 ms |
| J6 | no-squircle-clip | 8 | 44 | 62 | 40 | 8.7% | 98.5 | - | - | -1.0 ms |
| J6 | orbs-static | 16 | 41 | 53 | 37 | 15.9% | 51.5 | - | - | -4.0 ms |
| J6 | no-resnap | 7 | 41 | 62 | 39 | 8.5% | 102.2 | - | - | -4.0 ms |
| J6 | no-sb-alpha | 7 | 40 | 61 | 42 | 9% | 101.5 | - | - | -5.0 ms |
| J8 | baseline | 8 | 49 | 110 | 124 | 11.7% | 82.4 | 85.7% | 14.45 |  |
| J8 | no-mask | 9 | 39 | 62 | 136 | 12.6% | 88.1 | 87.6% | 13.2 | -10.0 ms |
| J8 | no-squircle-clip | 8 | 48 | 94 | 121 | 11.3% | 84.4 | 84.6% | 14.49 | -1.0 ms |
| J8 | orbs-static | 16 | 26 | 61 | 164 | 24% | 54.8 | 95.3% | 11.5 | -23.0 ms |
| J8 | no-resnap | 9 | 45 | 93 | 126 | 11.9% | 83.1 | 84.9% | 15.87 | -4.0 ms |
| J8 | no-sb-alpha | 8 | 46 | 104 | 124 | 11.5% | 84.5 | 82.7% | 15.86 | -3.0 ms |

<!-- notes -->
## Notes

### What could not be driven as written
Every journey ran in every engine. Where it is not quite what a person does:
- J4: the 60 messages are 30 `sessions.send` calls into a session (30 of yours, 30 stopped agent turns), then the session is opened from the sidebar. J4 has no mover in G2, because the conversation moving with the scroll is the scroll itself (G3).
- J9: the popover is opened with `__hx.popover` on the title pill, because the mock has no hover card on screen. The tooltip's first change is 31 to 68 frames after the hover. That is the tooltip's delay, and it is counted against G2 like everything else.
- J11: driven through `__hx.dock`, as the existing dock scenarios are. The v7 dock has no pages (no `goPage`), so no page is switched. Minimise is `setMode('compact')`.
- J12: `?firstrun=welcome`, the e2e build's first run over a scripted host.
- J14: maximise and restore are one-step resizes, because Xvfb has no window manager.
- J15 and J16: the room of six is made with `groups.create` and opened from the sidebar.
- R10 ran in Chromium only.

### Readings worth knowing (as measured, nothing fixed)
- J6 reproduces the audit (section A) in all three engines:
  - The title pill and the notice jump 178 px in one frame.
  - The composer's box changes by 120 px in the click frame.
  - The column and the pane start moving in the second frame after the click (Chromium: the third sample), which is the rAF hop.
  - Their intermediate positions: 13 to 14 in Chromium, 4 to 5 in webkit-cpu, 1 to 2 in webkit.
  - In the webkit-cpu strip, the pane's area stays empty until about +182 ms, then the whole panel appears in one frame. The owner's recording shows a 170 ms blank.
- In the webkit-cpu J6 strip, the panel is gone again in the grabbed frames at +249, +449 and +649 ms, after it had appeared. This is either the CPU renderer presenting partial damage (the audit's "header buttons vanish") or a race in the x11grab capture. It is not established.
- J8: at 1800x1125, Settings > General does not overflow. Only Bots (338 px) and Keyboard (3310 px) scroll.
  - On webkit-cpu, the scroll position moved on 85% of frames, and the largest step was 13.9 times the median (707 px against 51 px). That is the stall-then-jump of the owner's recording.
  - Chromium passes G3 (95.9%, 1.52 times).
  - webkit (llvmpipe) "passes" G3 only because it runs at a few frames per second, so every frame moves (median step 229 px).
- Suspects on J8 (webkit-cpu, p95 against baseline):
  - `orbs-static` -23 ms, `no-mask` -10 ms, `no-resnap` -4 ms, `no-sb-alpha` -3 ms, `no-squircle-clip` -1 ms.
  - On J6 every variant is within -1 to -5 ms of 45 ms.
  - Read p95 and max across variants, not the ">20 ms" count or "over budget": under Xvfb, WebKitGTK's rAF rate follows the load. With every orb still it ran at 51 to 55 fps; with the orbs live, at 82 to 102. So the frame counts behind those two columns differ.
- J15 (G4): nothing on the main thread schedules frames at rest. No rAF, no infinite animation, and the orbs' page side posts nothing to the worker.
  - The one timer is the mock provider's 1 s run clock (`src/data/mock-provider.ts:442`). That is mock code. Whether the live provider has an equivalent is not measured here.
  - The drift itself, measured in the worker:
    - frames that drew: about 60 per second in Chromium, about 66 in WebKitGTK;
    - canvases repainted: 850 to 950 per second;
    - worker script: 168 ms/s in Chromium, 247 ms/s in webkit-cpu, 347 ms/s in webkit.
  - Main-thread busy time at rest, in ms/s, with the orbs drifting and then with them still:

    | Engine | Orbs drifting | Orbs still | Difference |
    |---|---|---|---|
    | Chromium | 56 | 49 | 7 |
    | webkit-cpu | 266 | 210 | 56 |
    | webkit | 626 | 213 | 413 |

  - With the orbs still, the main thread is still not idle. The busy probe does not say why.
- R5: the only masked scroller found in any scan is the Settings page (`mask-image`, bottom fade only). The `.ui-scroll` edge masks are applied only while their `data-more-*` flags are set, and none was set at a scan point. So R5 here is a lower bound; a scan during scrolling would be needed.
- R1: the shimmer animates `background-position`. The shell's layout lengths travel as transitions of registered custom properties (`--hx-col-left`, `--hx-center-x`, `--hx-right-vw`, `--hx-side-w`, `--hx-view-*`, `--hx-dock-space`, `--hx-shift`). Also seen: `--sb-a`, `box-shadow` on the composer box, and colour transitions on rows and buttons.

### The harness itself
- It did not run in this tree before this change. The boot wait looked for `#hx-dock .dk-row`, which the v7 dock no longer has (it is `.k7-dock__row`), so every run timed out at boot. Fixed. `dock-keys` used `.dk-bot`; it now uses `.k7-dock__orb`.
- `P.reset` called `dock.goPage`, which the v7 dock no longer has. It is now guarded. `dock-pages`, `dock-pages-load` and `dock-pages-stall` still call `goPage` and will fail. `dock-morph` asks for `minimal`, which the v7 dock treats as `normal`. Those scenarios were left as they are; they need a rewrite for the v7 dock.
- WebKitGTK accepts `PerformanceObserver.observe({type: 'longtask'})` without throwing and never reports one. The journeys check `supportedEntryTypes`. On WebKitGTK, long tasks come from the busy probe in a run of its own.
- J15's G4 numbers come from their own runs (`journeys-j15-<engine>.json`, baseline and `orbs-static`, median of 3), in which the harness wraps the orb worker. The wrapper is a blob module that imports the real one, with the asset base pointed back at the real URL. The first version used a top-level await and lost the worker's first message, so the orbs fell back to the main thread; it now uses static imports. Every other number, J15's frame times included, comes from runs without the wrapper.
- J8's sample pass was re-run for Chromium and webkit-cpu after the R5 scan was changed to keep "overflows" from every scan. Same build; see `notes` in those JSON files.
- webkit (GL on llvmpipe, software at 3600x2250) runs at roughly 5 to 15 fps, so it fails G1 everywhere. Its numbers are for comparing builds only.
