/* SectionHead: its view (typed props to markup) and its contract. Its look is section-head.css, its stories and tests stand beside it
   (docs/kit/RULES.md). */
import { iconButton } from '../icon-button/icon-button';
import { esc, glyph, kitAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

/* ── SectionHead (18): with count, with disclosure; collapsed ── */
export interface SectionHeadOpts {
  title: string; count?: U<string>; disclosure?: U<boolean>; collapsed?: U<boolean>; value?: U<string>;
  /** what leads the title (2c: a lab's mark), trusted kit markup */ leadHTML?: U<string>;
  /** a note about the section, behind an info button after the title (2c: a lab's terms); its tooltip wraps */ info?: U<string>;
  /** its heading level (3 by default; 2 under a page's h1, as the first run's parts) */ level?: U<2 | 3>;
  /** a head that names what follows (2c: a lab in Settings › Models): its title at a row title's size, medium, its lead 18 */ strong?: U<boolean>;
  attrs?: U<Attrs>;
}
export function sectionHead(o: SectionHeadOpts): string {
  /* a folding head (the inbox's Settled): the chevron at its end, pointing right while it is folded, down when open */
  const h = o.level === 2 ? 'h2' : 'h3';
  const inner = (o.leadHTML ? '<span class="k7-shead__lead">' + o.leadHTML + '</span>' : '') + '<span class="k7-shead__title">' + esc(o.title) + '</span>' +
    (o.info && !o.disclosure ? iconButton({ icon: 'info', label: o.info, variant: 'ghost', attrs: { 'data-tip-wrap': '', 'data-kit-part': 'SectionInfo' } }) : '') + (o.count ? '<span class="k7-shead__count k7-mono">' + esc(o.count) + '</span>' : '') +
    (o.value ? '<span class="k7-shead__value">' + esc(o.value) + '</span>' : '') + (o.disclosure ? '<span class="k7-grow"></span>' + glyph('chevron', 'k7-shead__chev') : '');
  return o.disclosure
    ? '<' + h + ' class="k7-shead"' + kitAttrs('SectionHead', { 'data-collapsed': o.collapsed ? '' : null, ...(o.attrs ?? {}) }) + '><button class="k7-reset k7-shead__btn" type="button" aria-expanded="' + String(!o.collapsed) + '">' + inner + '</button></' + h + '>'
    : '<' + h + ' class="k7-shead"' + kitAttrs('SectionHead', { 'data-strong': o.strong ? '' : null, ...(o.attrs ?? {}) }) + '>' + inner + '</' + h + '>';
}

/** what SectionHead promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
export const contract = defineContract<SectionHeadOpts>({
  name: 'SectionHead',
  folder: 'section-head',
  layer: 'row',
  summary: 'A section\'s heading: its title, with a count, a value, or a fold.',
  exports: ['sectionHead'],
  props: {
    title: 'its words',
    count: 'a count after it, in mono',
    disclosure: 'it folds what follows: a chevron at its end',
    collapsed: 'folded',
    value: 'a value at its end',
    leadHTML: 'what leads the title (a lab\'s mark), trusted kit markup',
    strong: 'a head that names what follows: its title at a row title\'s size, medium (not with disclosure)',
    level: 'its heading level: 3 (the default) or 2 under a page\'s h1',
    info: 'a note behind an info button after the title; its tooltip wraps (not with disclosure)',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: [],
  states: ['data-collapsed', 'aria-expanded', 'data-strong'],
  parts: ['k7-shead__title', 'k7-shead__count', 'k7-shead__lead', 'SectionInfo'],
  tokens: [
    '--ctl-s', '--dur-1', '--ease-sharp', '--fs-2xs', '--fs-m', '--fs-xs', '--gap-row', '--gap-s', '--lh-m', '--r-xs',
    '--sp-1', '--sp-3', '--text', '--text-dim', '--text-quiet'
  ],
  a11y: 'An <h3> (an <h2> at level 2); a folding head holds a <button> with aria-expanded. The info button is named by its note, which its tooltip shows.',
  boards: [
    '11-botchat', 'K02-12-sidebar', '17-working', 'S17-newsession', 'S20-running', 'S23-finished', 'S33-changed', 'S36-engine',
    'S37-nomodel', 'S38-gate', 'S40-details', 'S41-noproject', '14-settings', 'S39-settings-sessions'
  ]
});
