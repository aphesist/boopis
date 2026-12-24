import { attrs } from '../core/dom';
import { orbHtml } from './orb';
import type { BotLike } from './bot-state';

type U<T> = T | undefined;
export interface StackOpts {
  members: readonly BotLike[];
  size: number;
  max?: U<number>;
  label?: U<string>;
  focusable?: U<boolean>;
  still?: U<boolean>;
  shape?: U<'line' | 'cluster'>;
  extra?: U<number>;
  tip?: U<boolean>;
  class?: U<string>;
  step?: U<number>;
  orb?: U<Pick<import('./orb').OrbOpts, 'rest' | 'surface' | 'mode' | 'live'>>;
}

export const namesList = (names: readonly string[]): string => (names.length < 3 ? names.join(' and ') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);

export function stackSplit(n: number, max = 3): { shown: number; more: number } {
  const lim = Math.max(1, Math.floor(max));
  const shown = n > lim ? Math.max(1, lim - 1) : n;
  return { shown, more: n - shown };
}

export interface ClusterPlace { x: number; y: number; dx: number; dy: number }
export function clusterLayout(n: number, size: number): { w: number; h: number; at: ClusterPlace[] } {
  const k = Math.max(1, Math.floor(n));
  if (k === 1) return { w: size, h: size, at: [{ x: 0, y: 0, dx: 0, dy: 0 }] };
  const r = Math.min(size / (3 * Math.sin(Math.PI / k)), size / 2);
  const start = k === 2 || k === 4 ? -135 : -90;
  const c = Array.from({ length: k }, (_, i) => { const a = ((start + (360 / k) * i) * Math.PI) / 180; return { cos: Math.cos(a), sin: Math.sin(a) }; });
  const x0 = Math.min(...c.map((p) => r * p.cos)), y0 = Math.min(...c.map((p) => r * p.sin));
  const whole = (v: number): number => Math.round(v) + 0;
  const at = c.map((p) => ({ x: whole(r * p.cos - x0), y: whole(r * p.sin - y0), dx: whole(1.4 * p.cos), dy: whole(1.4 * p.sin) }));
  return { w: Math.max(...at.map((p) => p.x)) + size, h: Math.max(...at.map((p) => p.y)) + size, at };
}

const side = (d: number): 'start' | 'center' | 'end' => (d < 0 ? 'start' : d > 0 ? 'end' : 'center');
const corner = (p: ClusterPlace | undefined): Record<string, string> => (p ? { 'data-h': side(p.dx), 'data-v': side(p.dy) } : {});
const digits = (n: number): string | null => (String(n).length > 1 ? String(Math.min(3, String(n).length)) : null);

export function stack(o: StackOpts): string {
  const members = o.members.filter(Boolean), extra = Math.max(0, Math.floor(o.extra ?? 0)), cluster = o.shape === 'cluster';
  if (!members.length && !extra) return '<span class="ui-stack" data-count="0" hidden></span>';
  const max = Math.max(1, Math.floor(o.max ?? (cluster ? 4 : 3)));
  const split = stackSplit(members.length + extra, max), shown = Math.min(split.shown, members.length), more = members.length + extra - shown;
  const label = o.label ?? namesList(members.map((b) => b.name ?? b.id ?? ''));
  const box = cluster ? clusterLayout(shown + (more ? 1 : 0), o.size) : null;
  const place = (i: number): string | null => { const p = box?.at[i]; return p ? '--x:' + p.x + 'px;--y:' + p.y + 'px;--dx:' + p.dx + 'px;--dy:' + p.dy + 'px' : null; };
  return '<span' + attrs({ class: 'ui-stack' + (cluster ? ' ui-stack--cluster' : '') + (o.class ? ' ' + o.class : ''), style: '--s:' + o.size + 'px;--places:' + max + (o.step != null && !cluster ? ';--stack-step:' + (o.step - o.size) + 'px' : '') + (box ? ';--w:' + box.w + 'px;--h:' + box.h + 'px' : ''), role: 'img', 'aria-label': label, 'data-tip': o.tip === false ? null : label, tabindex: more && o.focusable ? '0' : null, 'data-count': String(members.length + extra) }) + '>' +
    members.slice(0, shown).map((b, i) => '<span' + attrs({ class: 'ui-stack__one', style: place(i) }) + '>' + orbHtml(b, { size: o.size, still: o.still ?? undefined, ...(o.orb ?? {}) }) + '</span>').join('') +
    (more ? '<span class="ui-stack__more"' + attrs({ style: place(shown), ...corner(box?.at[shown]), 'data-digits': box ? digits(more) : null, 'data-more': '+' + more, 'aria-hidden': 'true' }) + '></span>' : '') + '</span>';
}
