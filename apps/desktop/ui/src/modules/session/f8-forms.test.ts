// @vitest-environment jsdom
/* The Session tab's answers from the store (session/index.ts): F8's stops are the list's Needs you flag (a key press loads nothing), a stop
   lands on what waits in its session (a form card, a hold); before the tab mounts its attention follows the session it would open. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { emitter, store } from '../../data/store';
import type { Store } from '../../data/store';
import type { AgentTurn, Conversation, ConversationEvent, DataProvider, FormSpec, SessionSummary, Turn } from '../../data';
import { resetBus } from '../../core/bus';
import { needsOf, registered } from '../../core/registry';
import { state } from '../../core/state';
import '../cards';
import './index';
import { VIEW } from './conversation';
import { nextAttention } from '../shell/regions';

const CARD: FormSpec = { id: 'f-key', kind: 'credential', title: 'The deploy key', schema: { properties: { key: { type: 'string', title: 'Key' } }, required: ['key'] } };
const APPROVE: FormSpec = { id: 'f-ok', kind: 'approval', title: 'Deploy to staging?', schema: {} };
const PERM: FormSpec = { id: 'f-perm', kind: 'permission', title: 'Allow this change?', file: 'a.css', diff: '+a', schema: { properties: { choice: { type: 'string', enum: ['once', 'session', 'deny'] } } } };
const agent = (o: Partial<AgentTurn> = {}): AgentTurn => ({ id: 'a1', role: 'assistant', model: 'sonnet 5.5', time: '', cost: '', stepCount: 0, steps: [], paragraphs: ['Done.'], bullets: [], status: 'done', ...o });
const TURNS: Record<string, Turn[]> = {
  s1: [agent()], s2: [agent({ id: 'a2', forms: [CARD] })], s3: [agent({ id: 'a3', forms: [APPROVE] })],
  s5: [agent({ id: 'a5', forms: [CARD, PERM, APPROVE], blank: { question: 'Keep the alias?', options: ['yes', 'no'] } } as unknown as Partial<AgentTurn>)],
  s6: [agent({ id: 'a6', forms: [{ id: 'f-plan', kind: 'plan', title: 'The plan', schema: {} }] })],
  s4: [agent({ id: 'a4', blank: { question: 'Keep the alias?', options: ['yes', 'no'] } } as unknown as Partial<AgentTurn>)]
};
let loads: string[] = [], list: Store<readonly SessionSummary[]>;
function provider(rows: SessionSummary[]): void {
  const base = createMockProvider({ simulate: false });
  const ev = emitter<ConversationEvent>();
  list = store<readonly SessionSummary[]>(rows);
  loads = [];
  setProvider({
    ...base,
    details: { ...base.details, todos: store([]) },
    sessions: { ...base.sessions, draft: () => '', list,
      conversation: (id: string) => { loads.push(id); return { snapshot: (): Conversation => ({ turns: TURNS[id] ?? [] }), subscribe: (fn) => ev.subscribe(fn) }; } }
  } as DataProvider);
}
function mount(): void {
  document.body.innerHTML = '<div id="hx-list-session"></div><div id="hx-view-session"></div><div id="hx-view-bots"></div><div id="hx-sr"></div>';
  Object.assign(state, { tab: 'session' });
  registered('session-list')?.mount(document.getElementById('hx-list-session') as HTMLElement);
  registered('session')?.mount(document.getElementById('hx-view-session') as HTMLElement);
}
beforeEach(() => {
  vi.useFakeTimers(); resetBus();
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } };
  Element.prototype.scrollIntoView = (): void => undefined;
});

describe('F8 over the Session tab', () => {
  it('takes its stops from the list\'s flag alone: no conversation is loaded to count them', () => {
    provider([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's2', project: 'b', title: 'two', when: '2h', needs: 'question' }, { id: 's3', project: 'b', title: 'three', when: '3h', needs: 'approval' }]);
    mount();
    loads = [];
    expect(needsOf('session')?.ids()).toEqual(['s2', 's3']);
    expect(loads).toEqual([]);
  });
  it('opens a session whose form card waits, and lands on the card', () => {
    provider([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's2', project: 'b', title: 'two', when: '2h', needs: 'question' }]);
    mount();
    expect(VIEW.current).toBe('s1');
    nextAttention(1); vi.advanceTimersByTime(200);
    expect(VIEW.current).toBe('s2');
    expect(document.activeElement?.closest('hx-card')).not.toBeNull();
  });
  it('a session waiting on Hold to approve, with no blank, is a stop: the focus lands on its hold', () => {
    provider([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's3', project: 'b', title: 'three', when: '3h', needs: 'approval' }]);
    mount();
    nextAttention(1); vi.advanceTimersByTime(200);
    expect(VIEW.current).toBe('s3');
    expect(document.activeElement?.closest('[data-kit~="AskCard"]')?.getAttribute('data-state')).toBe('needs');
    expect(document.activeElement?.hasAttribute('data-hold') || !!document.activeElement?.closest('[data-hold]')).toBe(true);
  });
});

describe('F8 inside one session', () => {
  it('each waiting part is its own stop: holds (the permission row, the approval), then the blank, then the form card; then the next session', () => {
    provider([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's5', project: 'b', title: 'five', when: '1h', needs: 'approval' }, { id: 's2', project: 'b', title: 'two', when: '2h', needs: 'question' }]);
    mount();
    const where = (): string => { const a = document.activeElement as HTMLElement;
      return a.closest('[data-hold]') ? (a.closest('[data-kit~="AskCard"]') ? 'approval' : 'row') : a.closest('[data-blank]') ? 'blank' : a.closest('hx-card') ? 'card' : a.id || a.tagName; };
    const got: string[] = [];
    for (let i = 0; i < 5; i++) { nextAttention(1); vi.advanceTimersByTime(200); got.push(VIEW.current + ':' + where()); }
    expect(got).toEqual(['s5:row', 's5:approval', 's5:blank', 's5:card', 's2:card']);
  });
  it('a stop is any session the list flags, a question as much as an approval: running sessions with a question stay in Working but are stops', () => {
    provider([{ id: 's1', project: 'b', title: 'one', when: 'now', running: true, needs: 'question' }, { id: 's3', project: 'b', title: 'three', when: '3h', needs: 'approval' }]);
    mount();
    expect(needsOf('session')?.ids()).toEqual(['s3', 's1']);
  });
});

describe('F8 over form cards with a hold, and the open session', () => {
  it('a plan card (a hold, no fields) is one stop, not stuck on: the next press goes on to the next session', () => {
    provider([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's6', project: 'b', title: 'six', when: '1h', needs: 'question' }, { id: 's2', project: 'b', title: 'two', when: '2h', needs: 'question' }]);
    mount();
    const got: string[] = [];
    for (let i = 0; i < 4; i++) { nextAttention(1); vi.advanceTimersByTime(200); got.push(VIEW.current + ':' + String(!!document.activeElement?.closest('hx-card'))); }
    expect(got).toEqual(['s6:true', 's2:true', 's6:true', 's2:true']);
  });
  it('the open session is a stop when its view shows a part unanswered, though its row has no flag; read from the view, nothing loaded', () => {
    provider([{ id: 's4', project: 'b', title: 'four', when: 'now' }, { id: 's1', project: 'b', title: 'one', when: '1h' }]);
    mount();
    expect(VIEW.current).toBe('s4');
    loads = [];
    expect(needsOf('session')?.ids()).toEqual(['s4']);
    expect(loads).toEqual([]);
  });
});

describe('F8 after the person opens another session', () => {
  it('lands on that session as itself, then goes on: s4, s2, s4 (never s2 twice)', async () => {
    const { session } = await import('./index');
    provider([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's4', project: 'b', title: 'four', when: '1h', needs: 'question' }, { id: 's2', project: 'b', title: 'two', when: '2h', needs: 'question' }]);
    mount();
    const got: string[] = [];
    for (let k = 0; k < 3; k++) {
      nextAttention(1); vi.advanceTimersByTime(200);
      got.push(VIEW.current + ' ' + (document.getElementById('hx-sr')?.textContent ?? ''));
      if (k === 0) session.select('s2');   /* the person clicks s2 */
    }
    expect(got).toEqual(['s4 1 of 2 that need you', 's2 2 of 2 that need you', 's4 1 of 2 that need you']);
  });
});

/* fresh modules: the badge's list subscription and its last count are the module's own */
async function fresh(first: SessionSummary[]): Promise<{ rows: Store<readonly SessionSummary[]>; ev: ReturnType<typeof emitter<ConversationEvent>>; got: number[]; ids: () => string[] | undefined; current: () => string }> {
  vi.resetModules();
  const bus = await import('../../core/bus'), reg = await import('../../core/registry'), st = await import('../../core/state');
  const dataMod = await import('../../data'), stores = await import('../../data/store');
  await import('../cards'); await import('./index');
  const { VIEW: view } = await import('./conversation');
  const rows = stores.store<readonly SessionSummary[]>(first), ev = stores.emitter<ConversationEvent>(), base = createMockProvider({ simulate: false });
  dataMod.setProvider({ ...base, details: { ...base.details, todos: stores.store([]) },
    sessions: { ...base.sessions, draft: () => '', list: rows, conversation: (id: string) => ({ snapshot: (): Conversation => ({ turns: TURNS[id] ?? [] }), subscribe: (fn) => ev.subscribe(fn) }) } } as DataProvider);
  const got: number[] = [];
  bus.on('hx:attention', (d) => { if (d.source === 'session') got.push(d.count); });
  document.body.innerHTML = '<div id="hx-list-session"></div><div id="hx-view-session"></div><div id="hx-sr"></div>';
  Object.assign(st.state, { tab: 'session' });
  reg.registered('session-list')?.mount(document.getElementById('hx-list-session') as HTMLElement);
  reg.registered('session')?.mount(document.getElementById('hx-view-session') as HTMLElement);
  return { rows, ev, got, ids: () => reg.needsOf('session')?.ids(), current: () => view.current };
}
describe('the badge follows what the open session draws', () => {
  it('goes to 0 once the blank is drawn answered, though the list cleared its flag before the redraw', async () => {
    const f = await fresh([{ id: 's4', project: 'b', title: 'four', when: 'now', needs: 'question' }, { id: 's1', project: 'b', title: 'one', when: '1h' }]);
    expect([f.current(), f.got.at(-1)]).toEqual(['s4', 1]);
    /* the live provider's order: the row's flag goes first, while the blank is still drawn open, then the answer */
    f.rows.set([{ id: 's4', project: 'b', title: 'four', when: 'now' }, { id: 's1', project: 'b', title: 'one', when: '1h' }]);
    f.ev.emit({ type: 'blank-answered', turnId: 'a4', answer: 'yes' });
    expect(f.got.at(-1)).toBe(0);
    expect(f.ids()).toEqual([]);
  });
  it('a form card opened in the open session counts once drawn, and stops counting once drawn resolved', async () => {
    const f = await fresh([{ id: 's1', project: 'b', title: 'one', when: 'now' }]);
    expect([f.current(), f.got.at(-1)]).toEqual(['s1', 0]);
    f.ev.emit({ type: 'form-opened', turnId: 'a1', form: CARD });
    expect(f.got.at(-1)).toBe(1);
    f.ev.emit({ type: 'form-resolved', turnId: 'a1', formId: CARD.id, status: 'cancelled' });
    expect(f.got.at(-1)).toBe(0);
  });
});

describe('the Session tab\'s prepare', () => {
  it('counts the stops before the tab mounts, and follows the list as its flags change', async () => {
    vi.resetModules();
    const fresh = { bus: await import('../../core/bus'), reg: await import('../../core/registry'), data: await import('../../data'), store: await import('../../data/store') };
    await import('./index');
    const rows = fresh.store.store<readonly SessionSummary[]>([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's4', project: 'b', title: 'four', when: '1h', needs: 'question' }]);
    const base = createMockProvider({ simulate: false });
    fresh.data.setProvider({ ...base, sessions: { ...base.sessions, list: rows } } as DataProvider);
    const got: number[] = [];
    fresh.bus.on('hx:attention', (d) => { if (d.source === 'session') got.push(d.count); });
    fresh.reg.registered('session')?.prepare?.();
    expect(got).toEqual([1]);
    rows.set([{ id: 's4', project: 'b', title: 'four', when: '1h', needs: 'question' }, { id: 's1', project: 'b', title: 'one', when: 'now', needs: 'approval' }]);
    expect(got).toEqual([1, 2]);
  });
});
