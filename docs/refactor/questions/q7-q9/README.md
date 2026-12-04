# Q-7, Q-8, Q-9: before and after renders

Renders of today's v7 kit beside each option, for the owner. Nothing in the app changed. Dark theme unless a row says light. Stills are 2x, clips are 60 fps (the `-slow` ones are the same moment at 1/8 speed, every frame real). Each picture is labelled in the picture.

Rebuild: `src/build-kit.sh <dir>` builds the real kit to a folder outside the repo, then `KIT_DIR=<dir> TMP_DIR=<scratch> node src/render.mjs`. The pages in `src/` draw the kit's own components from its own CSS; they add only the option's override, in a comment.

## Q-7: colour fades on hover, press and focus

Kit values: background and text colour fade over `--dur-1` 120 ms in, `--dur-out` 100 ms out, `ease-out` (`button.css`, `list-row.css`, `option-row.css`).

| File | What it shows | Exact values |
|---|---|---|
| `q7-colour-fades.mp4` (169 KB, 6.8 s) | A pointer sweeps a Button (primary, secondary, ghost), three ListRows and two OptionRows. Left: a) today. Right: b) colour changes at once. | a) the kit as is. b) `transition: none` on `.k7-btn`, `.k7-lrow`, `.k7-orow`. |
| `q7-colour-fades-slow.mp4` (279 KB, 13 s) | The first hover and leave, at 1/8 speed. | same |

Hover is forced on the element when the drawn pointer enters it, so both sides see the same frames.

## Q-8: reel B styling

| File | Rule | What it shows | Exact values |
|---|---|---|---|
| `q8-b2-borders.png` (159 KB) | B2 | A kit card and a Field, dark and light, over a plain ground and an Iris ground. Columns: before, after, a solid-hex reference. | Before: the kit's `--card-line` and `--line-field`, which are the ink (#f5f5f5 dark, #1c1c1c light) at 3.9% / 38% (dark) and 5.1% / 42% (light) alpha. After: pure white (dark) or black (light) at the same alpha. Reference: those alphas flattened over the plain ground to one hex. |
| `q8-b3-palette.png` (94 KB) | B3 | Grey ramp (dark and light) and the three solid Iris tokens, before (today's hex with its OKLCH lightness) and after (lightness re-spaced evenly, hue and chroma kept). The gaps in L are printed. | Dark greys L 16.4, 18.2, 20.0, 23.9, 29.3 (gaps 1.8, 1.8, 3.9, 5.4) become 16.4, 19.6, 22.8, 26.1, 29.3 (3.2 each): bg-2 #121212 to #151515, pane #161616 to #1c1c1c, bg-3 #1f1f1f to #242424. Light greys 95.8, 97.0, 99.1, 100 (gaps 1.2, 2.1, 0.9) become 95.8, 97.2, 98.6, 100: bg-1 #f5f5f5 to #f6f6f6, bg-2 #fcfcfc to #fafafa. Iris L 47.8, 54.0, 69.3 (gaps 6.3, 15.3) become 47.8, 58.5, 69.3: accent #5b5bd6 to #6769e6 (oklch(58.5% 0.184 278)). |
| `q8-b4-gradient.jpg` (109 KB) | B4 | Three gradients as a strip and a disc, sRGB (today) against `in oklch`. | Iris accent-text #8b8dff to accent #5b5bd6; kai #4fc9a8 to nimbus #9252ec; kai to nina #e1274d. `linear-gradient(in oklch 90deg, A, B)`, discs `radial-gradient(in oklch circle at 35% 30%, A, B)`. |
| `q8-b5-icon-stroke.png` (96 KB) | B5 | Six rows of icon plus label at weights 400, 500 and 600, today's 1.5 px stroke beside a stroke matched to the label. Shown at 1.5x zoom. | Geist stem measured at 0.084, 0.106, 0.128 of the size; at 14 px that is 1.18, 1.48, 1.79 px. Today every icon is 1.5 px. Icons are the 16-grid ones (copy, folder, terminal, file, shield, clock), so px equals grid units. |
| `q8-b7-icon-blur.mp4` (42 KB, 1.8 s) | B7 | A real kit Composer. At 0.5 s a turn ends and Stop leaves; at 1.4 s text is typed and Send replaces the voice icon. Three panels: a) today, b) fade only, c) fade and blur. | a) Stop goes at once, Send replaces voice at once. b) 120 ms `ease-out`, Stop also scales to .9, voice icon fades out. c) as b plus `filter: blur(0 to 4px)` on whatever leaves. |
| `q8-b7-icon-blur-slow.mp4` (136 KB, 10 s) | B7 | Both moments at 1/8 speed. | same |

## Q-9: reel A against the kit

| File | Rule | What it shows | Exact values |
|---|---|---|---|
| `q9-a2-press.mp4` (53 KB, 4 s) | A2 | Four controls pressed one after another (Save, Cancel, Add file, Send circle). Three panels: a) today as written, b) today with a mouse over it, c) the reel. | a) `scale(.96)`, 50 ms (`--dur-press`, `--ease-sharp`), no pointer over it. b) the same rule with hover forced. c) `scale(.97)`, 150 ms `ease-out`, in and out. |
| `q9-a2-press-slow.mp4` (96 KB, 7 s) | A2 | The first press and release at 1/8 speed. | same |
| `q9-a3-shake.mp4` (28 KB, 1.3 s) | A3 | A Field with a wrong key. At 0.5 s it is marked wrong. a) today. b) the reel. | a) the kit: hairline `--red` edge over `--dur-out` 100 ms, `--red-text` error line, no shake. b) `translateX` 0, -8, 8, -6, 6, -3, 3, 0 px over 360 ms `ease-in-out`, edge `inset 0 0 0 1.5px var(--red)` and fill `var(--red-soft)` over 120 ms. |

## Things the renders turned up

- **A2, today is not 50 ms with a mouse.** `.k7-btn:hover` sets `transition-duration: var(--dur-1)` as one value, so while the pointer is over a button its press runs over 120 ms, not 50 (computed style: `0.12s`). 50 ms happens only without hover (keys, touch). Panels a and b show both. The same holds for the icon button.
- **B7, the Stop button's exit is instant today.** `composer.css:15` says it fades and scales over `--dur-1`, but `composer.css:68` (`.k7-composer__box > :not(.k7-composer__listen)`) has the same weight and comes later, so Stop only has `opacity 200 ms` in: it appears with a fade and no scale, and leaves at once. Panel b is what line 15 intends. The voice-to-send swap has no animation (`behaviour.ts:27` replaces the markup).
- **B2 changes almost nothing.** The kit already draws every border as the ink at an alpha. The visible gain is against a solid hex (the third column), not against today.
- **B4, the app has no two-colour CSS gradient today.** Its gradients are fades to transparent (bubble sheen, scroll edges, the status sweep), where the blend space does not show. The orb is drawn by a shader, not CSS. So the examples use the kit's real colours (Iris tokens, bot colours from DESIGN-SYSTEM 18.1) as the gradients the rule would apply to.

## Approximations

- B3 holds each token's hue and chroma and moves only lightness; the accent itself moves (#5b5bd6 to #6769e6). Keeping the accent fixed and re-spacing only the others is a choice for the owner. Light-theme Iris text #4546c8 is shown with the dark ones to span the range.
- B2 "Iris ground" is `color-mix(accent 38%, --bg-2)` with the card fill `color-mix(accent 26%, --bg-3)`; it stands for a coloured surface, no kit surface is that colour.
- B5's matched stroke assumes Geist at 14 px, the kit's row label size.
- Hover and press are forced with the browser's pseudo-state tool and the pointer is drawn on top, so frames are repeatable; there is no real mouse.
- Clips step every animation by hand (paused, then seeked), so timing is exact, not measured from a live frame rate.
