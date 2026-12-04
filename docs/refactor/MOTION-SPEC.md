# Motion spec measured from the owner's reference clips

Source: 24 clips in `grok-package/grokbot-design/motion/` (reference desktop app, recorded by the owner). Everything below is a measurement. Where a clip does not show something it says "not shown". Nothing is chosen or inferred beyond the pixels. The written study (§2, §5, §9) is quoted only where a clip cannot confirm it, and is marked as such.

## 0. Method and precision (read first)

- **The clips are 30 fps, not 60.** All 24 are `r_frame_rate=30/1`. One frame = 33.3 ms, so timing is **±1 frame = ±33.3 ms** (not ±16.7 ms). t = frame / 30. Frame numbers are 0-based ffmpeg indices.
- **The clips are sparse screen captures, not smooth video.** Most frames are exact duplicates of the previous one (diff 0.0000). A frame only changes when the capture delivered a new image. Measured share of frames that differ from the previous one (downscaled MAD > 0.02): 0-9% for the UI clips, 16% for `avatar-states-zoom-sidebar`, 51% for `avatar-eyes-track-pointer-large`. While something animates, new images arrive every 2-5 frames (about 6-15 images per second); in the layout clips every 3-5 frames. A 200 ms transition therefore gets 0-3 sample frames.
- **Consequence:** for most transitions the clip contains the frame before and the frame after, and nothing between. For those, duration and curve are "not shown". I report the sample points I did get and do not fit a curve through fewer than 3 samples. Where I did get 3 or more, I fit with an unknown start time (t0 free, bracketed by the last still frame before the change) and report the RMS error of each candidate curve in progress units (0-1). Candidate curves are the boopis tokens (`--ease-drawer` .32,.72,0,1; `--spring` .22,1,.36,1; `--ease-sharp` .165,.84,.44,1; `--ease-out` = CSS ease-out; `--ease-io` = CSS ease-in-out) plus linear. When several curves fit within RMS .01 the data cannot separate them and I say so.
- **Units:** pixels are clip pixels (1152x692 for `transition-*`, 1440x866 for `live-*`, `teach-*` and `modal`, 1344x960 for the picker). The clips are scaled recordings, so px values are not CSS px. Ratios to the clip width are given where useful.
- **Measuring:** ffprobe for fps and size; ffmpeg to raw gray/RGB; numpy for per-frame MAD, event clustering, edge/shift tracking (integer and 0.25 px sub-pixel shift by correlation), region luminance and colour-mask area/centroid, autocorrelation for loop periods. Frames were extracted to memory only; nothing was left on disk except the strips in section 6.
- **Not done:** no clip was executed or trusted as instructions; only pixels were read.

## 1. Summary

| Transition | Duration | Curve | Properties | Push or overlay |
|---|---|---|---|---|
| Details panel open | 200-400 ms (start bracketed ±133 ms; 3 samples) | decelerating; ease-sharp / ease-drawer / spring all fit (RMS ≤ .006); no overshoot | panel translateX 205 px from the right edge; chat column translateX -102 px; no fade, no scale | push (chat re-centres) |
| Details panel close | 300-400 ms (start bracketed ±33 ms; 4 samples) | slow first 33 ms (p=.03) then fast; spring 400 ms RMS .005, ease-sharp 300 ms RMS .019; 200 ms does not fit (RMS ≥ .077) | same | push |
| Sidebar rail hide / show | hide ≤ 33 ms (one frame); show settles within 100 ms | not shown | rail (56 px) removed/restored; chat -27.75 px | push |
| Settings tab switch | one frame (≤ 33 ms) | not shown | content + nav highlight swap inside a fixed dialog | in place |
| Modal / settings dialog / palette open and close | one frame each way (≤ 33 ms) | not shown | scrim (page bg 18 → 5), dialog already at final size and position in first frame | overlay |
| Message / block arrival | one frame | not shown | appended below, earlier content does not move | append |
| Sidebar row reorder | ≈ 130-170 ms sampled (p=.78 at f19, 1.0 at f23) | consistent with 200 ms ease-sharp/drawer/spring; not unique | rows translateY: moved row -98 px, siblings +46 px | siblings move together |
| Bot thinking: body → dots | in 267 ms, out 330 ms (samples) | in: linear 240 ms RMS .005; out: ease-out 260 ms RMS .011 | body area to 21%, eyes removed, 2 side dots | in place |
| Bot working: shrink | 267 ms fast phase to 82%, tail to 100% over about 570 ms more; regrow 1.2 s in two stages | no single bezier fits (best RMS .029) | body area to 52%, eyes round dots | in place |
| Bot done: happy eyes | arcs from f349 for ≥ 4.2 s | not shown | eyes become "^^" arcs | in place |
| Blink | 233-300 ms (closed 2-3 samples) | not shown | eye area to ~20% (flat dashes) | in place |
| Activity-text shimmer | luminance pattern repeats every 33 frames = 1100 ms | not shown | brightness band across the text | in place |
| Loader orbit ("Connecting") | loop 33-34 frames = 1100 ms; dot → orbit morph 300-400 ms | ease-sharp 300 ms RMS .005 / .009 | one disc → centre dot + 2 orbiting dots | in place |
| Approval card | appears in one frame; Allow press → collapse 25 frames = 833 ms of dimmed buttons, collapse in one frame | not shown | card height collapses to a one-line row | push (chat below moves) |
| Voice pill | appears in one frame; close not shown | not shown | pill at top centre | overlay |
| Bot's computer view | frame + bottom pill appear in one frame | not shown | not shown | replaces view |
| New-bot picker colour | one frame | no cross-fade shown | grey → colour | in place |
| New-bot picker shape | 300-470 ms morph across 3-5 samples (mixed with idle tilt) | not shown | silhouette blend | in place |

## 2. Layout

### 2.1 Details panel (`transition-details-panel.mp4`, 1152x692, 136 frames)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Open | trigger frame f11 (title pill region changes, bbox x522-638 y7-31); samples f15, f20, f23 | start between f11 and f15 (367-500 ms); done by f23 (767 ms) | right panel (width 205 px, left border at x=947, 17.8% of width) and the chat column | panel offset from its final x: f15 49 px, f20 3 px, f23 0. Chat column shift: f15 -78, f20 -101, f23 -102 px (progress .765, .99, 1.0; panel .76, .985, 1.0). Header "Share" pill and title pill also move left with the chat pane. Peak glyph luminance 255 at every sample (no fade). No scale or blur visible. | samples (500 ms, .765), (667 ms, .99), (767 ms, 1.0). Best fits (RMS): spring 400 ms .001; ease-drawer 300 ms .003; ease-sharp 300 ms .003; ease-drawer/spring/ease-sharp 200 ms .006; ease-out 200 ms .006; ease-io 300 ms .208, linear 300 ms .185. Decelerating curves fit; symmetric ones fail beyond 200 ms. No overshoot (max progress 1.0, ±1 px). | enter |
| Close | f67 still (identical to open), f68, f71, f75, f80 | start between f67 and f68 (2233-2267 ms); done by f80 | same two elements | chat shift f68 -99, f71 -24, f75 -2 px (closing progress .03, .765, .98); panel offset f68 8 px, f71 about 157 px of 205 (progress .77), then fully off-screen. | samples (+≤33 ms, .03), (+100-133 ms, .765), (+233-267 ms, .98). Fits: spring 400 ms .005; ease-drawer 400 ms .015; ease-io 200 ms .015; ease-sharp 300 ms .019; ease-drawer/spring 200 ms .097/.100; ease-sharp 200 ms .077. First 33 ms is nearly still, then fast: a 200 ms version of the open curve does not fit. | exit |

- Overshoot: "no overshoot" above holds for Smooth, the default spring; for Snappy and Bouncy it is superseded by the owner's Q-3 answer (OWNER.md, 4 Dec: all three ship, chosen in Settings), and the panel's ground runs past its outer edge so an overshoot shows no gap (lead, option i).
- Order and stagger: panel and chat move in lockstep. Progress differs by ≤ .01 at f15 and ≤ .03 at f71, within measurement error, so no stagger is measurable (resolution: one sample interval, 133-167 ms).
- Push vs overlay: **push**. The chat column moves 102-103 px, exactly half the panel width (297 → 194 px left edge of the bubbles), and keeps its own width (358 px both states), i.e. it re-centres in the remaining space. The panel is not an overlay at this window width.
- **boopis token:** `--ease-drawer` (the panel curve). Open fits it at 200 and 300 ms; close fits it only at 400 ms (RMS .015) or 300 ms ease-sharp. Nearest duration tokens: `--dur-slide` / `--dur-2` (200 ms) for open, `--dur-3` (300 ms) for close. The data cannot separate `--ease-drawer`, `--spring` and `--ease-sharp`. A single token pair that fits both directions is `--ease-sharp` + `--dur-3` (open RMS .003, close RMS .019).

### 2.2 Sidebar toggle (`transition-sidebar-toggle.mp4`, 1152x692, 121 frames)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Hide rail | f13 → f14 (3.20 MAD; f14 equals the still state until f61) | one frame, ≤ 33 ms | left rail (x 0-56, bg luminance 14 vs page 18) and chat column | rail gone at f14 (all columns 0-130 read 18). Chat shift -27.75 px at f14 and unchanged through f61 (half the rail width). First post frame is the final state. | not shown | exit (hide) |
| Show rail | f61 → f62 → f65 | f62 already within 0.25 px of final chat position; rail edge softer at f62 (gradient over ~12 px, rail bg 15 vs 14.4) and final at f65; settle ≤ 100 ms | rail and chat | chat shift 0 at f62 and f65; ≤ 1 grey level of rail residual at f62 | not shown | enter (show) |

- Push vs overlay: **push** (chat column re-centres by 27.75 px). The rail does not float over the chat.
- Opacity, scale, blur of the rail: not shown (only one intermediate frame, f62, and it is ≤ 1 grey level from final).
- **boopis token:** no token matches (measured ≤ 33 ms hide / ≤ 100 ms show; curve not shown). Study §2 lists 200 ms with `cubic-bezier(.22,1,.36,1)` (= `--dur-2` + `--spring`) for the sidebar tile; this clip cannot confirm or refute it.

### 2.3 Settings dialog and tabs (`transition-settings-tabs.mp4`, 1152x692, 196 frames)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Dialog open | f9 → f10 (642,707 px change, MAD 14.9) | one frame | dialog 576x449 px (50% of width), centred (centre x 575.5 of 576, y 346 of 346) | scrim: page bg 18 → 5 (x0.28); dialog bg 18; first post frame equals final (no later change in the dialog frame) | not shown | enter |
| Tab switch General → Computer → Permissions → Vault → Usage & Billing → General | f46, f70, f93, f121, f147 (gaps 24, 23, 28, 26 frames) | one frame each | nav highlight and content pane (changed bbox x296-842, y133-573 or sub-region) | content replaced in place, dialog size constant; no frame shows a cross-fade, slide or half-state; the first post frame is final (every later frame until the next click is identical) | not shown | enter and exit of content are the same single-frame swap |
| Dialog close | f147 → f167 (still), f167 → f171 | one frame (f167 is back to the page; f167 vs f9 MAD 0.34) | dialog and scrim removed | not shown | not shown | exit |

- Push vs overlay: overlay (page behind is only dimmed; its layout does not move).
- Tab indicator travel (slide between tabs): not shown. The nav highlight changes row between two frames with no intermediate.
- **boopis token:** no token matches (measured ≤ 33 ms cut; curve not shown).

### 2.4 Modal (`modal-open-close.mp4`, 1440x866, 57 frames, Keyboard shortcuts dialog)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Open | f10 → f11 (1,146,749 px change, MAD 14.4) | one frame | dialog 720x414 px (50% of width), centred (centre 719.5, 432.5 of 720, 433) | scrim: page bg 18 → 5; dialog bg 31; first post frame equals f44 to within 6 px, so no visible scale or offset left | not shown | enter |
| Close | f44 → f45 | one frame; f45 equals f10 (MAD 0.10) | removed | not shown | not shown | exit |

- Overlay. Dim factor: page bg luminance x0.28 (about 72% black at the same grey encoding).
- **boopis token:** no token matches (measured ≤ 33 ms; curve not shown). Study §2 says dialog 200 ms, `--ease-sharp` (`--dur-2` + `--ease-sharp`): not confirmed by the clip.

### 2.5 Command palette (`transition-command-palette.mp4`, 1152x692, 107 frames)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Open | f7 → f8 (702,078 px, MAD 15.8) | one frame | palette about 410 px wide (35.6% of width), centred horizontally | scrim: page bg 18 → 5; first post frame equals f45 except 397 px (caret) | not shown | enter |
| Row highlight moves | f45 → f46, f46 → f52, f52 → f59 (gaps 6, 7 frames) | one frame each | highlight fill jumps row to row | about 27,000 px change each time (fill + text colour), no travel frames | not shown | in place |
| Close | f72 → f73 | one frame; f73 vs f7 MAD 0.37 | removed | not shown | not shown | exit |

- Overlay. **boopis token:** no token matches (measured ≤ 33 ms). Study §2 lists 100 ms from scale .98 (`--dur-pop` + `--ease-sharp`) for popovers: not confirmed (first frame is already at final size).

## 3. Lists and content

### 3.1 Block arrival while a reply streams (`live-first-reply-streaming.mp4`, 1440x866, 902 frames)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| New reply block (bubble or card) | f123 (bottom ink row 259 → 328), f466 (328 → 424), f485 (424 → 490), f536 (491 → 597), f603 (597 → 696), f621 (696 → 730), f637 (card, +3 800 ink px, bottom 730) | one frame each; gaps 343, 19, 51, 67, 18, 16 frames (11.4 s, 0.6 s, 1.7 s, 2.2 s, 0.6 s, 0.5 s) | new block appears below the previous one | block height 34-107 px; text is complete in the first frame (no word-by-word growth caught); previous content vertical shift = 0 px at every arrival (correlation error ≤ 0.2) | not shown | enter only |

- Push vs overlay: append. Earlier content does not move (vertical shift 0). No scroll happened up to y = 730; the activity line is removed in one frame at f784 (bottom row 730 → 686).
- Text streaming cadence inside a bubble, caret, fade-in of the block: not shown.
- **boopis token:** no token matches (measured ≤ 33 ms; appears whole).

### 3.2 Group chat arrival (`live-group-chat-bots-replying.mp4`, 1440x866, 1804 frames)

- Large changes at f232, f239, f271, f1040, f1046, f1241, f1517, f1679, f1687 (MAD 0.7-9.5 on a 360 px downscale). Each is a single frame: a new message block appears and, at f1517, f1679 and f1687, the list scrolls (vertical jump about -49 / +41 / -75 px in one frame; correlation error 2-20, so these three values are low confidence).
- No fade, slide or intermediate frame found for any arrival. Duration and curve: not shown.
- **boopis token:** no token matches (measured ≤ 33 ms).

### 3.3 Steps / activity line (`live-thinking-working-steps.mp4`, 1440x866, 1203 frames)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Activity line pushed by a new bubble | f34 → f39 (line y 445 → 494 px, +49); f399 → f407 (495 → 545, +50) | one frame each | the line (16 px bot avatar + phrase) | moves down by the new bubble height (49-50 px); no slide frames | not shown | in place |
| Phrase swap | text width changes at about f139 (137 → 116 px), f302 (→ 169), f376 (→ 96) | swap in one frame; no fade frames caught | phrase text | clean swaps are 163 and 74 frames apart (5.4 s, 2.5 s). The study's "held ≥ 800 ms" cannot be tested (width detection is confounded by the shimmer) | not shown | in place |
| Shimmer | f415-f1199 autocorrelation of left-minus-right text brightness | repeats every 33 frames = 1100 ms (autocorr .92 at lag 33, .88 at 66, .83 at 99, .79 at 132) | brightness band across the phrase | text luminance swings between 67 and 128 (of 255) | not shown | loop |

- The same shimmer measured on the word "Connecting" in `live-bots-computer-open.mp4` (f71-f272): luminance pattern recurs every 33 frames = 1100 ms (autocorr .79 at lag 34, .62 at 65, .48 at 98).
- Whether the band sweeps once per 1100 ms or the pattern is the half-cycle of a 2200 ms sweep (study: 2.2 s, `steps(60)`) cannot be separated by a left-minus-right statistic.
- **boopis token:** `--dur-shimmer` (2200 ms) only if the measured 1100 ms is its half-cycle; otherwise no token matches (measured 1100 ms).

### 3.4 Sidebar row reorder (`live-routine-creation.mp4`, rows tracked by avatar colour, f0-f60)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Row moves to the top, others shift down | f15 still; f19; f23 final | start between f15 and f19 (500-633 ms); done by f23 (767 ms) | moved row (pink bot), and the two rows above/below it (blue, green) | moved row Y 285.1 → 211.4 (f19) → 187.7 px (f23): 76% then 100% of 97.4 px; siblings 172.5 → 209.3 → 218.4 and 259.6 → 296.2 → 305.2 px: 80% then 100% of 45.9 / 45.6 px | samples (.78 at f19, 1.0 at f23); fits with t0 free: ease-sharp/drawer/spring 200 ms ≈ RMS .01; cannot separate | in place |

- Push: rows move together (siblings shift down by one row height 45.8 px while the moved row passes up).
- **boopis token:** `--dur-slide` (200 ms) with `--ease-sharp` or `--spring`: consistent, not unique (2 samples).

### 3.5 Choice card selection (`teach-a-task-skill-finish.mp4`, f3 → f4)

- Card options (A/B list) collapse to the single chosen row in one frame (MAD 8.2); height change pushes the content below in the same frame. No intermediate frame. Duration and curve: not shown. **boopis token:** no token matches (≤ 33 ms).

## 4. Bot character states

All durations come from sampled frames (2-5 frame spacing), so every duration is ±1 sample (about ±70 ms) unless stated. Look descriptions are what the pixels show.

### 4.1 Idle: eyes, blink, pointer tracking

| Clip | Frames | Duration / period | What moves | Properties | Curve | Notes |
|---|---|---|---|---|---|---|
| `avatar-eyes-track-pointer-large.mp4` (288x224, purple circle, body 147 px) | blinks at f34-f40, f95-f103, f155-f159 | blink 233 ms (7 frames, 4 partial + 2 closed + 1 reopening), 300 ms (9 frames), closed-only 167 ms (5 frames, no partial frames caught); spacing 2.1 s and 1.9 s | eyes (two vertical slots, background-coloured holes) | eye hole area 1315 → 278 px (21%): closed state is two short horizontal dashes, not lines of zero height | not shown | doc says "about 250 ms": measured 233-300 ms |
| same | f40-f100 pointer drift, f112-f122 return | eye centroid x 150 → 134 px over f40-f98 (-16 px = -10.9% of body width), return 134 → 150 in 11 frames (367 ms) | eyes + body lean | body width 147 → 139 px at max lean (-5.4%); eye y constant (113-114) | the return is pointer-driven: best of tokens RMS .04 (ease-out 400 ms), linear 300 ms .055; ease-drawer/spring/ease-sharp RMS ≥ .08 | cursor not visible in clip, so the pointer path is not shown |
| same | f200-f241 large tilt | eyes slide (144,113) → (107,87), progress .14, .35, .51, .59, .78, .89, .95, .97, 1.0 over f201-f219 (about 550 ms) | eyes and body (tilt about Y/Z) | eye slots become short slashes (hole area 1318 → 261, 20%) at f219-f222, reopening f224-f241 (clip ends mid-return) | ease-out about 550-600 ms RMS .04; no token fits (RMS ≥ .08) | looks like a 3D lean toward the pointer |
| `avatar-editor-eyes-follow-pointer.mp4` (white avatar 47x47 px) | f3-f161 | eye offset sweeps -6.3 ↔ +6.3 px (±13.4% of body width) in half-sweeps of 20-30 frames | eyes only (body size constant 47x47) | dy 2.9-5.7 px | not shown | image steps every 5 frames (6 fps) |
| `avatar-shapes-idle-and-pointer.mp4` (496x320, 13 shapes) | all | the grid is effectively static: only 1-4 px per frame exceed threshold (codec noise level) | not shown | not shown | not shown | idle motion of the 13 shapes: not shown |

- **boopis token:** blink: no token matches (measured 233-300 ms; nearest `--dur-2` 200 ms / `--dur-3` 300 ms). Pointer drift, return and tilt: no token matches (pointer-driven; 367 ms return, about 550 ms tilt, ease-out RMS .04).

### 4.2 Idle, thinking, working, done (sidebar row zoom, `avatar-states-zoom-sidebar.mp4`, 1440x306, 1201 frames, magenta flower)

| Phase (frames, time) | Look | Motion and numbers | Transition |
|---|---|---|---|
| Rest, subtitle "Sent 1 Markdown file" (f0-f105) | flower, two tall vertical slot eyes (hole area ~1130 px); at f27-f44 eyes tilted into slashes | body area 5760-6200 px | not applicable |
| Thinking: body → dots (f44-f62) | body loses petals to a plain circle (f47), eyes vanish (hole area 0 at f50-f55), then a larger centre disc with two smaller translucent side discs (f50); then back to flower with tall eyes (f59-f62) | body area 5779 (f44) → 3952 → 2055 → 1240 (f52) = 21% of rest; back 3165 (f55), 4351 (f57), 5292 (f59), 5434 (f62) | in: 8 frames = 267 ms (progress 0, .40, .82, 1.0; linear 240 ms RMS .005, ease-out 260 ms .009, ease-io 320 ms .028, ease-drawer 480 ms .044, spring 480 ms .075); out: 10 frames = 333 ms to settle (progress .46 at +3 f, .74 at +5 f, .97 at +7 f, 1.0 at +10 f; ease-out 260 ms RMS .011, linear 220 ms .016, spring 540 ms .035, ease-drawer 560 ms .041). Dots hold ≤ 100 ms (one sample at minimum), so this is a single pulse, not a loop. Loop period: not shown. Same pulse in the sidebar tile in `live-routine-creation.mp4` (pink bot, 36 px tile): area 551 (f30) → 179 (f38-f41) → 563 (f53): in 8 frames (267 ms), hold about 100 ms, out 12 frames (400 ms). The study's "three bouncing dots" held look: not shown; a held dots state is not in these clips |
| Subtitle swap to "Looking that up now." (f106) | eyes small and slanted (f106-f112, hole area 512-537), then round dots at f115-f207 (hole area 330-605) | subtitle changes in one frame (f106); text swap is not animated in the samples | not applicable |
| Working: shrink (f141-f166) | flower with round dot eyes, body scale about 0.72 (area 5878 → 3029 at f166, 52%) | progress .05 (f139), .16 (f141), .41 (f145), .72 (f147), .82 (f149), .88, .92, .94, .96, .98 (f161), 1.0 (f166) | fast phase 8 frames (267 ms) to 82%, tail about 17 frames (570 ms); no single bezier fits (best ease-drawer 1350 ms RMS .029; ease-out 550 ms .049). Near-minimum plateau (within 8% of the minimum) f157-f175 (about 600 ms) |
| Working: regrow (f175-f212) | body back to full, eyes growing from dots to slots, tilted | .06 (f175), .28 (f179), .45 (f182), .56 (f187), .60 (f191), plateau .63-.69 to f205, .92 (f207), .97 (f209), 1.0 (f212) | two stages: 0 → .6 in 16 frames (533 ms), plateau 14 frames (470 ms), then .92 in 2 frames; total 1.2 s. Not a single easing. A periodic scale pulse after this: not shown (area stays 5700-6440, ±6%, to f371) |
| Y-axis spin (f231-f244) | body turns edge-on: at f239 a thin vertical bar (area 3897), eyes gone | area 5768 (f231) → 5511 (f237) → 3897 (f239) → 5710 (f242) | face → edge → face in about 8 frames (230 ms); only one edge-on sample |
| Done: subtitle becomes the reply's first line (f346) | eyes become "^^" arcs (happy squint) from f349; eyes hole area about 700 px | arcs persist f349-f476 (4.2 s measured, at least) | change from f346 subtitle to f349 arcs: 3 frames (100 ms). Return to tall slots visible by f600 (exact instant f521-f600 not resolved) |
| Rest again, blink (f575-f584) | tall slots; blink: eye area 478 (f575), 159 (f578), 367 (f581), 576 (f584) | blink about 330 ms (11 frames) | not shown beyond samples |

- Study §5 maps thinking → `dots` morph, working → Working_A-F, finished → Done with a happy face. The clip shows a dots pulse, a shrink with round eyes, and happy arcs, in that order, around the two subtitle changes, which agrees with the study, but the clip itself carries no state labels.
- **boopis token:** body → dots: nearest `--dur-2` (200 ms) in and `--dur-3` (300 ms) out, with `--ease-out` for the curve (RMS .009-.011 against .035-.075 for `--spring`/`--ease-drawer`). Working shrink/regrow and spin: no token matches (measured 267 ms + 570 ms tail, 1.2 s two-stage, 230 ms).

### 4.3 Working avatar in the activity line (`live-thinking-working-steps.mp4`, 16 px blue hexagon next to the phrase)

| Item | Frames | Period / duration | What moves | Properties | Curve |
|---|---|---|---|---|---|
| Working loop | f700-f880 (clean stretch) | **1600 ms** (48 frames; autocorrelation .59 at lag 48) | eyes slide across the face and snap back; body rocks | eye x offset -2.2 → +2.5 px over about 35 frames, returns in ≤ 6 frames; offset ±14% of an 18 px body; eyes are round dots (not slots); body tilt visibly ±10-15 degrees (not measured numerically) | not shown |
| Appearance | f407 (first frame after the bubble) | eyes flat dashes at f407, round dots at f415 (one 8-frame interval) | eyes | not shown | not shown |
| Steady state | f880-f1199 | no stable period (autocorr .11) | small eye drift | eye offset ±2 px | not shown |

- **boopis token:** no token matches (measured loop 1600 ms). Nearest `--dur-breathe` (1.4 s) is 14% off, so I do not match it.

### 4.4 New bot, tile idle (`live-new-bot-setup-working.mp4`, 1440x866, 273 frames, blue hexagon in a 50x60 px sidebar tile)

- Tile avatar is idle: tall slot eyes, small body tilts at f9-f16, an eye squint to dots at f51, a larger tilt of about 25 degrees with slanted eyes from f85 (frames at f85, f88, f100, f250). 37 changed frames in 9 s.
- The study's "avatar shrinks to a tiny animated form while it sets itself up": **not shown** (the clip starts after creation; the tile stays full size).
- Period, state transition and activity line: not shown.

### 4.5 Loader / orbit (`live-bots-computer-open.mp4`, 1440x866, 272 frames, white mini avatar with "Connecting")

| Item | Frames | Duration / period | What moves | Properties | Curve |
|---|---|---|---|---|---|
| Face → disc | f0 → f3 | ≤ 100 ms (one step: white area 1386 → 495) | white character | eyes gone, plain disc | not shown |
| Disc → orbit morph | f6 → f15 (pre-view-open) and f71 → f83 (after f70) | pre: 0, .81, .97, 1.0 at +3, +6, +9 frames; post: 0, .82, .97, 1.0 at +4, +8, +12 frames: 300-400 ms | disc (white area 495 → 93 px; 536 → 89 px) | one centre dot with two small satellite dots | pre-view: ease-sharp 300 ms RMS .005, ease-drawer 300 ms .003, spring 300 ms .007. Post: ease-drawer 400 ms .002, spring 400 ms .007, ease-sharp 300 ms .009, ease-out 200 ms .013. Decelerating curve, 300-400 ms |
| Orbit loop | f80-f272; f14-f69 | **1100 ms** (autocorrelation of white-extent: lag 33 .58, lag 65 .51; lag 34 .64, lag 64 .57; pre-view lag 35 .36) | satellites orbit the centre dot (x extent 683 ↔ 756 px) | 3 dots, centre about 2x satellite size | not shown (the sample step is 3-4 frames) |
| "Connecting" text | f71-f272 | shimmer recurs every 1100 ms (see 3.3) | brightness band | luminance 48 to 144 | not shown |

- **boopis token:** morph: `--ease-sharp` or `--ease-drawer` with `--dur-3` (300 ms) fit (RMS ≤ .009); the 400 ms post-view fit has no matching `--dur`. Loop: no token matches (measured 1100 ms; `--dur-hold` 1000 ms is 10% off).

### 4.6 Preview character in the new-bot picker (`new-bot-character-picker.mp4`, 1344x960, 273 frames)

| Item | Frames | Duration | What moves | Properties | Curve |
|---|---|---|---|---|---|
| Colour pick | f40 (grey 118 → blue 24,128,242), f85 (→ pink 245,52,150), f134 (→ green 20,190,110), f178 (→ orange 242,100,16), f221 (→ purple 140,88,243) | one frame each | preview body colour | the first frame after the click is already the final colour (next frames change ≤ 1 level); no cross-fade shown | not shown |
| Shape pick | square → star at f22-f33; blue star → rounded shape f69-f83; others f119-f134, f160-f178 | morphs span 3-5 sample frames (about 300-470 ms); mixed with the idle 3D tilt, so only indicative | silhouette | intermediate shapes are blends between the two silhouettes (for example f69-f83); consecutive-frame shape overlap .79-.88 during the f22-f33 and f73-f85 morphs (down to .50 in the spin) | not shown |
| Y-spin hiding a shape swap | f160 → f178 | 18 frames = 600 ms (face-on → edge-on at f170 with mask area 1900 → 215 px, 11% → face-on again) | whole preview | green blob goes edge-on, then an orange hexagon comes out of the spin; colour changes at f178 | not shown |

- **boopis token:** colour pick: no token matches (≤ 33 ms). Shape morph and spin: no token matches (indicative 300-470 ms and 600 ms).

### 4.7 States in the study but not distinguishable in the clips

Listening, streaming (Streaming_A/B/C), searching (radar), waiting (orbit), blocked, failed, sleeping, waking (surprised face 1.6 s): **not shown** as labelled states. The only sleeping character, the thumbnail on the details panel ("Bot's computer · Asleep", `transition-details-panel.mp4` f23-f67), is static in the samples.

## 5. Flows

### 5.1 New-bot picker

See 4.6. Changes are confined to the preview and the picker cells (union bbox x455-881, y231-925 in the 1344x960 clip). Dialog open and close: not shown.

### 5.2 Approvals (`live-approval-request.mp4`, `live-approval-allow-then-done.mp4`)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Card appears | `live-approval-request` f352 → f353 | one frame | card (about 200 px tall, approximate) enters below the last bubble; chat above scrolls up | f353 equals f359 except the shimmering activity line ("Deleting the bread file", 2 000 px); card text full contrast in the first frame; scroll shift estimated -67 px (low confidence, residual 18) | not shown | enter |
| Allow press and collapse | `live-approval-allow-then-done` f45 (button region +6 level), f50 (buttons luminance 82.7 → 41.4: both buttons dim), f75 | f50 → f75 = 25 frames = **833 ms** with buttons dimmed, then collapse to one row "Terminal · Ran 1 command" in one frame (button region change 10.9 MAD) | card | card collapses from about 200 px to one text line (about 30 px; read from the strip, approximate); the content below moves up in the same frame (no travel frames) | not shown | exit |
| Reply after collapse | f299 ("Updating the tasks" activity line), f316 (reply block) | f316 one-frame appearance; line removed in the same frame | message | as 3.1 | not shown | enter |

- Push: the card and the chat below it change height in one frame.
- Orange "Waiting for you" subtitle and dot in the sidebar row: not measured in these clips.
- **boopis token:** no token matches (card appear/collapse ≤ 33 ms; the 833 ms is a wait, not a transition; nearest `--dur-hold-phrase` 800 ms is a coincidence of value, not matched).

### 5.3 Teach a task (`teach-connecting`, `teach-a-task-full`, `-save-and-learn`, `-skill-run`, `-skill-finish`)

| Item | Frames | Duration | Properties |
|---|---|---|---|
| Connecting loader | `teach-connecting` (604 frames) | not shown | The clip is already connected (remote desktop and the "You're in control / Stop" pill visible from f0). Only one frame changes in 20 s (f250, 0.07 MAD: clock text). The orbiting-dots loader and "Connecting" text are **not shown** in the teach clips; the loader that is shown is in `live-bots-computer-open` (4.5). |
| Recording starts | `teach-a-task-full` f38 → f39 (MAD 2.27) | one frame | top-bar copy and Start recording pill swapped for the watching/stop-chip state, thin red frame drawn around the remote screen. The remote screen rectangle does not move or resize (same x32-327 / y20-198 at both frames in the 360 px strip). Red frame fade-in: not shown |
| Stop and save | `teach-a-task-save-and-learn` f24 → f25 (MAD 23.7) | one frame | remote-desktop view replaced by the chat (full-window swap, no cross-fade or slide frames) |
| Message arrivals (narration, "Learned skill", choice card) | save-and-learn f94, f99, f170; skill-run f229, f269; skill-finish f4, f199 | one frame each | blocks appear whole, as 3.1; |
| Terminal window opening on the bot's computer | `teach-a-task-full` f154 → f155 → f171 | this is the remote OS window, not the app UI; not specified |

- **boopis token:** no token matches for any of these cuts (≤ 33 ms).

### 5.4 Routine creation (`live-routine-creation.mp4`)

- Chat events: f87-f101, f244-f263, f334-f346, f410-f422 (new blocks and the "Created routine" system chip row, each one frame); sidebar reorder f15-f23 (3.4); sidebar tile dots pulse f30-f53 (4.2).
- The "Created routine" chip row is already present at f412; the bot's confirmation block arrives in one frame (f413); no fade frames. Duration: not shown. **boopis token:** reorder: `--dur-slide` consistent (3.4); others: no token matches.

### 5.5 Connecting, bot's computer open (`live-bots-computer-open.mp4`)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Remote-view frame and bottom "Watching / Take control" pill appear | f69 → f70 (967,319 px, MAD 7.4) | one frame | lighter grey view rectangle (changed bbox x99-1340, y41-852, about 1241x812 px) plus the segmented pill at the bottom; the loader stays at the centre and restarts its disc → orbit morph at f71 | not shown | enter |
| Exit-fullscreen control, Awake status change, blank remote screen | not shown | | | |

- **boopis token:** frame appearance: no token matches (≤ 33 ms); loader: see 4.5.

### 5.6 Voice chat (`live-voice-chat-open-close.mp4`, 1440x866, 302 frames)

| Item | Frames | Duration | What moves | Properties | Curve | Enter / exit |
|---|---|---|---|---|---|---|
| Pill opens | f2 → f3 (17,824 px) | one frame | floating pill at the top centre of the chat, replaces the title pill: bot avatar, dotted voice trace, settings, chat, mute and red hang-up | pill is at final size and position in the first frame (f3 vs f100: only the trace and 190-673 px differ) | not shown | enter |
| Voice trace | f7, f68 | trace redrawn in single steps; live waveform motion not resolvable at this capture rate | dotted trace | not shown | not shown | |
| Close (pill disappears) | not shown | | | | | exit not shown |
| Transcript line "Voice chat · 00:15" arriving | not shown | | | | | |

- Overlay: message bubbles sit at the same positions in f2 and f3 (visual comparison of the strips; vertical shift not computed); the composer mic icon also changes colour at f3. **boopis token:** no token matches (≤ 33 ms).

## 6. Unmeasurable or not shown

- Duration and curve of: sidebar rail toggle, settings dialog open/close, tab switches, modal open/close, palette open/close and highlight travel, message and block arrival, group-chat arrival and scroll, approval card appear/collapse, picker colour swap, recording-start frame, remote-view appear, voice pill open. Each is a one-frame cut in the capture; the frames before and after are the still states.
- Any overshoot or spring settling time: no sample exceeds its final value in the clips, but with at most 3 samples per transition a short overshoot cannot be excluded. "Spring, settles at N ms": not shown for any transition.
- Opacity, scale and blur ramps on all overlays (palette scale .98 per study §2, modal, popovers): not shown; the first post frame is already at final geometry and opacity.
- Details panel: curve not unique (open fits 200-400 ms; close fits 300-400 ms); sample times are 133-167 ms apart.
- Streaming inside a bubble (token/word cadence, caret): not shown; blocks arrive complete.
- Held dots look ("three bouncing dots") and its loop period; orbit morph for waiting; radar/pencil/standby/send morphs: not shown.
- Bot states without labels in the clips: listening, streaming, searching, waiting, blocked, failed, sleeping, waking; Rotation, Marketing, Logo clips: not shown. Study §5 values (blink ~250 ms, 3D clip names, Working_A-F) cannot be checked beyond what is in 4.1-4.3.
- Idle motion of the 13 picker shapes (`avatar-shapes-idle-and-pointer`): static in the samples.
- New-bot "shrinks to a tiny animated form while setting up": clip starts after creation.
- Teach "Connecting" loader in `teach-connecting`: clip is already connected, loader not shown.
- Group avatar cluster, @mention chips, sidebar orange "Waiting for you" state, hover actions on messages, file-card Open/Save: not measured; no transition in the samples was isolated.
- Voice pill close, bot's computer exit and Awake switch, mic/send swap (study §2: 200 ms), composer height growth (study §2: 300 ms spring), tooltip/menu enter (study §2: 100 ms): not shown.
- Activity phrase "held at least 800 ms": not testable (see 3.3).
- Real window scale: the clips are scaled recordings; px values must not be read as CSS px. Only ratios (panel 17.8% of width, palette 35.6%, modal 50%, settings dialog 50%) are comparable with the study.
- The brief asked for ±16.7 ms at 60 fps; the clips are 30 fps and sparse, so the best resolution is ±33.3 ms and in practice one sample interval (67-167 ms) for anything that animates.

## 7. Contact strips kept

Folder: kept in the lead session (third-party frames, not committed to this public repo) (JPEG, 1200 px wide at most, each under 60 KB; frame number in the top-left of each tile).

- `strip-details-panel-open-close.jpg`: details panel f10, f15, f20, f23 (open) and f67, f71, f75, f80 (close).
- `strip-settings-tabs.jpg`: settings tabs f9-f171, one frame per tab.
- `strip-avatar-states-dots-working.jpg`: sidebar flower f37-f214: slash eyes, dots morph (f44-f62), round-eye working shrink (f117-f175), regrow (f182-f214).
- `strip-avatar-eyes-pointer-blink.jpg`: purple circle f0-f240 every 10 frames: pointer tracking, blink (f100), tilt (f210-f230).
- `strip-activity-avatar-working.jpg`: 16 px working hexagon f407-f559, round eyes sliding.
- `strip-loader-orbit-connecting.jpg`: white loader f70-f123: disc → orbit, "Connecting" shimmer.
- `strip-approval-allow-collapse.jpg`: approval card f44, f74 (buttons dimmed), f75 (collapsed row), f298-f400.

Analysis scripts (read-only helpers, no media): kept in the lead session.
