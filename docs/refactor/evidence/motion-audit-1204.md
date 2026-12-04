# boopis motion audit (read-only), 4 Dec 2026

Code: `/home/user/hx-wt/w33-repass` (branch w33/repass), UI at `apps/desktop/ui/src` (`ui/` below). Nothing was run: the AppImage and the
Xvfb harness were left alone, so every cost claim is **[C] read in code**, **[I] inference** or **[?] needs a measurement**, and
section D says how to measure it. All paths are relative to `apps/desktop/ui/src` unless they start with `docs/` or `tests/`.

## 0. What was already done (do not re-propose)

ADR-0025 "motion at the display's rate" (`docs/DECISIONS.md` ADR-0024/0025, `docs/research/120hz.md`, `docs/STANDARDS.md` section 6 "Motion rules",
`apps/desktop/ui/tests/perf/README.md`):

- Host: renderer chosen from evidence (`src-tauri/src/renderer.rs`), WebKit's 60 fps preference lifted on fast displays
  (`frame_rate.rs`, `BOOPIS_FPS`), Diagnostics reports both.
- The shell's eight animated lengths became per-element non-inherited registered properties (`modules/shell/shell.css:8-20`, `layout.ts` header).
- Orbs run in a worker on an OffscreenCanvas (`components/orb-worker/`), with alternate-frame updates for ambient orbs and `holdOutsideDock`
  (`components/orb-runtime.ts:1-30`). The dock samples springs into keyframes (`modules/dock`).
- The rule is already written: "animate only transform and opacity ... no layout reads inside a frame". The shell's own travel breaks it
  (A below). The rule has no check behind it: the lab's motion checks (`docs/UI-LAB.md:99`, `stability.interact`) look for removed or
  flickering nodes, not for smoothness, and the perf harness has no panel, sidebar or scroll scenario (`tests/perf/scenarios.js`:
  idle, idle-bots, dock-*, tab-switch, resize).
- Not done, and found here: the **title pill and the composer width snap**, the **bot pane reflows while it opens**, **masks on scrollers**,
  **the squircle re-snap pass on every transitionend and scroll**, and **the inherited scrollbar-alpha property** (A, C, E).

## A. Root cause of the panel-open jank

### A.1 The path, step by step (bot chat, click on the title pill)

| # | What happens | file:line | Effect |
|---|---|---|---|
| 1 | Pill click calls `togglePanel()`, which calls `toggle('right')` | `modules/shell/index.ts:261`, `modules/shell/actions.ts:37-41` | State flips in the click task |
| 2 | `applyState()` writes `data-right="open"` and the details button text **synchronously**; `hx:state` goes out (`core/state.ts:98-101`) | `index.ts:44-82` | CSS reacts at once: `.hx[data-right=open] .hx-right` gets `--bg-pane` (50 ms bg transition) at **width 0** (nothing visible) |
| 3 | `hx:state` listener `paintDetails()` unhides the pane host (`host.hidden = false`, `display:none` before) and morphs in the pane, with a **live orb** (`orbHtml ... live:true`: a canvas the orb worker has to paint) | `modules/bots/details.ts:99,115,123`, `components/v7/pane/pane.ts:64` | First paint of the pane has an empty orb canvas; the pane's other content is there at once |
| 4 | `after` hook: `queueLayout(true)` = **one rAF hop** | `index.ts:252`, `layout.ts:106-116` | Layout targets, and so every transition, start a frame **after** the click, not in it |
| 5 | In that rAF: `computeLayout()` reads `getBoundingClientRect` on 7 probes and the app (forced layout of the whole page, right after the pane was inserted), and `getComputedStyle(...).getPropertyValue('--dur-3')`; then writes 8 `--hx-*-to` vars on `#hx-app` | `layout.ts:22-25,62-104` | Forced sync layout in the first frame; `hx:layout` goes out to dock, notices, session details, squircle, `fitChrome` |
| 6 | **Title pill:** `--chrome-centre: var(--hx-center-x-to)` is the target itself, and `.k7-chrome__centre { left: var(--chrome-centre) }` has **no transition** | `modules/shell/shell.css:81`, `components/v7/window-chrome/window-chrome.css:11` | **The pill jumps in one frame by the full shift (about half the pane: 178 px).** Certain, from code |
| 7 | Column and composer: `.bt-col`, `.bt-composer-zone`, `.hx-view` animate `--hx-col-w/--hx-col-left/--hx-center-x/--hx-view-left/right` over `--dur-3` with `--spring` | `shell.css:48-52,134-141` | Transitions exist but on **layout** properties (width, margin-left, left, right), main thread, every frame re-lays-out the view. Spring is front-loaded (below) |
| 8 | **Composer width snap:** `.hx[data-right="open"] .bt-composer-zone { width: var(--composer-w-pane) }` (720 to 600), and the session twin | `modules/bots/bots.css:156`, `modules/session/session.css:58-59` | `width` is not in any transition list: the composer box **jumps 120 px narrower in the click frame** while its centre line glides |
| 9 | Pane: `.hx-right { width: var(--hx-right-vw) }` transitions 0 to 356; the bot pane lives **inside** `.hx-right` (`shell.append(host)`), `.bt-details { position:absolute; inset:0 }`, `.k7-pane { width:100% }` | `shell.css:144-151`, `modules/bots/details.ts:75-77`, `modules/bots/bots.css:168-169` | **The pane is laid out at every intermediate width (0 to 356), so its text, orb and Activity/Library switch reflow each frame.** The comment at `shell.css:153` ("the slot keeps its open width ... never reflows") is true only for the session's slot `#hx-right`; the bot's pane bypasses it |
| 10 | Overlay under 1200 px: `data-right-mode` is set only in the rAF (`layout.ts:80`), a frame after `data-right` | `layout.ts:80`, `shell.css:152,172` | Overlay shadow and z-index arrive late: a third small pop |

Spring curve (`--spring`, `styles/tokens.v7.css:220`, cubic-bezier(.22,1,.36,1) over `--dur-3` 300 ms), computed:
progress is 24% at 17 ms, 43% at 33, 60% at 50, 72% at 67, 87% at 100, 96% at 150. At the 15-30 fps the recording shows, the whole slide
is **1 to 3 visible steps** (43% / 72% / 87%). So even where a transition runs, it reads as a jump. Row 6 and row 8 have no transition at all.

### A.2 Why the recording looks the way it does

| Recording | Cause | Confidence |
|---|---|---|
| n=171: pill jumps, column re-centres in 1 frame, empty-state line recentres | Row 6 (pill, certain). Column: transition exists but is a layout transition in a 15-30 fps stream with a front-loaded spring (row 7), or **reduced motion** (below) | pill [C]; column [I] |
| n=171-180: no panel, area blank (~170 ms) | One-frame rAF hop (row 4), then a long main-thread frame: forced layout (row 5), pane morph with a new orb and `kit.wire`, `hx:layout` fan-out, the **squircle re-snap** (`getBoundingClientRect` of every bound element, `components/squircle.ts:211-225`, triggered by `hx:state` and `hx:layout`, again 420 ms later), ResizeObserver callbacks (squircle, scroll-edges, follow-zone, clips) for every element the view resize touched, all repainted on the CPU at 2880x1800 | mechanism [C], size of the stall [?] |
| n=181: whole panel at once | The first frame the compositor presents after the stall; width has already run through its steepest part (row 9) | [I] |
| n=188: second jump, "buttons come back" | The tail of the spring plus, in the same frame range: `fitChrome` (rAF after `hx:layout`, `chrome.ts:176-193`, re-measures and may toggle the Search hint's compact state and `--title-max`), the squircle's second re-snap, and the orb worker's first paint of the pane orb. No single late measure or font load is involved (fonts only re-queue layout once at boot, `index.ts:243`) | [I] |
| Header's right-side buttons vanish n=171-188 | **No code hides them.** Checked: `btnRight.hidden` only follows `viewHasDetails` (`index.ts:72,95-101`), chrome z 50 is above pane z 20 and overlay z 42 (`styles/tokens.css:294-301`), `fitChrome` only compacts Search. Most likely a **CPU-paint damage artefact**: the right strip is invalidated by the pane's first paint and presented without the chrome until the stalled frame completes. Needs the frame probe in D.5 | [?] |

**Check first (one line of Diagnostics, five minutes): is `prefers-reduced-motion: reduce` true in the owner's webview?** If it is,
`styles/tokens.v7.css:430-432` and `styles/tokens.css:332-334` set every `--dur-*` to 1 ms, `layout.ts:26-29` reads 1 ms, and *every* transition in
the app collapses, which fits "no interpolated motion anywhere". WebKitGTK may derive it from the desktop's animation setting (`gtk-enable-animations`) [?, not
verified in WebKit source here]. Hyprland setups often disable GTK animations. Show it in Settings > Diagnostics next to the frame-rate line, and when it
is true, say so there. The fix in A.3 works either way, because reduced motion should still get a short fade (see D rules), not a snap.

### A.3 The concrete fix (in order)

1. **Start in the click task, without a forced layout.** `togglePanel`/`toggle('right')` call `layoutNow(true)` instead of `queueLayout(true)` for `right`, `left`, `dock`
   (`index.ts:252`), and `measureProbes()` runs on resize/theme/chrome-pref change only and is cached (`layout.ts:22`). Write `data-right-mode` in the same
   synchronous pass as `data-right`. Read `--dur-3` once at boot and on theme change.
2. **The pane never changes width: it translates.** `.hx-right` is a fixed-width clip at `right:0; width:var(--right-w)`; closed = `translateX(100%)` + `visibility:hidden`
   after the exit, open = `transform:none` on `--dur-3` with `--ease-drawer` (`tokens.v7.css:221`). Precedent in the same file set: `.bt-sheet`
   (`modules/bots/bots.css:75-81`: translateX plus a scrim opacity, both tokens). Remove the `--hx-right-vw` width transition (`shell.css:47,149,151`) and the
   slot hack at `:154-155`. The pane is never `display:none`: hide with `visibility` so its worker canvas and orb stay alive (the morph header at
   `core/morph.ts:1-10` already says that moving or hiding an orb paints a blank frame). Build the pane when the bot opens (`openBot`), not on the first click.
3. **The work area moves by FLIP translate, not by width/left/margin.** In push mode at a wide window the column is a fixed 640 and only its left edge moves
   (`layout.ts:52-54`), so the move is a pure `translateX(old centre - new centre)` on `.bt-col`, `.bt-composer-zone`, the dock (`.dk`), the notice and the title
   pill, playing to `none` on the compositor. Where the column genuinely narrows (under about 900 px of room), snap the width and FLIP the position. One helper
   does all of it (D.1, built from `flipFrom`, `modules/bots/new-bot.ts:149-157`, which is already transform-only WAAPI).
4. **The title pill gets the same FLIP**: delta of `--hx-center-x-to` between layouts, `translate` on `.k7-chrome__centre`, `left` jumps to the target
   (`shell.css:81`, `window-chrome.css:11`). Same easing and duration as the pane, so it is one motion.
5. **The composer's width (720 to 600) is decided once and shared**: either animate it with a FLIP `scaleX` on the box only (no: it distorts text) or keep the box at
   one width while the pane is open and drop `--composer-w-pane` (board S40 says 600: flag as "decided without a board" if changed). Cheapest honest option: transition
   `width` on `.bt-composer-zone`/`.ss-composer` on the shell's curve, as the sibling properties already are (`shell.css:51-54`), so at least nothing snaps.
6. **Use a curve that survives 30 fps**: for layout-sized moves use `--ease-drawer` (cubic-bezier(.32,.72,0,1): about 40% at 33 ms, 85% at 100 ms, gentler start)
   or a sampled `linear()` spring (compositor on WebKitGTK 2.54+, `docs/research/120hz.md` section 2). Keep `--dur-3` 300 ms for panes, 200 ms (`--dur-slide`) for small shifts.
7. **Exit motion**: closing uses the same transform in reverse and sets `visibility:hidden` on `transitionend` (as `.hx-list` already does with `visibility 0s linear var(--dur-2)`,
   `shell.css:113`); never `hidden`/`display:none` inside the transition (`details.ts:104,115`).
8. **Header buttons**: add the D.5 frame probe to the panel scenario and find which frame loses them; do not guess a fix.

## B. Whole-app motion inventory

Legend: **L** animates a layout property, **S** snap (state changes with no motion), **D** `display:none`/`hidden` kills exit, **P** content mounted late (pops in),
**R** forced reflow in a loop, **N** never stops, **M** missing reduced-motion path, **I** inconsistent value (loose literal). Items marked **JUMP** are what the owner sees as jumps.
Tokens: `--dur-press` 50, `--dur-1` 120, `--dur-out` 100, `--dur-pop` 100, `--dur-2` 200, `--dur-slide` 200, `--dur-3` 300 ms (`tokens.v7.css:224-231`); easings `--ease-sharp`, `--spring`, `--ease-drawer` (unused), `--ease-out`, `--ease-io`.

### B.1 Shell, layout and views

| Item | file:line | What moves | Properties, duration, easing | Risk |
|---|---|---|---|---|
| Title pill position | `shell.css:81`, `window-chrome.css:11` | pill centre | `left` target, **no transition** | **S, JUMP** (the owner's "title just jumps") |
| Details pane (width) | `shell.css:144-155`, `bots.css:168-169` | pane box and its content | `--hx-right-vw` (width) 300 ms spring, plus bg-color 50/200 ms and opacity 200 ms | **L**, pane reflows every frame (A.1 row 9), D |
| Pane content on first open | `details.ts:71-125` | orb canvas, rows | none | **P** orb painted by worker after mount; `hidden` toggle (D) |
| Composer width with pane | `bots.css:156`, `session.css:58-59` | composer box | `width` snaps 720 to 600 | **S, JUMP** |
| Conversation column | `shell.css:50`, `bots.css:25-26` | `.bt-col` | `--hx-col-w`, `--hx-col-left`, `--hx-view-left` 300 ms spring | **L** (width, margin-left) |
| Composer zone, dock position | `shell.css:51-56`, `modules/dock/dock.css:14` | composer, dock `left` | `--hx-center-x`, `--hx-col-w`, `--hx-dock-space` 300 ms spring | **L** (`left`, `width`, bottom padding) |
| View area | `shell.css:134-141` | `.hx-view` left/right, plus tab switch shift | `--hx-view-left/right` 300 ms spring, `--hx-shift` 200/300 ms, opacity 100/200 ms | **L**; resizes the whole conversation every frame; tab switch also slides 12 px by `left` |
| Sidebar open/close | `shell.css:46,101,125-128` | `.hx-side` width, inner opacity, rail opacity | `--hx-side-w` 300 ms spring; cross-fade 50-200 ms | **L** (width) with a scroll list inside |
| Sidebar tab lists | `shell.css:112-116` | list opacity + `translateX(8px)` | 100/200/300 ms mix | inconsistent durations (**I**); **mask on a transforming, fading scroller** (E) |
| Rail | `shell.css:125-127` | rail opacity | 100/200 ms | fine |
| Scrim (narrow) | `shell.css:168-169`, `layout.ts:85-90` | opacity | 200 ms `--ease` (v6 token, not v7) | **I** (`--ease` is a v6 token, `tokens.css:308`); `setTimeout(...,260)` literal |
| Sheet (bot settings) | `bots.css:75-81` | `translateX` + scrim opacity | 300 ms spring | good model; no reduced path beyond `transition:none` (`:105`) |
| Layout read per layout | `layout.ts:22-29,62-67` | n/a | 7 `getBoundingClientRect` + `getComputedStyle` each layout | **R**: forced layout, in the first frame of every move |
| `is-resizing` | `index.ts:303-313,367` | disables all transitions 160 ms after any window resize | n/a | intended, but the `*` selector restyles everything twice |

### B.2 Chat, session, composer, status

| Item | file:line | What moves | Properties, duration, easing | Risk |
|---|---|---|---|---|
| New message enters | `modules/bots/room.ts:275`, `group-room.ts:326`, `components/md-view.ts:53-54` | bubble | WAAPI opacity + `translateY(6px)`, 200 ms, **literal `cubic-bezier(.2,.8,.2,1)`** | **I** (loose literal; the `--ease` token is v6); transform/opacity: good |
| Auto-scroll to new message | `room.ts:279` | scroll position | `scrollTo({behavior:'smooth'})` | main-thread scroll; fine |
| Thread opens (`renderThread`) | `room.ts:155-190` | whole thread | none | **S**: a bot switch swaps the log in one frame (no cross-fade) |
| Time/typing/status shimmer | `components/v7/status-line/status-line.css:19-21` | text gradient | `background-position`, **steps(60) infinite**, 2.2 s | **N**, repaints text at about 27 Hz while a bot works; **L-like (paint every step)** |
| Status mark breath, dots | `status-line.css:13`, `status-word.css:15`, `disclosure.css:29` | opacity/scale | 1.4 s `--ease-io` infinite | **N** (transform/opacity, OK; M handled) |
| Composer stop button | `composer.css:15-19` | opacity/scale + `display` | 120 ms, `allow-discrete` plus `@starting-style` | good; first user of `@starting-style` in the app |
| Composer listening | `composer.css:64-85`, `listening.ts` | wave, heard words | opacity 200 ms; words `k7-word-in` 350 ms **with `filter: blur(4px)`**; masks on wave and heard | **N** while dictating; filter + mask animated (E) |
| Card height settle | `modules/cards/card.ts:240-252`, `cards/motion.ts` | card | `animate({height})` | **L** (height), `overflow:clip`; ok for one card |
| Session details pane (diff/files) | `modules/session/details.ts:197-282`, `shell.css:154-161` | pane | same as A; redraws on **every** `hx:layout` and `hx:state` (`:281-282`) | sig-gated? Check; **L** |
| Session view | `session.css` | n/a | **no transitions at all** | **S**: composer lift with the dock only via `--hx-dock-space` |
| Dictation wave/orb, "working" spin interval | `modules/bots/orbs.ts:76`, `composer/listening.ts` | orb reaction | JS interval + rAF | **N** while active |

### B.3 Dock, orbs, avatars

| Item | file:line | What moves | Properties, duration, easing | Risk |
|---|---|---|---|---|
| Dock position | `dock.css:14,21` | dock `left` | `--hx-center-x` 300 ms spring | **L**, and **S** when "keep centred" is on (`:21` `transition:none`) |
| Dock rise/fall | `dock.css:32,39` | `translate` | 200 ms `--ease-sharp` | transform: good |
| Dock morph, pages, row magnify | `modules/dock/index.ts` (905 lines), `components/v7/dock/*` | slab path, orbs, pages | **script-driven** per frame (sampled springs into keyframes where possible); `animate()` at `:550,568,644` with literals (`160`, `100`, `i*40`, `cubic-bezier(.165,.84,.44,1)`) | **I** literals; slab outline still script (README: compositor gaps remain) |
| Composer hidden while dock open | `dock.css:58` | opacity | 120 ms `--ease` (v6 token) | **I**, **D-like** (`pointer-events` only) |
| Orb engine | `components/orb-runtime.ts`, `orb-worker/*`, `orb.ts` | canvases | one shared rAF in a worker; ambient orbs alternate frames; quality ladder | **N** by design: every visible orb ticks (C.1) |
| Stack cluster | `components/orb.css:40,63` | `translate` | 200 ms `--ease` | **I** v6 token |
| Title pill lead | `window-chrome.css:42-46`, `chrome.ts:102-155` | orb/stack/icon layers | opacity 200 ms; bot to bot morph in place | good; per-switch `oc(orb,'poke')` |
| New bot handoff | `modules/bots/new-bot.ts:149-157` | popup orb to the chat orb | **FLIP**, transform, 450 ms `--dur-handoff` | **the model to copy**; reduced: 160 ms dip |

### B.4 Menus, dialogs, popovers, toasts, tooltips

| Item | file:line | What moves | Properties, duration, easing | Risk |
|---|---|---|---|---|
| Menu / popover | `components/v7/menu/menu.css:21-23`, `components/layer.ts:21-35` | opacity + `scale(.98)` | 100 ms `--ease-sharp`; exit removes after a **literal 160 ms** timer | enter+exit ok; **I** (160 vs 100) |
| Tooltip | `tooltip.css:11`, `components/tooltip.ts:36-39` | opacity + transform | 100 ms | good |
| Notice (floating toast) | `notice.css:28-36`, `shell.css:229-231` | opacity + translate | 200 ms; `left` is the target centre, **no travel when the panel opens** | **S** (toast jumps with the layout) |
| Settings / Store / Keys / New bot dialogs | `dialog.css:11-12`, `shell.css:183-185`, `modules/shell/dialogs.ts:57,105` | dialog opacity+scale(.98) 200 ms, **and** `hx-drop` translateY(-6px) 200 ms on `dialog[open]` (two animations, two curves) | `::backdrop` has `transition: background-color` but **no entry**, so the scrim pops in at full strength while the card fades; **close is `d.close()`: instant** | **S, D**: no exit motion; scrim snaps (the transition on `::backdrop` can never run without `@starting-style`) |
| Settings page scroll | `dialog.css:34-36` | static mask on the scroller | n/a | **E** |
| Command palette | `shell.css:178-180` | opacity + translateY(-6px) 200 ms | enter only; `hidden` toggle on close | **D** (exit snap) |
| Go-to hint | `shell.css:214` | `hx-drop` | enter only | **D** |
| Sidebar tabs (Sessions/Bots segmented) | `segmented.css:11,16` | item bg colour | 100/120 ms; **no thumb**: items are filled individually (`segmented.css:3-6` says the slide waits for a measured thumb) | **S, JUMP**: the selection jumps between tabs; list cross-fades (B.1) |
| Switch | `switch.css:6-10` | knob `transform` + track colour | 200 ms `--spring` | good |
| Disclosure / chevrons / queue | `disclosure.css:6`, `tool-row.css:43`, `card.css:3`, `section-head.css:10`, `diff-view.css:15` | chevron rotation | 120 ms `--ease-sharp` | chevron animates but **the content it reveals appears with no motion** (**S**): tool rows, disclosures, queue fold `queue.css:32` |
| Hover fills (buttons, rows, tiles, chips, nav) | ~25 sites, e.g. `button.css:10,19`, `list-row.css:10,26`, `option-row.css:6`, `rail.css:10` | background colour | 100 ms out / 120 ms in `--ease-out` | consistent (the kit's one rule); but **each `transitionend` triggers a squircle re-snap** (C.5) |
| Button hold-to-approve sweep | `button.css:39-41` | `scaleX` | 1000 ms linear | good |
| Busy spinner | `button.css:48-52` | `rotate` | 700 ms infinite; reduced: breathe | **N**, has an M path |

### B.5 Onboarding, setup, store, mods

| Item | file:line | What moves | Properties, duration, easing | Risk |
|---|---|---|---|---|
| First run / setup page | `setup-page.css:70-92`, `onboarding.css:5,28-32` | opacity + `translateY(8px)`, staggered | 200/300 ms `--ease-sharp`, `--stagger` delays; reduced: 160 ms dip | good; has M path |
| Tiles (provider choices) | `tiles.css:59-62` | opacity + translateY | 200 ms stagger; reduced dip | good |
| Mod view progress | `mod-view.css:44-48` | `translateX` | `--dur-breathe` infinite, `will-change: transform` | **N**; the only `will-change` in the app |
| Mark draw-in | `base.css:43-64` | registered `--mark-p` (percentage) | `--mark-dur-in` | main thread, small; has M path |
| Store view | `modules/store/view.ts`, `reading.ts:133` | none | no transitions; one 60 s poll | **S** (pages swap) |
| Mock/live pollers | `host/live/*.ts` | n/a | intervals of 1 s (`details.ts:199`, `card.ts:87`, `children.ts:97`, `conversation.ts:389`, `new.ts:91`) | cheap if their draws are signature-gated; verify in D.5 |

### B.6 Reduced motion

- Tokens collapse to 1 ms under `prefers-reduced-motion` (`tokens.v7.css:430-432`, `tokens.css:332-334`, `shell.css:206-208` also forces 1 ms on all of `.hx *`). Decision: the layout, the sheet and the dialogs then **snap**. The rule in `components/orb-runtime`/`core/dom.ts:20` is "reduce, never freeze", yet the layout and dialogs freeze to a snap, not a short fade (the onboarding, tiles and new-bot dips show the right pattern: 160 ms opacity dip, `--dur-dip`).
- `.hx-list`, `.hx-view` and the dialogs get no `@media` dip of their own (M).

### B.7 What `core/morph.ts` is

A keyed DOM reconciler (so orbs are never re-created), **not** a visual morph. It has no motion. Panes and lists drawn through it do not animate in, remove or reorder
(rows pop in and out): list changes in the sidebar, pane rows, dock slots are **S** unless the view adds a WAAPI enter (only chat bubbles do).

## C. Frame-cost suspects at large windows (ranked)

The owner's machine (per ADR-0024, 19 Nov) ran `WEBKIT_DISABLE_DMABUF_RENDERER=1`: **CPU painting, no layers, no compositor thread, no threaded scrolling**, at about 2880x1800 device px
(1800x1125 CSS at 1.6, or 1440 at 2). If that is still the owner's renderer (Diagnostics says; `renderer.rs` leaves a user-set switch alone), every cost below is multiplied by a full CPU repaint. No `backdrop-filter`, no `filter: blur` on static elements and
no large shadows exist (dark theme sets every shadow to `none`, `tokens.v7.css:58-61`; light theme shadows are modest, `:130-133`); `will-change` is used once (`mod-view.css:44`). Those are **not** suspects.

| Rank | Suspect | Evidence | Fix direction | Confidence |
|---|---|---|---|---|
| 1 | **Always-live orbs on the CPU path**: the title pill, the sidebar/rail rows, the dock row, the pane's 64 px orb. Each frame that changes more than 10 small rects repaints their **bounding box**; the code measured 25 orbs at 20 fps (sidebar + dock), and held ambient orbs to **alternate frames (30 Hz) by design** | `components/orb-runtime.ts:1-30` | This is the 30 fps ceiling the recording shows "even while only the cursor moves". Pause ambient orbs while idle (a `still` pose after N seconds, resumed on pointer/state), draw them at 15 Hz, or make the **idle pose a still bitmap**. Re-measure with `orbs-static` (`tests/perf/variants.mjs`) | [C] mechanism; share of the cost [?] |
| 2 | **Layout-property travel on the whole view** (A.1 rows 7, 9; B.1): width, left, right, margin-left of the view, column, composer, dock, pane, sidebar every frame, each a relayout of the conversation plus a CPU repaint of the region | `shell.css:46-56,134-151` | A.3 (transform/opacity + FLIP) | [C] |
| 3 | **Squircle clip-paths**: every bound element has two pseudo-layers with `clip-path: path()`, and buttons clip themselves; the shared ResizeObserver **rewrites path strings for every element whose size changes in a frame** (every bubble and card on the column during the width travel) and `resnap()` re-reads `getBoundingClientRect` of **every bound element** | `components/squircle.ts:157-171,211-225,270-281`; `corners.css:104-116`; Budget note `:15` "2 ms a frame for 200 elements" | Variant `no-squircle-clip` already exists in the perf harness: run it on the new scenarios. Stop re-snapping on every `transitionend`/`animationend` (C.5) | [C] mechanism; cost [?] |
| 4 | **Masks on scrollers and animating elements** (E): `.ui-scroll` flags, the dialog page, the sidebar lists (also transforming/fading), `bt-new-scroll` (padding animates with the dock) | `components/scroll.css:55-78`, `dialog.css:34-36`; `session.css:10-15` already records "the single most expensive thing" | Section E | [C] (the repo already measured it on one scroller) |
| 5 | **`transitionend` and `scrollend` re-snap storm**: `document.addEventListener('transitionend' \| 'animationend' \| 'scrollend', resnapSoon, true)` runs a full `resnap()` (`getBoundingClientRect` of every bound element, a path rewrite for every one that moved) on the next frame **and again 420 ms later**; every hover fill (about 25 sites, 100-120 ms) fires one, so a pointer moving over rows, or **rows scrolling under a stationary pointer**, triggers it about every 100-130 ms | `components/squircle.ts:211-225,279,281` | Restrict to `transitionend` of layout-ish properties, or drop it (`hx:layout`/`hx:state` already re-snap); debounce to the end of a scroll | [C] mechanism; relation to the observed 100-130 ms scroll cadence [I] |
| 6 | **Inherited animated custom property on every scroller**: `@property --sb-a { inherits: true }` with `transition: --sb-a var(--dur-3)` on `.ui-scroll`, set to 1 on first scroll (`data-scrolling`) and back after 800 ms: the **whole scroller subtree restyles each frame** for about 120 ms on scroll start and 300 ms at its end. ADR-0025 removed exactly this pattern from the shell (README: 3.7 ms of a 7.8 ms Chromium frame) | `components/scroll.css:14-17`, `scroll-edges.ts:43-62` | Make it `inherits: false` and read it only on the scrollbar pseudo-elements via `color-mix` on the scroller itself, or drive the bar's colour with a class and a transition on the thumb only | [C]; applies to the conversation, sidebar, menus, panes (not the Settings page, which is not `.ui-scroll`) |
| 7 | **Forced layout reads in the first frame of each move**: `computeLayout` probes + `getComputedStyle`, squircle `onEntries` (`getBoundingClientRect` per entry), `fitChrome`, `followZone`, `clips`, `scroll-edges` (ResizeObserver on every child) | `layout.ts:22-29`, `squircle.ts:157-171`, `chrome.ts:176-193` | Cache probes, read once, write once; share one ResizeObserver | [C] |
| 8 | **Infinite main-thread animations while a bot works**: the shimmer `background-position` with `steps(60)` on clipped text (repaint every step), status dots, the working-orb interval | `status-line.css:19-21`, `modules/bots/orbs.ts:76` | Shimmer as a gradient layer moved with `transform`, or a still highlight under reduced load | [C]; cost [?] |
| 9 | Per-second UI clocks and polls (cards, children, conversation, new session, live details): only a cost if their draws touch layout; check the signature gates | `card.ts:87`, `children.ts:97`, `conversation.ts:389`, `session/new.ts:91`, `host/live/details.ts:199` | Gate on visibility and on text change | [?] |
| 10 | **`hx:state`/`hx:layout` fan-out**: details painters, dock `layoutRow`, notices, `squircle.resnapSoon` all run on every state change, including `right` and `left` toggles | `modules/bots/details.ts:99`, `session/details.ts:281-282`, `dock/index.ts:855-856` | Gate on `changed` keys | [C] |

Renderer note (does not change with code): if Diagnostics shows the CPU renderer, a smooth 60 is the achievable target, not 120 (STANDARDS section 6); the transform/opacity work still matters because it makes a busy main thread stop mattering on the GL path.

## D. The smooth-motion pass: a plan a builder can execute

### D.1 Shared primitives (build once, in `components/`, export on the kit)

| Primitive | What it does | Reuse |
|---|---|---|
| `flip(targets, mutate, opts)` | records `getBoundingClientRect` of each target (one read), runs `mutate()` (the state/layout change, applied for real), reads again (one read), plays `translate`/`scale` from the old to the new place with WAAPI on `--dur-3`/`--ease-drawer`; reduced motion: `--dur-dip` opacity dip. Never animates width/left | Generalise `flipFrom` (`modules/bots/new-bot.ts:149-157`) and `cards/motion.ts` |
| `presence(el, {enter, exit})` | one element that enters and exits with transform/opacity, then sets `visibility:hidden` (never `hidden`/`display:none` while the transition runs, never removes an orb); used by pane, scrim, palette, go-to, dialogs, tab lists | Model: `.bt-sheet` (`bots.css:75-81`), `.hx-list` (`shell.css:112-116`) |
| `drawer(el, {side})` | `presence` for a side pane: fixed width, `translateX(100%)` to `none`; owns the scrim | Replaces `.hx-right` width travel |
| `dialogPresence(dialog)` | `<dialog>`: `@starting-style` for the entry (card AND `::backdrop`), and an exit that waits for `transitionend` before `close()`; one animation, not two (`dialog.css:11` + `shell.css:185`) | `@starting-style` is already used at `composer.css:17` |
| `shiftWith(layout)` | on `hx:layout`, FLIPs the title pill, `.bt-col`, composer zones, dock, notice, from the old to the new centre in one pass | uses `flip` |
| `motion tokens` | durations `--dur-*`, easings `--ease-*`, one `--ease-drawer` for panels, one `--ease-spring-lin` (a sampled `linear()` spring, compositor on WebKitGTK 2.54+) | `tokens.v7.css:219-235` |

### D.2 Design-system rules to add (`docs/kit/RULES.md`, as R-motion rules with a check each)

1. Only `transform`, `opacity` (and `filter` only on small leaves) animate. Never width, height, left, top, right, margin, padding, `background-position`, `clip-path`, `mask` or an inherited custom property.
2. Every duration and easing is a token. No literal `200`, `160`, `260`, `cubic-bezier(...)` in CSS or in `animate()` (lint: grep in `kit.guard.test.ts`). The v6 `--ease` is retired from v7 code.
3. Every state change that moves layout is FLIPped or has a presence transition (a pane, a drawer, a column shift, a toast, a tab switch, a list row insert/remove).
4. Every surface that enters also exits (menus, dialogs, palette, toasts, panes, scrims). Exits use `visibility`, not `hidden`/`display:none`, until `transitionend`.
5. No more than one motion of a kind per element (a dialog does not run two keyframe sets).
6. A moving or scrolling element carries no `mask-image`, `clip-path` or inherited animated property; edge fades are overlay strips (E).
7. Reduced motion is a short opacity dip (`--dur-dip`, 160 ms), never a snap and never a freeze; layout and dialogs included.
8. Nothing reads layout (`getBoundingClientRect`, `getComputedStyle`, `offsetWidth`) inside a transition, a ResizeObserver, a scroll handler or a `transitionend` handler except through the shared primitives.
9. A frame budget per interaction (D.4) is a blocking check, like `lab:check`.

### D.3 Measurable check (lab/harness; add to `tests/perf/scenarios.js` and the e2e lab)

Scenarios to add: `panel-toggle` (click the title pill 4x, bot chat with 20 messages), `sidebar-toggle`, `tab-list-switch`, `dialog-open-close` (Settings, Store), `settings-scroll`, `conv-scroll`, `menu-open`, `palette-open`.
Variants to add next to the existing ones (`variants.mjs`): `no-resnap` (stub `squircle.resnap`), `no-sb-alpha` (`--sb-a` fixed), `no-masks` (exists as `no-mask`), `no-orb-idle`.

For each scenario record, in the page, per frame:

- rAF deltas (`performance.now()` in a rAF loop), long tasks (`PerformanceObserver('longtask')`), and `performance.mark` at the click and at the last frame;
- **per-frame position of every element that should move** (`getBoundingClientRect` read **after** the run from a recorded `ResizeObserver`/rAF log, not in the loop: record `getAnimations()` for composited properties and a final `getBoundingClientRect` for end state; for layout-driven motion sample with `elementFromPoint`-free `getBoundingClientRect` in a post-pass of a second identical run).

Fail when:

- any frame delta is above **20 ms** at 60 Hz (**10 ms** at 120 Hz) during the transition, or more than 5% of frames are above budget, or any long task above 50 ms;
- the first visible change is more than **one frame** after the input event (catches the rAF hop and the 170 ms blank);
- an element that must move has **a one-frame jump larger than N = 24 px** (or more than 40% of its total travel in one frame) at any frame of the transition, or **no intermediate position at all** (a snap): the title pill, `.bt-col`, composer, dock, pane, toast must each show at least 5 intermediate positions over the transition;
- an element changes size more than once during a transition (the pane reflowing, the composer snap), except by the transform;
- a transition contains width/left/margin/height/background-position in `getAnimations()` keyframes or registered-property transitions (a static check on `getComputedStyle().transitionProperty` of the movers);
- `prefers-reduced-motion` run: every mover still shows an opacity dip, not a snap.

Run it in Chromium (CI, deterministic), and on the real WebKitGTK harness for the numbers that matter. Diagnostics adds a line: `prefers-reduced-motion`, the renderer policy, and the measured p95 frame time of the last interaction.

### D.4 Order of work, by what the owner sees

0. **Scrolling** (Section E first, as the coordinator asked): dialog page and every `.ui-scroll` mask to overlay strips; `--sb-a` non-inherited; squircle re-snap off `transitionend`.
1. **The panel and the title pill** (A.3 steps 1-4): the click, the title, the pane, the column and composer, the toast. This is the complaint's centre; ship it with the `panel-toggle` check.
2. **The sidebar toggle, the Sessions/Bots tab switch (a real thumb, or a FLIPped pill) and the list cross-fade.**
3. **Dialogs: entry and exit for Settings, Store, Keys, New bot, palette, go-to.** One `dialogPresence`.
4. **Reveal motion**: disclosures, tool rows, queue fold, card content (chevrons move today, content does not); the new-bot handoff pattern as the model.
5. **Idle cost**: orbs paused or 15 Hz at rest, shimmer as a transform, clocks gated (C.1, C.8-C.9).
6. **Reduced-motion pass**: replace every snap with a 160 ms dip; the Diagnostics line.
7. **Lint and checks** (D.2 rules in `kit.guard.test.ts`, D.3 in CI).

### D.5 What to measure before building (an hour)

1. `matchMedia('(prefers-reduced-motion: reduce)').matches` on the owner's machine (Diagnostics, one line).
2. The `webkit://gpu` line from Diagnostics (renderer policy, vblank), to know if the owner is on the CPU path.
3. A frame probe around a title-pill click on the real build (rAF deltas, long tasks, `performance.mark` at click, at `hx:layout`, at first rAF after): shows the real stall behind the 170 ms gap, and which frame loses the header buttons.
4. Harness variants `orbs-static`, `no-squircle-clip`, `no-mask`, `no-resnap` on `panel-toggle` and `settings-scroll`: ranks C.1, C.3-C.5 with numbers.

## E. Masks on scrolling or animating elements (scroll jank, Settings dialog)

New evidence: scrolling the Settings General page updates every 6-8 frames (100-130 ms, 40-240 px jumps), with a fade at the bottom and none at the top.

### E.1 Every mask on a scrolling or animating element

| file:line | Element | What it does | Scrolls / animates? | Note |
|---|---|---|---|---|
| `components/v7/dialog/dialog.css:34-36` | `.k7-dialog__page` (Settings page, the large dialog's page) | static `mask-image: linear-gradient(currentColor calc(100% - 28px), transparent)`, bottom fade only | **scrolls** (`overflow-y:auto`), always masked, even when nothing lies beyond | **No top fade, no flags**: the page is not `.ui-scroll`, so `scroll-edges.ts` never marks it. This is the screen in the recording |
| `components/scroll.css:55-62` | every `.ui-scroll` (non-ground) with `data-more-top/bottom` | vertical edge mask (two layers: fade and bar column) | **scrolls**; the flag flips on first scroll, so the mask **appears mid-scroll** (a layer rebuild in the first frames) | users: sidebar lists `index.html:29-30` (**also `transform`+`opacity` transitions**, `shell.css:112-116`), `menu.ts:28`, `pane.ts:53` (sheet), `session/details.ts:211`, `setup-page.ts:48`, `new-bot-dialog.ts:93`, **`new-group.ts:116` (its padding animates with `--hx-dock-space`, the pathology `session.css:10-15` describes)** |
| `components/scroll.css:63-70` | `.ui-scroll--x` strips: code blocks, tables, diff columns, well `pre`, tabs | left/right mask | scrolls sideways | `markdown.ts:340,365`, `diff-view.ts:27,33`, `well.ts:23` |
| `components/scroll.css:71-78` | `.ui-scroll--both` | both fades intersected (`mask-composite`) | scrolls | the most expensive mask |
| `components/scroll.css:79` | `.ui-scroll--bare` rail | mask size 0 for the bar column | scrolls | `index.html:37` |
| `components/v7/composer/composer.css:71-76` | `.k7-composer__wave`, `.k7-composer__heard` | horizontal edge mask | **animates** (a canvas wave, words sliding) while dictating | plus `k7-word-in` with `filter: blur(4px)` per word (`:83`) |
| `modules/session/session.css:10-15`, `bots.css:160-166` | conversations | **already fixed**: ground strips (`.ss-view::after`, `.bt-room::after`), top strip `::before` opacity from `data-more-top` | n/a | the pattern to copy |
| `components/v7/dialog/dialog.css:44` | `.k7-dialog__body[data-wide]` (Store, Keys) | no mask, no fade at all | scrolls | **inconsistent**: no fade on either edge |

No `backdrop-filter`, no `filter` on a static element, no other `mask` or `clip-path` on a scroller. (`clip-path: path()` is on every squircle-bound element, C.3.)

### E.2 Why the dialog page stutters (read, with an inference to confirm)

- The page is a masked scroller: WebKit has to composite the scrolled content through a mask for every scroll offset, and a masked layer cannot take the fast scroll path; on the CPU renderer there is no threaded scrolling at all (`docs/research/120hz.md` section 2), so each wheel step is a main-thread repaint of the whole 900x700 page area through a mask [I; the repo measured the same mask on the conversation as "twice the frame time", `session.css:10-15`].
- On top of that, every row of the page is squircle-bound (clip-path pseudo-layers, C.3), and a scroll step moves them all; hover fills start and end `transitionend`s as rows pass under the pointer, each of which fires the global re-snap (C.5): a full `getBoundingClientRect` pass and path rewrites about every 100-130 ms, **the cadence of the observed scroll updates** [I; to confirm with the `no-mask` / `no-resnap` / `no-squircle-clip` variants on `settings-scroll`].
- The `::backdrop` scrim (`shell.css:184`, `settings.css:8`) and the dialog's `box-shadow` (light theme only) are static and not repainted by a scroll inside the card: unlikely suspects.

### E.3 The replacement pattern (overlay strips, no mask)

Same idea as `session.css:10-15`, made generic so it is one rule for every scroller:

```css
/* components/scroll.css: a frame around a scroller; strips of the surface's own colour, never a mask */
.ui-scroll-frame { position: relative; min-height: 0; display: flex; flex-direction: column; --scroll-ground: var(--bg-2); }
.ui-scroll-frame::before, .ui-scroll-frame::after {
  content: ""; position: absolute; left: 0; right: var(--scroll-size); height: var(--scroll-fade); pointer-events: none; z-index: 1;
  opacity: 0; transition: opacity var(--dur-1) var(--ease-out);
}
.ui-scroll-frame::before { top: 0;    background: linear-gradient(var(--scroll-ground), transparent); }
.ui-scroll-frame::after  { bottom: 0; background: linear-gradient(transparent, var(--scroll-ground)); }
.ui-scroll-frame:has(> .ui-scroll[data-more-top])::before    { opacity: 1; }
.ui-scroll-frame:has(> .ui-scroll[data-more-bottom])::after  { opacity: 1; }
```

- Strips sit on the **frame**, not the scroller, so they never scroll or re-rasterise with the content; only opacity changes, and only when a flag flips. `right: var(--scroll-size)` keeps the bar's column unfaded (what the mask's second layer did); a `--bare` scroller uses `right:0`.
- **One edge rule for both edges**: top and bottom use the same height and the same flag logic, so a scrolled page has both fades, matching the conversations (`session.css:13-15`).
- Every user supplies its ground: `--scroll-ground` is **required** (a lab/guard check fails a `.ui-scroll-frame` that does not set it), because a strip must match the surface under it: sidebar `--bg-1`, ground/conversation `--bg-2`, pane and large dialog `--bg-pane`, menus `--bg-3`, setup page the page ground.
- Scrollers that are `position:absolute; inset:0` children of a view (sidebar lists, `bt-new-scroll`) put the strips on their parent, as `.ss-view` does.
- Replace the whole `components/scroll.css:55-79` block, drop `--fade-*` and `--mask-solid` for scrollers, and have `scroll-edges.ts` keep writing the same four flags (unchanged).
- A sideways strip (code, tables, tabs) gets the left/right equivalents on the frame's `::before/::after` with `data-more-left/right`.
- Dictation (composer.css:71-76): the wave and words move under a fixed overlay strip in the box's colour, no mask; drop `filter: blur` from `k7-word-in` (opacity + `translateY(var(--sp-1))` only).

### E.4 What the dialog page needs specifically

- Ground: `.k7-dialog[data-variant="large"] { --sq-bg: var(--bg-pane) }` (`dialog.css:21`), so `--scroll-ground: var(--bg-pane)`; Store/Keys (`wide`, `--bg-pane`, `dialog.css:42`) the same.
- Markup (`components/v7/dialog/dialog.ts:29`): wrap the page in `<div class="k7-dialog__pageframe ui-scroll-frame">` (flex `1 1 auto`, `min-width:0`, `min-height:0`; in the narrow column layout, `dialog.css:25-32`, it keeps its flex slot) and put `.k7-dialog__page` inside it with the **`ui-scroll` class** (so `scroll-edges.ts` sets `data-more-top/bottom` on it; today it has no flags, which is why there is no top fade) and `height:100%`. The dialog itself cannot carry the strips: its `::before/::after` already draw the squircle fill and line (`corners.css:115-116`).
- Strip height: the board-14 bottom fade is 28 px (`--sp-6 - --sp-1`, `dialog.css:36`); use `--scroll-fade` (16) for both strips like every other scroller, or add a `--scroll-fade-l` token of 28 for dialogs: **decided without a board**, list it.
- Keep `overscroll-behavior: contain`; remove the `mask-image` pair (`dialog.css:35-36`); apply the same to the Store/Keys body (`dialog.css:44`), which has no fade today.
- The scrim: leave as is (static); give it an entry (D.1 `dialogPresence`) so the card and scrim arrive together.

### E.5 Measurable scroll check (lab and harness)

Scenario `settings-scroll` (and `conv-scroll`, `sidebar-scroll`, `menu-scroll`), CSS reduced motion off:

1. Open the page with enough content (Settings General, Models; a 60-message thread; 30 rows in the sidebar).
2. Programmatic smooth scroll: `el.scrollTo({ top: max, behavior: 'smooth' })`, or 40 scroll steps of 120 px at 16 ms through the native driver (as `__perfNative('resize')` does for resize).
3. Record per rAF: `t`, `el.scrollTop`, plus `performance.now()` deltas and long tasks.
4. **Fail** when: the share of frames where `scrollTop` changed is below **90%**; any frame delta exceeds **20 ms** (60 Hz) or **10 ms** (120 Hz); any `scrollTop` change between consecutive frames exceeds **2x the median step** (a stall that then catches up shows as a jump); any long task above 50 ms; `getComputedStyle(el).maskImage !== 'none'` on a scroller (static guard, instant); a `.ui-scroll` without a `.ui-scroll-frame` and `--scroll-ground` (static guard).
5. Variants: `no-mask`, `no-squircle-clip`, `no-resnap`, `no-sb-alpha`: the table of p95 frame time per variant is the proof of which of E.2's causes mattered, and the numbers that go in the commit message.

## F. Items that could not be established

- The owner's actual renderer, refresh rate and reduced-motion state (D.5 1-2).
- The size of the main-thread stall at click, and which frame loses the header buttons (D.5 3).
- How much of the 15-30 fps cadence is the recorder: the orb alternate-frame policy (C.1) alone would produce a 30 fps ceiling, so a 15-30 fps stream is consistent with the app, not only the recorder.
- Whether WebKitGTK reports reduced motion from `gtk-enable-animations` (not verified in WebKit source).
