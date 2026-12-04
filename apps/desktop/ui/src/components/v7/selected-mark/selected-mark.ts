/* SelectedMark: its view (typed props to markup) and its contract. Its look is selected-mark.css, its behaviour behaviour.ts, its stories
   and tests stand beside it (docs/kit/RULES.md). */
import { kitAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

/* ── SelectedMark (Q-10): a chosen item's mark, in place of accent rings copied per picker. contour (D, bot looks): a neutral ring round
   the face's own outline; tile (A, elsewhere): one grey tile per group that slides to the chosen item ── */
export const SELECTED_MARK_VARIANTS = ['contour', 'tile'] as const;
export type SelectedMarkVariant = typeof SELECTED_MARK_VARIANTS[number];
export interface SelectedMarkOpts {
  variant: SelectedMarkVariant;
  /** contour: what it marks, as trusted kit markup, any face (an orb, an SVG, a canvas, a colour dot); a tile marks no face */
  face?: U<string>;
  /** the face is a circle (a colour swatch): the ring is an outline on its round box, with no filter */
  round?: U<boolean>;
  /** marked on its own; otherwise it is marked while an item around it is chosen (aria-checked, aria-selected, aria-pressed, data-selected) */
  on?: U<boolean>;
  attrs?: U<Attrs>;
}
export function selectedMark(o: SelectedMarkOpts): string {
  const tile = o.variant === 'tile';
  return '<span class="k7-selmark"' + kitAttrs('SelectedMark', { 'data-variant': o.variant, 'data-round': o.round ? '' : null, 'data-on': o.on ? '' : null, 'aria-hidden': tile ? 'true' : null, ...(o.attrs ?? {}) }) + '>' + (tile ? '<i class="k7-selmark__piece"></i>'.repeat(3) : o.face ?? '') + '</span>';
}

/** what SelectedMark promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
export const contract = defineContract<SelectedMarkOpts>({
  name: 'SelectedMark',
  folder: 'selected-mark',
  layer: 'control',
  summary: 'How a chosen item shows it is chosen. Contour: a neutral ring, the surface one step lighter (darker in light), round any face\'s own outline with a gap. Tile: one grey tile per group that slides to the chosen item and takes its width as it goes (not its height, which changes at once).',
  exports: ['selectedMark'],
  props: {
    variant: 'contour: a ring around the face\'s outline; tile: a grey tile behind the chosen item, put once in its group',
    face: 'what it marks, as trusted kit markup: an orb, an SVG, a canvas, a colour dot',
    round: 'the face is a circle: the ring is an outline on its round box, no filter',
    on: 'marked on its own, without a chosen item around it',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: [],
  states: [
    'data-on', 'aria-checked, aria-selected, aria-pressed or data-selected on the item around it', 'data-variant', 'data-round',
    'data-sel-at (the item a tile holds)', 'data-at, data-measured (a tile placed; measured where anchor positioning is missing)'
  ],
  parts: ['k7-selmark__defs', 'k7-selmark__piece'],
  tokens: [
    '--current', '--current-alpha', '--dur-dip', '--dur-motion', '--ease-motion', '--focus-off', '--hl', '--r-pill', '--r-tile', '--sel-gap', '--sel-ground', '--sel-pad',
    '--sel-step', '--sel-w'
  ],
  a11y: 'Drawn only: the item around it carries the choice (a radio\'s aria-checked, a tab\'s aria-selected). Keyboard focus keeps the accent outline, set past the neutral ring so the two never meet. The tile moves with the choice, by pointer, keys or code (where it is measured, code calls kit.syncSelectedMark); reduced motion fades it in.',
  boards: []
});
