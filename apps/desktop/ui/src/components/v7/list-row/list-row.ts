import type { BotLike } from '../../bot-state';
import { markHTML } from '../../model-mark';
import type { ModelRef } from '../../model-mark';
import { orbHtml } from '../../orb';
import { inkOrb } from '../avatar/avatar';
import { badge } from '../badge/badge';
import { button } from '../button/button';
import { attrs, esc, kitAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

export const LIST_ROW_VARIANTS = ['session', 'bot', 'head', 'item', 'compact'] as const;
export type ListRowVariant = typeof LIST_ROW_VARIANTS[number];
export interface ListRowOpts {
  variant?: U<ListRowVariant>; title: string; sub?: U<string>; bot?: U<BotLike>; markText?: U<string>; markHTML?: U<string>; action?: U<string>; actionAttrs?: U<Attrs>;
  current?: U<boolean>; needs?: U<boolean | string>; working?: U<boolean>; count?: U<string>; time?: U<string>; ink?: U<boolean>;
  model?: U<ModelRef>; branch?: U<string>;
  leadHTML?: U<string>; endHTML?: U<string>; attrs?: U<Attrs>;
}
export function listRow(o: ListRowOpts): string {
  const v = o.variant ?? 'session', rowOfSession = v === 'session' || v === 'compact';
  const needsWords = typeof o.needs === 'string' ? o.needs : null;
  const sub = needsWords ? '<span class="k7-lrow__sub" data-tone="owe">' + esc(needsWords) + '</span>'
    : v === 'session' && (o.branch || o.time || o.sub) ? '<span class="k7-lrow__sub">' + [o.branch ? '<span class="k7-mono">' + esc(o.branch) + '</span>' : '', o.sub ? '<span>' + esc(o.sub) + '</span>' : '', o.time ? '<span>' + esc(o.time) + '</span>' : ''].filter(Boolean).join(' ') + '</span>'
    : o.sub ? '<span class="k7-lrow__sub">' + esc(o.sub) + '</span>' : '';
  if (v === 'head') {
    const orb = orbHtml(o.bot ?? { name: o.title }, { size: 44, rest: true, surface: '--bg-1', state: o.bot?.state && o.bot.state !== 'idle' ? undefined : o.needs ? 'needs' : o.working ? 'working' : undefined });
    return '<div class="k7-lrow"' + kitAttrs('ListRow', { role: 'option', tabindex: o.current ? '0' : '-1', 'data-variant': v, 'aria-selected': o.current ? 'true' : 'false', 'data-current': o.current ? '' : null, 'data-needs': o.needs ? '' : null, 'data-working': o.working ? '' : null, 'data-sq': '', 'data-sq-mode': 'frame', ...(o.attrs ?? {}) }) + '>' +
      '<span class="k7-lrow__hug">' + (o.ink ? inkOrb(orb) : orb) + '<span class="k7-lrow__title">' + esc(o.title) + '</span>' + (o.needs ? '<span class="k7-dot" data-tone="owe" aria-hidden="true"></span>' : '') + '</span></div>';
  }
  const lead = v === 'bot' ? (o.leadHTML ?? ((h: string) => (o.ink ? inkOrb(h) : h))(orbHtml(o.bot ?? { name: o.title }, { size: 28, rest: true, surface: '--bg-1', state: o.bot?.state && o.bot.state !== 'idle' ? undefined : o.needs ? 'needs' : o.working ? 'working' : undefined })))
    : v === 'item' ? '<span class="k7-lrow__mark" aria-hidden="true">' + (o.markHTML ?? esc(o.markText ?? o.title.slice(0, 2))) + '</span>'
    : o.model ? '<span class="k7-lrow__lead" aria-hidden="true">' + markHTML(o.model, { size: 16, label: false }) + '</span>' : '';
  const end = (o.endHTML ?? '') + (o.needs && v === 'bot' ? '<span class="k7-dot" data-tone="owe" aria-hidden="true"></span>' : o.needs ? badge({ text: o.count ?? 'needs you', tone: 'owe' }) : o.count ? badge({ text: o.count }) : '') +
    (rowOfSession && o.working && !o.needs ? '<span class="k7-dot" data-live aria-hidden="true"></span>' : '') +
    (o.time && v !== 'session' ? '<span class="k7-lrow__time k7-mono">' + esc(o.time) + '</span>' : '') + (v === 'item' && o.action ? button({ label: o.action, variant: 'tint', size: 28, ...(o.actionAttrs ? { attrs: o.actionAttrs } : {}) }) : '');
  const text = v === 'compact'
    ? '<span class="k7-lrow__title">' + esc(o.title) + '</span>' + (o.sub ? ' <span class="k7-lrow__sub">' + esc(o.sub) + '</span>' : '') + '<span class="k7-grow"></span>'
    : '<span class="k7-lrow__text"><span class="k7-lrow__title">' + esc(o.title) + '</span>' + (sub ? ' ' + sub : '') + '</span>';
  const item = v === 'item';
  return '<div class="k7-lrow"' + kitAttrs('ListRow', { role: item ? 'listitem' : 'option', tabindex: item ? null : o.current ? '0' : '-1', 'data-variant': v, 'aria-selected': item ? null : o.current ? 'true' : 'false', 'data-current': o.current ? '' : null, 'data-needs': o.needs ? '' : null, 'data-working': o.working ? '' : null, 'data-sq': '', 'data-sq-mode': 'frame', ...(o.attrs ?? {}) }) + '>' +
    lead + text + (end ? ' ' + end : '') + '</div>';
}
export interface ListOpts { label: string; rows: readonly ListRowOpts[]; attrs?: U<Attrs> }
export function list(o: ListOpts): string {
  return '<div class="k7-list"' + attrs({ role: o.rows.every((r) => r.variant === 'item') ? 'list' : 'listbox', 'aria-label': o.label, 'data-kit-part': 'Sidebar', ...(o.attrs ?? {}) }) + '>' + o.rows.map(listRow).join('') + '</div>';
}

export const contract = defineContract<ListRowOpts>({
  name: 'ListRow',
  folder: 'list-row',
  layer: 'row',
  summary: 'A row of a list: a session (44, two lines), a bot (54, its orb 28), the main bot (head), an item (60, a 40 mark and its action) or compact (36). `list` makes rows one list with one tab stop.',
  exports: ['listRow', 'list'],
  props: {
    variant: 'session (the default), bot, head, item or compact',
    title: 'its first line',
    sub: 'its second line',
    bot: 'bot and head: the bot whose orb leads',
    markText: 'item: the mark\'s letters',
    markHTML: 'item: the mark as markup',
    action: 'item: its action\'s words (a tinted 28 Button)',
    actionAttrs: 'item: the app\'s handles on the action',
    current: 'it is the one open now',
    needs: 'it waits on you: true, or the words that say for what',
    working: 'work is running in it (a live dot)',
    count: 'a count at its end (a Badge)',
    time: 'when it last ran',
    ink: 'the boopis bot, in ink',
    model: 'session: the mark of the model that answers in it',
    branch: 'session: its branch, the second line\'s mono part',
    leadHTML: 'bot: a lead in place of the orb (a room\'s stack)',
    endHTML: 'its end slot\'s own words (made outside boopis)',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: [],
  states: ['aria-selected', 'data-current', 'data-variant', 'data-needs', 'data-working'],
  parts: ['Sidebar (the list)', 'k7-lrow__title', 'k7-lrow__sub'],
  tokens: [
    '--bg-1', '--bg-4', '--compact-h', '--focus', '--current', '--dur-1', '--dur-out', '--ease-out', '--flag-ring', '--focus-w', '--fs-2xs',
    '--fs-m', '--fs-s', '--fs-xs', '--gap-row', '--gap-s', '--hair', '--hl', '--hover', '--item-h', '--item-mark', '--lh-s',
    '--lh-m', '--lh-xs', '--line-field', '--mono', '--orb-main', '--owe-text', '--pad-kbd', '--r-field', '--r-floor', '--r-tile', '--row-h-2',
    '--session-h', '--sp-1', '--sp-2', '--sp-3', '--text', '--text-dim', '--track-s'
  ],
  a11y: 'An option of a listbox (an item row is a listitem, since it carries its own action). The list is one tab stop; its current row takes it.',
  boards: [
    '11-botchat', 'K02-12-sidebar', '17-working', 'S17-newsession', 'S20-running', 'S23-finished', 'S33-changed', 'S36-engine',
    'S37-nomodel', 'S38-gate', 'S40-details', 'S41-noproject', '14-settings', 'S39-settings-sessions'
  ]
});
