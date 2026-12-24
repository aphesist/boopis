import { kit } from '@boopis/ui';
import { data } from '../../data';
import type { OnboardingSource } from '../../data';
import { S, savePast, undoable, type Past, type State } from './chat-state';
import type { AddConnector, ConnectorEnd } from '../../data/places';
import { ledger } from './ledger';
import { liveIntoView, reveal } from './thread-view';

type Offer = NonNullable<Past['connector']>;
let running = false;
let rowDrawn: ((all?: boolean) => void) | null = null;
export function drawRowWith(fn: (all?: boolean) => void): () => void {
  rowDrawn = fn;
  return () => { if (rowDrawn !== fn) return; rowDrawn = null; if (running && !confirmed) { running = false; S.conn = { state: 'idle', why: '' }; } };
}
let confirmed = false;
function madeIds(names: readonly string[]): string[] {
  const all = data().bots.snapshot().bots, key = (s: string): string => s.toLowerCase();
  return names.flatMap((n) => all.filter((b) => key(b.id) === key(n) || key(b.name) === key(n)).slice(0, 1).map((b) => b.id));
}
export const addable = (o: Offer): boolean => !!o.bots?.length && (madeIds(o.bots).length === o.bots.length || ledger().bots === 'todo');
function madeAll(o: Offer): Promise<readonly string[]> {
  const names = o.bots ?? [];
  return new Promise((ok, no) => {
    const look = (): boolean => {
      const ids = madeIds(names);
      if (ids.length === names.length && !S.building) { ok(ids); return true; }
      if (ledger().bots === 'todo') return false;
      no(new Error(names.join(' and ') + (names.length > 1 ? ' were' : ' was') + ' not made.')); return true;
    };
    if (look()) return;
    S.conn = { state: 'waiting', why: '' }; rowDrawn?.();
    const t = window.setInterval(() => { if (look()) window.clearInterval(t); }, 400);
  });
}
const end = (k: State['conn']): void => { running = false; S.conn = k; savePast(); rowDrawn?.(); };
const sentence = (err: unknown): string => (err instanceof Error && err.message ? err.message.replace(/[\s.]+$/, '') : 'It did not work') + '.';
export const checkable = (o: Offer): boolean => !!data().onboarding?.installed && !!o.bots?.length && madeIds(o.bots).length === o.bots.length;
export function againInChat(src: OnboardingSource, o: Offer, how: 'test' | 'signin'): void {
  if (running || !src.installed || !checkable(o)) return;
  running = true; const was = S.conn;
  S.conn = { state: how === 'signin' ? 'signing' : 'testing', why: '' }; rowDrawn?.();
  void src.installed(o.id, madeIds(o.bots ?? []), how).then((r) => { end(r ? endOf(r, was) : { state: 'idle', why: '' }); }, (err: unknown) => { end({ state: was.state, why: sentence(err) }); });
}
const endOf = (r: Omit<ConnectorEnd, 'state'>, was?: State['conn']): State['conn'] => (r.signin ? { state: 'signin', why: '' }
  : r.broken ? (r.unsure && was?.state === 'broken' && was.why ? was : { state: 'broken', why: r.broken }) : { state: 'added', why: '' });
export function addInChat(add: AddConnector, o: Offer, after: HTMLElement): void {
  if (running || !addable(o)) return;
  running = true; confirmed = false;
  const flow = document.createElement('div'); flow.className = 'hx-ob__flow'; after.after(flow);
  const show = (...kids: Node[]): void => { flow.replaceChildren(...kids); kit.wire(flow); requestAnimationFrame(() => { reveal(flow); }); };
  const choose = (ways: ReadonlyArray<{ label: string; value: string; desc: string }>): Promise<string | null> => new Promise((pick) => {
    const rows = '<div role="group" aria-label="Ways to run ' + o.name.replace(/[<>&"]/g, '') + '">' + ways.map((w) => kit.html.optionRow({ label: w.label, meaning: w.desc, value: w.value, attrs: { tabindex: '0' } })).join('') + '</div>';
    const card = kit.askCard({ variant: 'form', state: 'asked', who: 'Add ' + o.name, ask: 'Which way should ' + o.name + ' run?', word: { text: '' }, fields: rows, answers: [{ label: 'Not now', value: '' }] });
    card.addEventListener('click', (e) => { const t = e.target as Element, row = t.closest<HTMLElement>('[data-kit~="OptionRow"]'), no = t.closest('.k7-ask__answers [data-value=""]'); if (row) pick(row.dataset['value'] ?? null); else if (no) pick(null); });
    show(card);
  });
  const start = (): void => { S.conn = { state: 'busy', why: '' }; rowDrawn?.(); };
  void add(o.id, { show, choose, start, names: () => o.bots ?? [], ready: () => { confirmed = true; requestAnimationFrame(() => { liveIntoView(after); }); return madeAll(o); } }).then((r) => { end(r.state === 'cancelled' ? { state: 'idle', why: '' } : endOf(r)); },
    (err: unknown) => { end({ state: 'failed', why: sentence(err) }); })
    .finally(() => { flow.remove(); });
}

export async function checkKept(src: OnboardingSource): Promise<void> {
  const built = S.past.flatMap((p) => (p.sys && p.hash ? [p.hash] : []));
  if (built.length && data().teamPlans) {
    const list = await data().teamPlans?.list().catch(() => [] as never[]) ?? [];
    let changed = false;
    for (const h of built) {
      const can = list.some((p) => p.hash === h && p.state === 'applied') && !list.some((p) => p.undoes === h && p.state !== 'rejected' && p.state !== 'expired');
      if (can !== undoable.has(h)) { if (can) undoable.add(h); else undoable.delete(h); changed = true; }
    }
    if (changed) rowDrawn?.(true);
  }
  const offer = S.past.find((p) => p.connector)?.connector;
  if (!offer || running) return;
  const ids = madeIds(offer.bots ?? []), all = !!offer.bots?.length && ids.length === offer.bots.length;
  const there = all ? await src.installed?.(offer.id, ids).catch(() => undefined) : null;
  if (running) return;
  const was = ['busy', 'waiting', 'testing', 'signing'].includes(S.conn.state) ? 'idle' : S.conn.state;
  const next: State['conn'] = there === undefined ? { state: was, why: S.conn.why } : there === null ? { state: 'idle', why: '' } : endOf(there, S.conn);
  if (next.state !== S.conn.state || next.why !== S.conn.why) { S.conn = next; savePast(); rowDrawn?.(true); }
}
