/* The shell's modules, mounted in stages: what the first frame shows in boot's own task, the other tab's list and view and a closed
   details pane in later tasks before `is-booting` goes, so no one task holds the whole shell (L-code-55, L-start-1). */
import { SLOTS } from '../../core/registry';
import type { SlotName } from '../../core/registry';
import { setMounting, state } from '../../core/state';

/** the slots the first frame shows, from the state the shell boots in */
export function shownAtBoot(): Set<SlotName> {
  const s = new Set<SlotName>(['dock', state.tab === 'bots' ? 'bots' : 'session']);
  if (state.left === 'open') s.add(state.tab === 'bots' ? 'bots-list' : 'session-list');
  if (state.left === 'rail') s.add('bots-list');   /* the collapsed sidebar's rail is the bots module's */
  if (state.right === 'open' && state.tab === 'session') s.add('session-right');
  return s;
}

let mountOne: (name: SlotName) => void = () => undefined;
let pending: SlotName[] = [];
let mounted: () => void = () => undefined, depth = 0;
function mountSlots(names: readonly SlotName[]): void {
  if (depth++ === 0) setMounting(true);
  try { for (const name of names) mountOne(name); } finally { if (--depth === 0) setMounting(false); }
}

/** mount what is left now: the person acted, or the state changed, before the later tasks ran (a module's own change while it mounts does not count) */
export function mountRest(): void {
  if (!pending.length || depth) return;
  const rest = pending; pending = [];
  mountSlots(rest);
  mounted();
}

/** mounts what the first frame shows now; the promise settles once every slot is mounted */
export function mountStaged(mount: (name: SlotName) => void): Promise<void> {
  mountOne = mount;
  const now = shownAtBoot();
  mountSlots(SLOTS.filter((n) => now.has(n)));
  pending = SLOTS.filter((n) => !now.has(n));
  if (!pending.length) return Promise.resolve();
  const done = new Promise<void>((ok) => { mounted = ok; });
  for (const t of ['pointerdown', 'keydown'] as const) addEventListener(t, mountRest, { capture: true, once: true });
  /* after the first frame, one slot a task */
  const next = (): void => {
    const name = pending.shift();
    if (name) mountSlots([name]);
    if (pending.length) setTimeout(next, 0); else mounted();
  };
  requestAnimationFrame(() => setTimeout(next, 0));
  return done;
}
