import list from '../../../../../shared/data/bot-names.json';
import { botIdBase, numbered } from '../../data/bot-id';
import { data } from '../../data';
import { S } from './model';

export { numbered };

export function normaliseNames(raw: readonly unknown[]): string[] {
  return [...new Set(raw.map((n) => String(n).trim().toLowerCase()).filter(Boolean))];
}
export const NAME_POOL: readonly string[] = normaliseNames(list.names);

export function namesInUse(bots: ReadonlyArray<{ id?: string; name?: string }>): Set<string> {
  const used = new Set<string>();
  for (const b of bots) { if (b.name) used.add(String(b.name).toLowerCase()); if (b.id) used.add(String(b.id).toLowerCase()); }
  return used;
}
export const isTaken = (name: string, used: ReadonlySet<string>): boolean => used.has(String(name || '').trim().toLowerCase());
export const availableNames = (pool: readonly string[], used: ReadonlySet<string>): string[] => pool.filter((n) => !used.has(n));
export const isExhausted = (pool: readonly string[], used: ReadonlySet<string>): boolean => !availableNames(pool, used).length;
export interface PickOpts {
  random?: () => number;
}
export function pickName(pool: readonly string[], used: ReadonlySet<string>, o: PickOpts = {}): string {
  const rand = o.random ?? Math.random;
  const free = availableNames(pool, used);
  if (free.length) return free[Math.floor(rand() * free.length)] as string;
  const base = pool[Math.floor(rand() * pool.length)] ?? 'bot';
  return numbered(base, (n) => used.has(n));
}

const existing = (): ReadonlyArray<{ id: string; name: string }> => [
  ...(S.bots.length ? S.bots : data().bots.snapshot().bots),
  ...(data().bots.catalog().reserved ?? []).map((n) => ({ id: n, name: n }))
];
export const botNames = {
  available: (): string[] => availableNames(NAME_POOL, namesInUse(existing())),
  taken: (name: string): boolean => isTaken(name, namesInUse(existing())),
  exhausted: (): boolean => isExhausted(NAME_POOL, namesInUse(existing())),
  pick: (o?: PickOpts): string => pickName(NAME_POOL, namesInUse(existing()), o),
  next: (name: string): string => numbered(botIdBase(name), (id) => existing().some((b) => b.id === id))
};
