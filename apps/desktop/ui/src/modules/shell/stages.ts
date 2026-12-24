import { SLOTS } from '../../core/registry';
import type { SlotName } from '../../core/registry';
import { setMounting, state } from '../../core/state';
import { emit } from '../../core/bus';
import type { EventMap, EventName } from '../../core/bus';

export const REVEAL_WAIT_MS = 1000;

export type Side = 'bots' | 'session' | 'details';
const SIDES: Record<Side, readonly SlotName[]> = { bots: ['bots-list', 'bots'], session: ['session-list', 'session'], details: ['session-right'] };
export const NEEDS: ReadonlyMap<EventName, Side> = new Map<EventName, Side>([['hx:bot-select', 'bots'], ['hx:new-bot', 'bots'], ['hx:new-group', 'bots'],
  ['hx:bot-settings', 'bots'], ['hx:onboarding-bots', 'bots'], ['hx:session-select', 'session'], ['hx:new-session', 'session'], ['hx:open-panel', 'details']]);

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
  if (depth) return;
  const now = pending.filter((n) => names.includes(n));
  if (!now.length) return;
  pending = pending.filter((n) => !now.includes(n));
  mountAll(now);
}
export const waiting = (side?: Side): boolean => pending.some((n) => !side || SIDES[side].includes(n));
export function mountSide(side: Side): void { mountOnly(SIDES[side]); }
let deferred: { type: EventName; detail: unknown } | null = null;
export function mountShown(): void {
  const cold = waiting('details');
  if (pending.length) mountOnly([...shownNow()]);
  const d = deferred;
  if (!d || !cold || waiting('details')) return;
  queueMicrotask(() => {
    if (deferred !== d) return;
    deferred = null;
    emit(d.type as 'hx:open-panel', d.detail as EventMap['hx:open-panel']);
  });
}
export function beforeEvent<K extends EventName>(type: K, detail: EventMap[K]): void {
  const side = NEEDS.get(type);
  if (!side) return;
  if (side === 'details') {
    if (state.tab !== 'session') { if (waiting('details')) deferred = { type, detail }; return; }
    deferred = null;
  }
  mountSide(side);
}
export function mountRest(): void { mountOnly([...pending]); }

export function mountStaged(mount: (name: SlotName) => void, prepare: (name: SlotName) => void): void {
  mountOne = mount;
  const now = shownNow();
  mountAll((['dock', ...SLOTS.filter((n) => n !== 'dock')] as SlotName[]).filter((n) => now.has(n)));
  pending = SLOTS.filter((n) => !now.has(n));
  for (const n of pending) prepare(n);
}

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

export function veiled(app: HTMLElement, boot: () => void): void {
  app.classList.add('is-veiled');
  try { boot(); } catch (err) { app.classList.remove('is-veiled', 'is-booting'); emit('hx:ready', { state }); throw err; }
}
