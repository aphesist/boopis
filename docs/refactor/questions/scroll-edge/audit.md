# Edge-position audit (L-scroll-11)

Every scroller in the app on 4 Dec (branch w35/light at 6312f6a1), what its edges do now, and what is wrong against the target:
an edge starts at the scroller's visible edge, sits under a sticky header and above a composer zone, keeps the scrollbar's column
clear, is the same at the top and the bottom (28 px, Q-1), and shows only while content lies beyond it. Found by reading the code
(`ui-scroll`, `scrollClass`, and every `overflow: auto|scroll` in the CSS), checked against the running app for the three that the
shots cover. Paths are under `apps/desktop/ui/src/`. P3 moves each row onto `kit.scrollFrame`.

What "kit mask" means below: `.ui-scroll` with no `--ground` gets `components/scroll.css:55-79`, a `mask-image` on the scroller
itself, 16 px (`--scroll-fade`), top and bottom alike, shown only with content beyond (scroll-edges.ts's flags), with the bar's column
kept out of the mask. It is mispositioned nowhere, but it is a mask on the scroller (R5, L-scroll-2) and it is 16 px, not 28.

| # | Scroller | file:line | Edges now | What is wrong |
|---|---|---|---|---|
| 1 | Session chat (`.ss-scroll`) | `modules/session/conversation.ts:712`, `session.css:16-22` | Strips of `--bg-2`: top 16 px (opacity on the flag); bottom 16 px fade plus solid ground down to the window's foot | Top/bottom mismatch in kind: the bottom strip is **always shown**, also at the end of the thread. Both strips run `left: 0; right: 0`, **over the scrollbar's column**. 16 px, not 28. The bottom is placed right (above the composer zone) |
| 2 | Bot chat and room (`.bt-scroll`) | `modules/bots/room.ts:95`, `group-room.ts:63`, `bots.css:162-166` | Bottom strip of `--bg-2`, 16 px fade plus solid ground, z-index 2; **no top edge** | **Top/bottom mismatch** (no top fade at all: the cut is a straight edge). Bottom **always shown**, **over the scrollbar's column**. 16 px |
| 3 | Settings page (`#hx-settings-page`, `.k7-dialog__page`) | `components/v7/dialog/dialog.css:34-36` | Bottom-only `mask-image` on the scroller, 28 px | **Mask on the scroller** (R5; L-scroll-1). **No top edge**. **Always shown**, also at the end. The mask covers the whole box, **so the scrollbar's thumb fades too**. The bar is not a `.ui-scroll` |
| 4 | Store body (`#hx-store .k7-dialog__body`) | `modules/shell/dialogs.ts:51`, `dialog.css:44` | None | **No edge at either end** (L-scroll-3): content is cut by a straight line under the head and at the foot |
| 5 | Keyboard shortcuts body (`#hx-keys-card .k7-dialog__body`) | `modules/shell/dialogs.ts:23`, `dialog.css:44` | None | As 4 (L-scroll-3) |
| 6 | Sidebar lists, Sessions and Bots tabs (`.hx-list`) | `index.html:29-30`, `modules/shell/shell.css:110-116` | Kit mask | Mask **on an element that moves** (the tab switch transitions its `transform` and `opacity`: R5, L-sidebar-2). 16 px |
| 7 | Rail (`.hx-rail`, bare) | `index.html:37` | Kit mask, no bar | Mask on the scroller (R5). 16 px. Otherwise placed right (no bar to keep clear) |
| 8 | Details panel body (session) | `modules/session/details.ts:211` | Kit mask | R5, 16 px |
| 9 | Pane body (bot details, mods, the right panel's tabs) | `components/v7/pane/pane.ts:53` | Kit mask | R5, 16 px |
| 10 | Menu list | `components/v7/menu/menu.ts:28` (`inset: 'both'`) | Kit mask | R5, 16 px. The track is inset at the curve, the mask is not: the fade starts at the box's edge, above the first row's inset |
| 11 | Command palette list (`.k7-cpal__list`) | `components/v7/command-palette/command-palette.ts:59`, `command-palette.css:14` | None (plain `overflow-y: auto`, not a `.ui-scroll`) | **No edge at either end**; not the kit's scroller |
| 12 | Dock panel (`.k7-dock__panel`, sticky `.k7-dock__head`) | `components/v7/dock/dock.css:48-54` | None (plain `overflow-y: auto`) | **No edge**; content passes under the sticky head with a straight cut. The one sticky header in the app: its top edge must sit **under the head** (`sticky` option) |
| 13 | New bot dialog card | `modules/bots/new-bot-dialog.ts:93` | Kit mask on the dialog card itself | Mask on a dialog surface that enters and exits (R5); the mask also fades the card's own corners and the dialog head when it scrolls |
| 14 | New group scroller (`.bt-new-scroll`) | `modules/bots/new-group.ts:116`, `bots.css:22` | Kit mask | R5, 16 px |
| 15 | Setup page body (first run steps) | `components/v7/setup-page/setup-page.ts:48`, `setup-page.css:22` | Kit mask | R5, 16 px. (Onboarding is locked by the feature track: P3 waits for the lock) |
| 16 | Setup page in flow, and below 720 px (`.k7-setup` itself) | `setup-page.css:34`, `:41` | None (plain `overflow-y: auto`) | **No edge** (locked area, as 15) |
| 17 | Stub view (`.hx-stub`) | `modules/shell/shell.css:195` | None | No edge; a placeholder for a module that failed to mount, rarely seen |
| 18 | Sideways: code blocks, tables, wells, diffs | `components/markdown.ts:340`, `:365`; `components/v7/well/well.ts:23`; `components/v7/diff-view/diff-view.ts:27`, `:33` | Kit mask, left and right | Horizontal: outside this frame's one configuration (vertical, 28 px). R5 still applies to them; left for a horizontal variant if the owner wants one |
| 19 | Text inputs: Field (multiline), Composer text | `components/v7/field/field.css:22`, `components/v7/composer/composer.css:21` | None | Not a reading scroller: a caret area that grows to a cap. No edge wanted; listed so nothing is missed |
| 20 | Well thread (a short scroll inside a card) | `components/v7/well/well.ts:14`, `well.css:23` | Kit mask | R5, 16 px |

## Summary

- **Wrongly placed today:** both chats draw their strips over the scrollbar's column (1, 2); the Settings mask fades the thumb (3).
- **Top and bottom do not match:** the session chat (top fades on the flag, bottom always), the bot chats and Settings (bottom only).
- **Always shown, also at the end:** the chats' bottom strips and the Settings mask (1, 2, 3).
- **No edge at all:** the Store, the Keyboard dialog, the palette, the dock panel, the setup flow and the stub (4, 5, 11, 12, 16, 17).
- **Under a sticky header:** only the dock panel has one (12); nothing places an edge under it today.
- **Mask on a scroller or a moving element (R5):** every `.ui-scroll` that is not `--ground` (6-10, 13-15, 18, 20) and Settings (3).
- **Edge height:** 16 px everywhere except Settings (28 px); the target is 28 px everywhere (Q-1).

## Before and after (webkit-cpu, 2x)

`chat-before.png` / `chat-after.png`, `settings-before.png` / `settings-after.png` (Keyboard page), `store-before.png` /
`store-after.png`: today, then `kit.scrollFrame` put around the same scroller by the harness variant `edge-frame`
(`tests/perf/edge-variants.mjs`; no screen edited). webkit-cpu cannot draw backdrop-filter, so the frame's check gives the strip
there. The bar is held showing in every shot (`data-scrolling`, `--sb-a: 1`). Made by `src/frame-shots.mjs`.

- `chat-after-start.png`, `chat-after-end.png`: the chat at its start (bottom edge only) and its end (top edge only).
- `chat-bar.png`, `chat-start-bar.png`, `chat-end-bar.png`, `settings-bar.png`, `store-bar.png`: the scroller's right 160 px at
  full height, before beside after (`src/bars.py`). At the chat's end today's always-on bottom strip covers the thumb (row 1:
  "over the scrollbar's column"); with the frame the thumb shows to the scroller's foot.
