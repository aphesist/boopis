import { emit } from '../../core/bus';
import { data } from '../../data';
import { ledger } from './ledger';
import { newborn } from './thread-view';

const making = new Set<string>();
export const heldBack = (name: string): boolean => making.has(name);
const told = (): void => { emit('hx:onboarding', ledger()); };
export function holdBack(names: readonly string[]): void { const n = making.size; for (const x of names) if (x) making.add(x); if (making.size !== n) told(); }
export function arrive(name: string): void {
  if (!making.delete(name)) return;
  told();
  const b = data().bots.snapshot().bots.find((x) => x.name === name || x.id === name);
  if (b) newborn(b);
}
export function letGo(): void { if (!making.size) return; making.clear(); told(); }
