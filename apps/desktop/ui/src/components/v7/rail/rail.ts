import type { BotLike } from '../../bot-state';
import { orbHtml } from '../../orb';
import { inkOrb } from '../avatar/avatar';
import { iconButton } from '../icon-button/icon-button';
import { segmented } from '../segmented/segmented';
import type { SegItem } from '../segmented/segmented';
import { attrs, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

export interface RailBot extends BotLike { current?: boolean; needs?: boolean; working?: boolean; ink?: boolean; attrs?: Attrs }
export interface RailGroup { name: string; members: readonly BotLike[]; extra?: number; current?: boolean; attrs?: Attrs }
export interface RailOpts {
  size?: U<'a' | 'b'>; bots: readonly RailBot[]; groups?: U<readonly RailGroup[]>; foot?: U<{ newBot?: Attrs; store?: Attrs; settings?: Attrs }>; attrs?: U<Attrs>;
  tabs?: U<{ value: string; items: readonly SegItem[]; attrs?: Attrs }>;
  newLabel?: U<string>;
}
export function rail(o: RailOpts): string {
  const b = o.size === 'b', orb = b ? 28 : 36;
  const tile = (x: RailBot): string => '<button class="k7-reset k7-tile"' + attrs({ type: 'button', 'aria-label': (x.name ?? '') + (x.needs ? ', needs you' : x.working ? ', working' : ''), 'aria-current': x.current ? 'page' : null, 'data-tip': x.name, 'data-tip-pos': 'right', 'data-needs': x.needs ? '' : null, ...(x.attrs ?? {}) }) + '>' +
    ((h: string) => (x.ink ? inkOrb(h) : h))(orbHtml(x, { size: orb, rest: true, surface: '--bg-1', state: x.state && x.state !== 'idle' ? undefined : x.needs ? 'needs' : x.working ? 'working' : undefined })) + (x.needs ? '<span class="k7-flag" aria-hidden="true"></span>' : '') + '</button>';
  const groups = (o.groups ?? []).map((g) => {
    const shown = g.members.slice(0, 3), more = g.members.length - shown.length + Math.max(0, Math.floor(g.extra ?? 0));
    return '<button class="k7-reset k7-tile" type="button"' + attrs({ 'aria-label': g.name + ': ' + g.members.map((m) => m.name).join(', '), 'aria-current': g.current ? 'page' : null, 'data-tip': g.name, 'data-tip-pos': 'right', ...(g.attrs ?? {}) }) + '>' +
      '<span class="k7-rail__cluster" style="--s:' + Math.round(orb * 0.42) + 'px">' + railCluster(shown, Math.round(orb * 0.42)) +
      (more ? '<span class="k7-rail__more-at"><span class="k7-rail__more"' + partAttrs('RailMore', { 'aria-hidden': 'true', 'data-more': '+' + more }) + '></span></span>' : '') + '</span></button>';
  }).join('');
  const tabs = o.tabs ? segmented({ label: 'View', variant: 'tabs', upright: true, value: o.tabs.value, items: o.tabs.items, attrs: { 'data-rail-tabs': '', ...(o.tabs.attrs ?? {}) } }) : '';
  return '<nav class="k7-rail"' + kitAttrs('Rail', { 'data-size': b ? 'b' : 'a', 'data-tabs': o.tabs ? '' : null, 'aria-label': o.newLabel === 'New session' ? 'Sessions' : 'Bots', ...(o.attrs ?? {}) }) + '>' + tabs + o.bots.map(tile).join('') +
    (groups ? '<hr class="k7-rail__rule">' + groups : '') + '<span class="k7-grow"></span><div class="k7-rail__foot">' +
    iconButton({ icon: 'plus', label: o.newLabel ?? 'New bot', variant: 'tinted', attrs: { 'data-tip-pos': 'right', ...(o.foot?.newBot ?? {}) } }) + iconButton({ icon: 'store', label: 'Store', variant: 'tinted', attrs: { 'data-tip-pos': 'right', ...(o.foot?.store ?? {}) } }) + iconButton({ icon: 'gear', label: 'Settings', variant: 'tinted', attrs: { 'data-tip-pos': 'right', ...(o.foot?.settings ?? {}) } }) + '</div></nav>';
}
function railCluster(members: readonly BotLike[], size: number): string {
  if (!members.length) return '';
  const one = members.length === 1, r = one ? 0 : size * 0.62, c = one ? size / 2 : size * 1.25;
  const pts = members.map((_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / members.length; return [r * Math.cos(a), r * Math.sin(a)] as const; });
  const mx = (Math.min(...pts.map((p) => p[0])) + Math.max(...pts.map((p) => p[0]))) / 2, my = (Math.min(...pts.map((p) => p[1])) + Math.max(...pts.map((p) => p[1]))) / 2;
  const at = (v: number): string => String(Math.round(v * 100) / 100);
  return '<span class="k7-rail__tri"' + attrs({ 'data-one': one ? '' : null }) + '>' + members.map((m, i) => {
    const [x, y] = pts[i] as readonly [number, number];
    return '<span style="--x:' + at(c + x - mx - size / 2) + 'px;--y:' + at(c + y - my - size / 2) + 'px">' + orbHtml({ ...m, state: 'idle', attention: null }, { size, rest: true }) + '</span>';
  }).join('') + '</span>';
}

export const contract = defineContract<RailOpts>({
  name: 'Rail',
  folder: 'rail',
  layer: 'surface',
  summary: 'The bots\' tiles down the window\'s edge: A (54 on 88) or B (44 on 64, under 1200 px); current, needs you, working; rooms as clusters; the tab switch upright at its top.',
  exports: ['rail'],
  props: {
    size: 'a (the default) or b',
    bots: 'its bots (current, needs, working, ink, handles)',
    groups: 'its rooms: a name, members, extra members counted in "+N"',
    foot: 'the app\'s handles on the foot\'s buttons',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)',
    tabs: 'the tab switch, upright, under the sidebar toggle',
    newLabel: 'what the foot\'s "+" makes ("New bot", "New session")'
  },
  events: [],
  states: ['data-size', 'data-tabs', 'aria-current (the open tile)'],
  parts: ['RailMore', 'k7-tile', 'k7-rail__cluster', 'k7-rail__foot'],
  tokens: [
    '--bg-1', '--bg-3', '--bg-4', '--ctl-card', '--current', '--dot', '--dur-1', '--dur-out', '--ease-out', '--flag-ring',
    '--fs-2xs', '--fs-m', '--gap-hair', '--gap-s', '--gap-xs', '--hair', '--hl', '--hover', '--lh-m', '--line-strong', '--mono',
    '--owe', '--pad-chip', '--pad-chrome', '--r-pill', '--r-tile', '--rail-b-w', '--row-h-2', '--sb-rail-w', '--sp-2', '--sp-3',
    '--sp-5', '--text-dim', '--tile-b'
  ],
  a11y: 'A <nav> named Bots or Sessions; each tile is a <button> named with its state ("kai, needs you"), the open one aria-current="page".',
  boards: [
    '11-botchat', 'K02-12-sidebar', '17-working', 'S17-newsession', 'S20-running', 'S23-finished', 'S33-changed', 'S36-engine',
    'S37-nomodel', 'S38-gate', 'S40-details', 'S41-noproject'
  ]
});
