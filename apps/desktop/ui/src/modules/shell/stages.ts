/* The shell's modules, mounted in stages so no one task holds the whole shell (L-code-55, L-start-1). What the first frame shows
   mounts in boot's task; the other tab's list and view and a closed details pane mount on first need, never in idle time. */
import { SLOTS } from '../../core/registry';
import type { SlotName } from '../../core/registry';
import { setMounting, state } from '../../core/state';
import type { EventName } from '../../core/bus';

/** the longest the reveal waits for the dock's orbs after the first frame that lays them out, so a dead worker cannot hold the app.
    They come in about 100 ms in Chromium; WebKitGTK painting on the CPU on a box at load 30 took up to 1.5 s (5 Dec) */
export const REVEAL_WAIT_MS = 1000;

/** the events for a part that may not be mounted yet, on either side: it mounts before they go out (`setBeforeEmit`) */
export const NEEDS_REST: ReadonlySet<EventName> = new Set<EventName>(['hx:bot-select', 'hx:new-bot', 'hx:new-group', 'hx:bot-settings', 'hx:onboarding-bots',
  'hx:open-panel', 'hx:session-select', 'hx:new-session']);

/** the slots the state shows now: the tab's view, its list (or the bots' rail), the session's details pane, the dock */
export function shownNow(): Set<SlotName> {
  const s = new Set<SlotName>(['dock', state.tab === 'bots' ? 'bots' : 'session']);
  if (state.left === 'open') s.add(state.tab === 'bots' ? 'bots-list' : 'session-list');
  if (state.left === 'rail') s.add('bots-list');
  if (state.right === 'open' && state.tab === 'session') s.add('session-right');
  return s;
}

let mountOne: (name: SlotName) => void = () => undefined;
let pending: SlotName[] = [], depth = 0;
function mountAll(names: readonly SlotName[]): void {
  if (depth++ === 0) setMounting(true);
  try { for (const n of names) mountOne(n); } finally { if (--depth === 0) setMounting(false); }
}
/** a slot still waits for its first need */
export const waiting = (): boolean => pending.length > 0;
/** the state shows a slot that is not mounted yet */
export const showsPending = (): boolean => { const now = shownNow(); return pending.some((n) => now.has(n)); };

/** mount what waits for first need, now (a module's own change while it mounts does not count) */
export function mountRest(): void {
  if (depth || !pending.length) return;
  const names = pending; pending = [];
  mountAll(names);
}

/** mounts what the first frame shows, the dock first so the worker draws its orbs meanwhile; prepares the rest for first need */
export function mountStaged(mount: (name: SlotName) => void, prepare: (name: SlotName) => void): void {
  mountOne = mount;
  const now = shownNow();
  mountAll((['dock', ...SLOTS.filter((n) => n !== 'dock')] as SlotName[]).filter((n) => now.has(n)));
  pending = SLOTS.filter((n) => !now.has(n));
  for (const n of pending) prepare(n);
}

/** the other side starts on intent: the pointer or the focus on a tab, before the click or the key that switches */
export function wireIntent(app: HTMLElement): void {
  const intent = (e: Event): void => {
    if (!(e.target as Element).closest?.('#hx-tab-bots, #hx-tab-session, [data-rail-tabs] [role="tab"]')) return;
    mountRest(); app.removeEventListener('pointerover', intent); app.removeEventListener('focusin', intent);
  };
  if (waiting()) { app.addEventListener('pointerover', intent, { passive: true }); app.addEventListener('focusin', intent); }
}

/** runs the boot with the app veiled; if it throws, the veil goes at once and the app shows as far as it got (the error is shown
    by the caller): never a blank window */
export function veiled(app: HTMLElement, boot: () => void): void {
  app.classList.add('is-veiled');
  try { boot(); } catch (err) { app.classList.remove('is-veiled'); throw err; }
}
