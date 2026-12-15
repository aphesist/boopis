/* The bots a build this window runs makes, each one event (the owner's pass: a dot flew to a row that was not there, and the row came 17 s
   later): held back from the sidebar from the build's start, and born and flown to its row, the row coming with it, when the host says made. */
import { emit } from '../../core/bus';
import { data } from '../../data';
import { ledger } from './ledger';
import { newborn } from './thread-view';

const making = new Set<string>();
/** a bot of the build that is not made yet: its row is not in the sidebar */
export const heldBack = (name: string): boolean => making.has(name);
const told = (): void => { emit('hx:onboarding', ledger()); };
/** hold these bots back until each is made (the plan's names at the build's start, a profile the engine announced during it) */
export function holdBack(names: readonly string[]): void { const n = making.size; for (const x of names) if (x) making.add(x); if (making.size !== n) told(); }
/** the host says `name` is made: its row comes, and the newborn flies to it (landedAll waits for the flight) */
export function arrive(name: string): void {
  if (!making.delete(name)) return;
  told();
  const b = data().bots.snapshot().bots.find((x) => x.name === name || x.id === name);
  if (b) newborn(b);
}
/** the build is over: what was not made stays out of the sidebar by the host's word (unfinished), nothing flies */
export function letGo(): void { if (!making.size) return; making.clear(); told(); }
