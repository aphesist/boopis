/* The shell's modules, mounted in stages so no one task holds the whole shell (L-code-55, L-start-1). What the first frame shows
   mounts in boot's task (each task more cost WebKitGTK a full style and layout frame); the rest after the reveal, a step per idle. */
import { SLOTS } from '../../core/registry';
import type { SlotName } from '../../core/registry';
import { setMounting, state } from '../../core/state';

/** the longest the reveal waits for the dock's orbs after the first frame that lays them out, so a dead worker cannot hold the app.
    They come in about 100 ms in Chromium; WebKitGTK painting on the CPU on a box at load 30 took up to 1.5 s (5 Dec) */
export const REVEAL_WAIT_MS = 1000;
/* the idle callback's deadline, and the timer used where the engine has no requestIdleCallback (after the reveal's frames) */
const IDLE_TIMEOUT_MS = 1000, NO_IDLE_MS = 250;

type Step = () => void | Array<() => void>;

/** the slots the first frame shows, from the state the shell boots in */
export function shownAtBoot(): Set<SlotName> {
  const s = new Set<SlotName>(['dock', state.tab === 'bots' ? 'bots' : 'session']);
  if (state.left === 'open') s.add(state.tab === 'bots' ? 'bots-list' : 'session-list');
  if (state.left === 'rail') s.add('bots-list');   /* the collapsed sidebar's rail is the bots module's */
  if (state.right === 'open' && state.tab === 'session') s.add('session-right');
  return s;
}

let shownQ: Step[] = [], laterQ: Step[] = [], depth = 0;
let shownDone: () => void = () => undefined, laterDone: () => void = () => undefined;
/** one step, with the module's own further steps put first in its queue */
function run(q: Step[]): void {
  const s = q.shift(); if (!s) return;
  if (depth++ === 0) setMounting(true);
  try { const more = s(); if (more && more.length) q.unshift(...more); } finally { if (--depth === 0) setMounting(false); }
}
function settle(): void { if (!shownQ.length) shownDone(); if (!shownQ.length && !laterQ.length) laterDone(); }

/** mount what is left now: the person acted, or the state changed, before the later tasks ran (a module's own change while it mounts does not count) */
export function mountRest(): void {
  if (depth || (!shownQ.length && !laterQ.length)) return;
  while (shownQ.length) run(shownQ);
  while (laterQ.length) run(laterQ);
  settle();
}

const idle = (fn: () => void): void => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: IDLE_TIMEOUT_MS }); else setTimeout(fn, NO_IDLE_MS);
};

/** mounts what the first frame shows now, the dock first so the worker draws its orbs meanwhile (`shown` settles then); `rest()`
    mounts the other tab's list and view and a closed details pane, one step per idle callback */
export function mountStaged(mount: (name: SlotName) => Array<() => void>): { shown: Promise<void>; rest(): Promise<void> } {
  const now = shownAtBoot(), slot = (n: SlotName): Step => () => mount(n);
  shownQ = (['dock', ...SLOTS.filter((n) => n !== 'dock')] as SlotName[]).filter((n) => now.has(n)).map(slot);
  laterQ = SLOTS.filter((n) => !now.has(n)).map(slot);
  const shown = new Promise<void>((ok) => { shownDone = ok; });
  const later = new Promise<void>((ok) => { laterDone = ok; });
  for (const t of ['pointerdown', 'keydown'] as const) addEventListener(t, mountRest, { capture: true, once: true });
  while (shownQ.length) run(shownQ);
  settle();
  const rest = (): Promise<void> => {
    const step = (): void => { run(laterQ); settle(); if (laterQ.length) idle(step); };
    if (laterQ.length) idle(step); else settle();
    return later;
  };
  return { shown, rest };
}
