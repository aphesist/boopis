import { kbd } from '../kbd/kbd';
import { attrs, esc, kitAttrs } from '../util';
import type { U } from '../util';
import { defineContract } from '../contract';

export interface TooltipOpts {
  label: string; keys?: U<string>;
  state?: U<{ text: string; tone?: U<string | null> }>;
  floating?: U<boolean>;
  wrap?: U<boolean>;
  preview?: U<{ markHTML: string; name: string; text: string }>;
}
export const tooltipInner = (o: TooltipOpts): string => o.preview
  ? '<span class="k7-tip__mark" aria-hidden="true">' + o.preview.markHTML + '</span><span class="k7-tip__who"><span class="k7-tip__name">' + esc(o.preview.name) + '</span><span class="k7-tip__last">' + esc(o.preview.text) + '</span></span>'
  : '<span>' + esc(o.label) + '</span>' + (o.state ? '<span class="k7-tip__state k7-mono"' + attrs({ 'data-tone': o.state.tone }) + '>' + esc(o.state.text) + '</span>' : '') + (o.keys ? kbd({ keys: o.keys }) : '');
export function tooltip(o: TooltipOpts): string {
  return '<span class="k7-tip"' + kitAttrs('Tooltip', { ...(o.floating ? { 'aria-hidden': 'true', 'data-floating': '' } : { role: 'tooltip' }), 'data-wrap': o.wrap || o.preview ? '' : null, 'data-preview': o.preview ? '' : null }) + '>' + tooltipInner(o) + '</span>';
}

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
