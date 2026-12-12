/* Tooltip: its view (typed props to markup) and its contract. Its look is tooltip.css, its stories and tests stand beside it
   (docs/kit/RULES.md). */
import { kbd } from '../kbd/kbd';
import { attrs, esc, kitAttrs } from '../util';
import type { U } from '../util';
import { defineContract } from '../contract';

/* ── Tooltip (29): the name, then a state, then the keys. A [data-tip] control shows it on hover and focus (components/tooltip.ts
   draws this view and places it, 2b: the one tooltip); in place it is the surface as the lab and documentation draw it ── */
export interface TooltipOpts {
  label: string; keys?: U<string>;
  /** what the control is now, in mono after the name (2b: the v6 tip's state, e.g. a bot's "needs you"); `attention` in red */ state?: U<{ text: string; tone?: U<string | null> }>;
  /** floating: the one tooltip of the app (hidden from assistive tech: the control's own name holds the words) */ floating?: U<boolean>;
  /** a note of a sentence or two, wrapped at the pop's width (2c: a lab's terms behind its info button; a control asks with data-tip-wrap) */ wrap?: U<boolean>;
  /** a bot's preview beside it: its mark, its name and its last words in two lines (the app's one tooltip draws it, components/tooltip.ts) */ preview?: U<{ markHTML: string; name: string; text: string }>;
}
export const tooltipInner = (o: TooltipOpts): string => o.preview
  ? '<span class="k7-tip__mark" aria-hidden="true">' + o.preview.markHTML + '</span><span class="k7-tip__who"><span class="k7-tip__name">' + esc(o.preview.name) + '</span><span class="k7-tip__last">' + esc(o.preview.text) + '</span></span>'
  : '<span>' + esc(o.label) + '</span>' + (o.state ? '<span class="k7-tip__state k7-mono"' + attrs({ 'data-tone': o.state.tone }) + '>' + esc(o.state.text) + '</span>' : '') + (o.keys ? kbd({ keys: o.keys }) : '');
export function tooltip(o: TooltipOpts): string {
  return '<span class="k7-tip"' + kitAttrs('Tooltip', { ...(o.floating ? { 'aria-hidden': 'true', 'data-floating': '' } : { role: 'tooltip' }), 'data-wrap': o.wrap || o.preview ? '' : null, 'data-preview': o.preview ? '' : null }) + '>' + tooltipInner(o) + '</span>';
}

/** what Tooltip promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
export const contract = defineContract<TooltipOpts>({
  name: 'Tooltip',
  folder: 'tooltip',
  layer: 'control',
  summary: 'The name, then the keys. A control with data-tip shows it on hover and focus; this draws the surface in place, for the lab and the docs.',
  exports: ['tooltip'],
  props: {
    label: 'the name',
    keys: 'the keys after it',
    state: 'what the control is now, after the name (attention in red)',
    floating: 'the app\'s one tooltip, placed by the runtime and hidden from assistive tech',
    wrap: 'a note of a sentence or two, wrapped at the pop\'s width (a control asks with data-tip-wrap)',
    preview: 'a bot\'s mark, its name and its last words, clamped to two lines (a bot with no words keeps the plain name)'
  },
  events: [],
  states: ['data-floating', 'data-tone', 'data-wrap', 'data-preview'],
  parts: ['k7-tip__state', 'k7-tip__mark', 'k7-tip__who', 'k7-tip__name', 'k7-tip__last'],
  tokens: [
    '--bg-3', '--dur-pop', '--gap-row', '--sp-2', '--sp-3', '--text-strong', '--lh-s', '--fs-s', '--ease-sharp', '--float-line', '--fs-2xs', '--fs-xs', '--gap-s', '--hl', '--lh-xs', '--pad-tip-x',
    '--pad-tip-y', '--pop-w', '--r-tip', '--red-text', '--shadow-pop', '--text', '--text-dim', '--track'
  ],
  a11y: 'role="tooltip". In the app the runtime ties it to the control it names; the control\'s own name already holds the words.',
  boards: []
});
