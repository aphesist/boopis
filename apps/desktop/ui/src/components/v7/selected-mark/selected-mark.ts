/* SelectedMark: its view (typed props to markup) and its contract. Its look is selected-mark.css, its behaviour behaviour.ts, its stories
   and tests stand beside it (docs/kit/RULES.md). */
import { kitAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

/* ── SelectedMark (Q-10, the owner, 4 Dec): how a chosen item shows it is chosen, in place of an accent ring copied onto each picker.
   contour (D, bot looks): a neutral ring that follows the face's own outline with a gap; the face itself does not change ── */
export const SELECTED_MARK_VARIANTS = ['contour'] as const;
export type SelectedMarkVariant = typeof SELECTED_MARK_VARIANTS[number];
export interface SelectedMarkOpts {
  variant: SelectedMarkVariant;
  /** what it marks, as trusted kit markup: any face (an orb, an SVG, a canvas, a colour dot) */
  face?: U<string>;
  /** the face is a circle (a colour swatch): the ring is an outline on its round box, with no filter */
  round?: U<boolean>;
  /** marked on its own; otherwise it is marked while an item around it is chosen (aria-checked, aria-selected, aria-pressed, data-selected) */
  on?: U<boolean>;
  attrs?: U<Attrs>;
}
export function selectedMark(o: SelectedMarkOpts): string {
  return '<span class="k7-selmark"' + kitAttrs('SelectedMark', { 'data-variant': o.variant, 'data-round': o.round ? '' : null, 'data-on': o.on ? '' : null, ...(o.attrs ?? {}) }) + '>' + (o.face ?? '') + '</span>';
}

/** what SelectedMark promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
export const contract = defineContract<SelectedMarkOpts>({
  name: 'SelectedMark',
  folder: 'selected-mark',
  layer: 'control',
  summary: 'How a chosen item shows it is chosen. Contour: a neutral ring, the surface one step lighter (darker in light), that follows any face\'s own outline with a gap; the face does not change.',
  exports: ['selectedMark'],
  props: {
    variant: 'contour: a ring around the face\'s outline',
    face: 'what it marks, as trusted kit markup: an orb, an SVG, a canvas, a colour dot',
    round: 'the face is a circle: the ring is an outline on its round box, no filter',
    on: 'marked on its own, without a chosen item around it',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: [],
  states: ['data-on', 'aria-checked, aria-selected, aria-pressed or data-selected on the item around it', 'data-variant', 'data-round'],
  parts: ['k7-selmark__defs'],
  tokens: ['--focus-off', '--r-pill', '--sel-gap', '--sel-ground', '--sel-step', '--sel-w'],
  a11y: 'Drawn only: the item around it carries the choice (a radio\'s aria-checked, a tab\'s aria-selected). Keyboard focus keeps the accent outline, set past the neutral ring so the two never meet.',
  boards: []
});
