import { BOOPIS_ID } from '../../data';
import type { Bot, Wait } from '../../data';
import { botState } from '@boopis/ui';

export { BOOPIS_ID };
export const ownBots = <B extends Pick<Bot, 'id'>>(bots: readonly B[]): B[] => bots.filter((b) => b.id !== BOOPIS_ID && b.id !== 'default');

export interface ShowInput { ownBots: number; tab: string; setting: boolean }
export const shows = (i: ShowInput): boolean => i.setting && i.ownBots > 0 && i.tab === 'session';

export const rankOf = (b: Pick<Bot, 'state' | 'attention' | 'paused'>): number => { const s = botState(b); return s.attention ? 0 : s.busy ? 1 : 2; };
export function ordered<B extends Pick<Bot, 'id' | 'state' | 'attention' | 'paused'>>(bots: readonly B[]): B[] {
  return bots.map((b, i) => ({ b, i, r: rankOf(b) })).sort((x, y) => x.r - y.r || x.i - y.i).map((x) => x.b);
}

export interface RowRoom { room: number; pad: number; orb: number; gap: number; grow: number; end: number; more: number }
export function rowWidth(k: number, withMore: boolean, r: RowRoom): number {
  const items = [...Array<number>(k).fill(r.orb), ...(withMore ? [r.more] : []), ...(r.end ? [r.end] : [])];
  return 2 * r.pad + items.reduce((a, b) => a + b, 0) + Math.max(0, items.length - 1) * r.gap;
}
export function fit(n: number, r: RowRoom): { shown: number; more: number } {
  if (n <= 0) return { shown: 0, more: 0 };
  if (rowWidth(n, false, r) + r.grow <= r.room) return { shown: n, more: 0 };
  let k = n - 1;
  while (k > 1 && rowWidth(k, true, r) + r.grow > r.room) k--;
  return { shown: Math.max(1, k), more: n - Math.max(1, k) };
}

export const asksOf = (waits: readonly Wait[], bots: readonly Pick<Bot, 'id'>[]): Wait[] =>
  waits.filter((w) => w.kind === 'approval' && bots.some((b) => b.id === w.bot));
export function askWords(asks: readonly Wait[], nameOf: (id: string) => string): string {
  const who = [...new Set(asks.map((w) => w.bot ?? ''))];
  return who.length === 1 ? nameOf(who[0] ?? '') + ' needs you' : who.length + ' need you';
}
