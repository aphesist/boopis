/* Orbit: its view (typed props to markup) and its contract. Its look is orbit.css, its stories and tests stand beside it
   (docs/kit/RULES.md). */
import { esc, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

/* ── Orbit (MOTION-SPEC 4.5): the loader while a bot's computer connects; a centre dot, two satellites, an optional word ── */
export interface OrbitOpts { label?: U<string>; attrs?: U<Attrs> }
export function orbit(o: OrbitOpts = {}): string {
  const word = o.label ? '<span class="k7-orbit__label k7-shimmer"' + partAttrs('OrbitLabel', { 'data-live': '' }) + '>' + esc(o.label) + '</span>' : '';
  return '<span class="k7-orbit"' + kitAttrs('Orbit', { role: 'status', 'aria-label': o.label ? null : 'Loading', ...(o.attrs ?? {}) }) + '>' +
    '<span class="k7-orbit__mark" aria-hidden="true"><span class="k7-orbit__ring" data-live><i class="k7-orbit__sat"></i><i class="k7-orbit__sat"></i></span><i class="k7-orbit__dot"></i></span>' +
    word + '</span>';
}

/** what Orbit promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
export const contract = defineContract<OrbitOpts>({
  name: 'Orbit',
  folder: 'orbit',
  layer: 'inline',
  summary: 'The loader while something far away connects: a dot grows from a disc and two satellites move out and circle it, one turn in 1100 ms.',
  exports: ['orbit'],
  props: {
    label: 'the word under it ("Connecting"), shimmering on the same beat; none: it is named "Loading"',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: [],
  states: [],
  parts: ['k7-orbit__ring', 'k7-orbit__dot', 'k7-orbit__sat', 'OrbitLabel'],
  tokens: ['--dur-3', '--dur-breathe', '--dur-orbit', '--ease-drawer', '--ease-io', '--fs-s', '--lh-s', '--orbit-dot', '--orbit-sat', '--orbit-w', '--r-pill', '--sp-2', '--text', '--text-dim'],
  a11y: 'A status: its word is read once, or "Loading" when it has none. Under reduced motion nothing travels; the dots breathe.',
  boards: []
});
