/* The shell's modules, mounted in stages so no one task holds the whole shell (L-code-55, L-start-1). What the first frame shows
   mounts in boot's task; the other tab's list and view and a closed details pane mount on first need, never in idle time. */
import { SLOTS } from '../../core/registry';
import type { SlotName } from '../../core/registry';
import { setMounting, state } from '../../core/state';
import { emit } from '../../core/bus';
import type { EventMap, EventName } from '../../core/bus';

/** the longest the reveal waits for the dock's orbs after the first frame that lays them out, so a dead worker cannot hold the app.
    They come in about 100 ms in Chromium; WebKitGTK painting on the CPU on a box at load 30 took up to 1.5 s (5 Dec) */
export const REVEAL_WAIT_MS = 1000;

/** the parts that mount together on their first need: a tab's list and view, and the session's details pane alone */
export type Side = 'bots' | 'session' | 'details';
const SIDES: Record<Side, readonly SlotName[]> = { bots: ['bots-list', 'bots'], session: ['session-list', 'session'], details: ['session-right'] };
/** the events for a part that may not be mounted yet, and the part each needs: it mounts before they go out (`setBeforeEmit`) */
export const NEEDS: ReadonlyMap<EventName, Side> = new Map<EventName, Side>([['hx:bot-select', 'bots'], ['hx:new-bot', 'bots'], ['hx:new-group', 'bots'],
  ['hx:bot-settings', 'bots'], ['hx:onboarding-bots', 'bots'], ['hx:session-select', 'session'], ['hx:new-session', 'session'], ['hx:open-panel', 'details']]);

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
function mountOnly(names: readonly SlotName[]): void {
  if (depth) return;   /* a module's own change while it mounts does not count */
  const now = pending.filter((n) => names.includes(n));
  if (!now.length) return;
  pending = pending.filter((n) => !now.includes(n));
  mountAll(now);
}
/** a part still waits for its first need */
export const waiting = (side?: Side): boolean => pending.some((n) => !side || SIDES[side].includes(n));
/** mount one part on its first need (a no-op once mounted) */
export function mountSide(side: Side): void { mountOnly(SIDES[side]); }
/* a session details request made on Bots, while that pane waits: kept, and sent again only by the state change that mounts the pane;
   any details request made on Sessions supersedes it */
let deferred: { type: EventName; detail: unknown } | null = null;
/** mount the parts the state shows now (the state hook, before the DOM follows it) */
export function mountShown(): void {
  const cold = waiting('details');
  if (pending.length) mountOnly([...shownNow()]);
  const d = deferred;
  if (!d || !cold || waiting('details')) return;
  queueMicrotask(() => {   /* after this state change, unless a newer request came first */
    if (deferred !== d) return;
    deferred = null;
    emit(d.type as 'hx:open-panel', d.detail as EventMap['hx:open-panel']);
  });
}
/** the bus hook: the part an event needs mounts before it goes out; the session's details pane only on the Sessions tab, where it shows
    (Bots draws its own), a request for it on Bots kept for when Sessions shows */
export function beforeEvent<K extends EventName>(type: K, detail: EventMap[K]): void {
  const side = NEEDS.get(type);
  if (!side) return;
  if (side === 'details') {
    if (state.tab !== 'session') { if (waiting('details')) deferred = { type, detail }; return; }
    deferred = null;
  }
  mountSide(side);
}
/** mount everything still waiting (the lab draws the whole app) */
export function mountRest(): void { mountOnly([...pending]); }

/** mounts what the first frame shows, the dock first so the worker draws its orbs meanwhile; prepares the rest for first need */
export function mountStaged(mount: (name: SlotName) => void, prepare: (name: SlotName) => void): void {
  mountOne = mount;
  const now = shownNow();
  mountAll((['dock', ...SLOTS.filter((n) => n !== 'dock')] as SlotName[]).filter((n) => now.has(n)));
  pending = SLOTS.filter((n) => !now.has(n));
  for (const n of pending) prepare(n);
}

/** the other side starts on intent: the pointer or the focus on its tab (the pill's or the rail's), before the click or the key */
export function wireIntent(app: HTMLElement): void {
  const intent = (e: Event): void => {
    const tab = (e.target as Element).closest?.<HTMLElement>('#hx-tab-bots, #hx-tab-session, [data-rail-tabs] [role="tab"]');
    const side = tab ? (tab.id === 'hx-tab-bots' || tab.dataset['value'] === 'bots' ? 'bots' : 'session') : null;
    if (!side || side === state.tab) return;
    mountSide(side);
    if (!waiting('bots') && !waiting('session')) { app.removeEventListener('pointerover', intent); app.removeEventListener('focusin', intent); }
  };
  if (waiting('bots') || waiting('session')) { app.addEventListener('pointerover', intent, { passive: true }); app.addEventListener('focusin', intent); }
}

/** runs the boot with the app veiled; if it throws, the app shows at once as far as it got, motion on and `hx:ready` sent (what waits
    for the shell, a notice or the first run's page, goes on), and the caller shows the error: never a blank window */
export function veiled(app: HTMLElement, boot: () => void): void {
  app.classList.add('is-veiled');
  try { boot(); } catch (err) { app.classList.remove('is-veiled', 'is-booting'); emit('hx:ready', { state }); throw err; }
}
