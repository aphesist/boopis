# Q-10 inventory: how the app marks a selection today

Read from `apps/desktop/ui/src` on `lw/q10` (based on `w35/light`, 3411493a). Selection means chosen, current, pressed or open, not hover and not focus. Paths are under `apps/desktop/ui/src/`.

`--focus` is the accent text colour (`#8b8dff` dark, `#4546c8` light, `styles/tokens.v7.css:40,112`), so "the accent ring" and "the focus ring" are the same colour.

## 1. Accent ring or outline that marks a selection (what L-code-17 replaces)

| # | File:line | Selector | Kit part | How the ring is drawn | Focus-visible today | Same look as focus? |
|---|---|---|---|---|---|---|
| 1 | `components/v7/swatches/swatches.css:9` | `.k7-swatches__item[aria-checked="true"]` | Swatches. Used by the New bot popup's shape grid and colour swatches and by the bot look editor (`modules/bots/look-picker.ts:72`) | `box-shadow: 0 0 0 var(--focus-w) var(--focus)`: a 2 px circle in the focus colour, flush on the 28 px item. Always a circle, whatever the shape inside | `swatches.css:10`: 2 px `--focus` outline, 2 px out | **Yes.** Same colour and width, 2 px further out. Focused and selected merge into one 4 px band (q10-shapes.png, "today") |
| 2 | `components/v7/tiles/tiles.css:16` | `.k7-tiles__tile[aria-pressed="true"]` | Tiles (onboarding goals, `modules/onboarding/bots.ts:75`) | `box-shadow: inset 0 0 0 2px var(--tile-bot, var(--accent))` and a 10% tint of the same colour | `tiles.css:17`: 2 px `--focus` outline drawn inside (offset -2) | **Nearly.** Same place, same width. With no bot colour the ring is `--accent` `#5b5bd6` against focus `#8b8dff` |
| 3 | `components/v7/tiles/tiles.css:49` | `.k7-tiles__lab[aria-expanded="true"]` | Tiles, labs variant (first run's plan and key picker, `modules/onboarding/setup.ts:375-377`) | `box-shadow: inset 0 0 0 var(--focus-w) var(--accent)` and an 8% accent tint | `tiles.css:50`: 2 px `--focus` outline inside | **Nearly**, as row 2 |
| 4 | `components/orb.css:11` | `.ui-orb-btn[aria-pressed="true"], .ui-orb-btn[aria-current="true"]` | ad hoc (v6 library) | `box-shadow: 0 0 0 1.5px var(--brass)` | `orb.css:10`: 2 px `--focus` outline, 3 px out | Different colour. **Dead today**: `orbButton` (`modules/bots/orbs.ts:84`) has no callers, and nothing sets `aria-pressed` on `.ui-orb-btn` |

## 2. Accent marks of a selection that are not rings

| File:line | Selector | Kit part | Mark | Focus-visible |
|---|---|---|---|---|
| `components/v7/dock/dock.css:32` | `.k7-dock__orb[aria-current="true"]::after` | Dock | a 4 px `--accent-text` dot under the open bot | `dock.css:24`: `[data-focus]` (the dock's roving focus) draws a 2 px `--focus` outline, `--gap-xs` out. Distinct |
| `components/v7/option-row/option-row.css:10,14` | `.k7-orow[aria-checked="true"] .k7-orow__ring` | OptionRow | the radio's dot (5 px inset) or check tile in `--accent-mark`; the row also gets `--current` (line 8) | `option-row.css:27`: outline inside. Distinct |
| `components/v7/ask-card/ask-card.css:34` | `.k7-ask__choice[data-chosen] .k7-ask__letter` | AskCard | the letter tile filled `--accent` | `ask-card.css:31`: outline inside. Distinct |
| `components/v7/icon-button/icon-button.css:12` | `.k7-ib[aria-pressed="true"]` | IconButton | the glyph in `--accent-text` | `base.css:14`. Distinct |
| `components/v7/menu-row/menu-row.css:13` | `.k7-mrow__check` | MenuRow (the Theme select's menu in Appearance) | an `--accent-text` check | `menu-row.css:20`: outline inside plus `--hover`. Distinct |
| `components/v7/card/card.css:36-37` | `.k7-row[aria-checked="true"] > .k7-row__check` | Card row (checkbox rows) | an `--accent-text` check | `card.css:38`: outline inside. Distinct |
| `components/v7/switch/switch.css:12` | `.k7-switch[aria-checked="true"]` | Switch (Appearance's Dock rows) | the track filled `--accent` (an on/off state more than a selection) | `base.css:14`. Distinct |

## 3. Selections already marked with a neutral fill, no ring

These already do what option A describes.

| File:line | Selector | Kit part | Mark |
|---|---|---|---|
| `components/v7/segmented/segmented.css:13` | `.k7-seg__item:is([aria-checked="true"], [aria-selected="true"])` | Segmented: every Appearance row except Theme (Corners, Interface size, Rail size, Window controls), and the Sessions/Bots tab marker (Q-3, `data-variant="tabs"`). The upright rail switch uses it too (lines 22-24) | `--seg-on`: `--current` in dark (`tokens.v7.css:70`), a raised `--bg-3` pill with `--seg-on-sh` in light (`tokens.v7.css:142-143`). Focus: `segmented.css:15`, inside |
| `components/v7/rail/rail.css:12` | `.k7-tile[aria-current="page"]` | Rail | `--current`. Focus: `base.css:14` |
| `components/v7/command-palette/command-palette.css:21` | `.k7-cpal__row[aria-selected="true"]` | CommandPalette | `--current` (keyboard selection inside a listbox) |
| `components/v7/dialog/dialog.css:22` | `.k7-dialog__navrow[aria-current="page"]` | Dialog nav (Settings pages) | `--current`. Focus: `dialog.css:24`, inside |
| `components/v7/list-row/list-row.css:25` | `.k7-lrow[data-current]` | ListRow (sidebar) | `--current`. Focus: `list-row.css:27`, inside |
| `components/v7/option-row/option-row.css:8` | `.k7-orow[aria-checked="true"]` | OptionRow | `--current` (plus the accent dot, section 2) |
| `components/v7/chip/chip.css:10,12` | `.k7-chip[data-chosen]` | Chip | inverted `--selected` fill; the mode chip uses `--current` |
| `components/markdown.css:62` | `.ui-codeblock [data-code="wrap"][aria-pressed="true"]` | ad hoc (v6 markdown) | `--current` |

Appearance today has no ring: Theme is a select (its menu marks the value with an accent check), the other look rows are Segmented, and the Dock rows are Switches.

## 4. Where focus-visible has its own look

- Global: `components/v7/base.css:14`, a 2 px `--focus` outline 2 px out (`--focus-w`, `--focus-off`, `tokens.v7.css:326-327`). `base.css:17` hides it after a pointer press.
- Drawn inside the item (offset `-var(--focus-w)`) so it stays in a track or a turn: `segmented.css:15`, `list-row.css:27`, `option-row.css:27`, `menu-row.css:20` (plus `--hover`), `card.css:23,38,44,56`, `tiles.css:17,50`, `ask-card.css:31`, `dialog.css:24`, `turn-foot.css:16`, `system-line.css:15`, `pane.css:33`, `disclosure.css:9`, `diff-view.css:9,14,19`, `hover-bar.css:12`, `menu.css:35`.
- Its own outline on a wrapper or with its own offset: `field.css:34` (`:focus-within` on the box), `field.css:55`, `well.css:10,25` (`:has()`), `queue.css:14`, `swatches.css:10`, `dock.css:24` (`[data-focus]`, the dock's roving focus, `--gap-xs` out).
- Outside the v7 kit: `components/corners.css:84`, `components/orb.css:10,30`, `components/markdown.css:33,69`, `modules/shell/shell.css:218`, `modules/session/session.css:37`, `modules/bots/bots.css:49,133`.

## Count by kind

| Kind | Count |
|---|---|
| Accent ring or outline marking a selection | 4 (3 live: Swatches, Tiles, Tiles labs; 1 dead: v6 orb button) |
| Accent mark that is not a ring (dot, filled radio, letter tile, glyph, check, switch track) | 7 |
| Neutral fill, no ring | 8 |
| Focus-visible looks | 1 global, 21 drawn inside (file:line entries), 7 own outlines in the kit, 9 outside the kit |

The live accent rings that share their look with focus: Swatches (row 1, the same colour and width) and both Tiles rows (the same place and width).
