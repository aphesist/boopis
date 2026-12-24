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
async function fresh(first: SessionSummary[]): Promise<{ rows: Store<readonly SessionSummary[]>; ev: ReturnType<typeof emitter<ConversationEvent>>; got: number[]; ids: () => string[] | undefined; current: () => string; f8: (dir?: 1 | -1) => string; select: (id: string) => void }> {
  vi.resetModules();
  const bus = await import('../../core/bus'), reg = await import('../../core/registry'), st = await import('../../core/state');
  const dataMod = await import('../../data'), stores = await import('../../data/store');
  await import('../cards'); const { session } = await import('./index');
  const { VIEW: view } = await import('./conversation'), { nextAttention: next } = await import('../shell/regions');
  const rows = stores.store<readonly SessionSummary[]>(first), ev = stores.emitter<ConversationEvent>(), base = createMockProvider({ simulate: false });
  dataMod.setProvider({ ...base, details: { ...base.details, todos: stores.store([]) },
    sessions: { ...base.sessions, draft: () => '', list: rows, conversation: (id: string) => ({ snapshot: (): Conversation => ({ turns: TURNS[id] ?? [] }), subscribe: (fn) => ev.subscribe(fn) }) } } as DataProvider);
  const got: number[] = [];
  bus.on('hx:attention', (d) => { if (d.source === 'session') got.push(d.count); });
  document.body.innerHTML = '<div id="hx-list-session"></div><div id="hx-view-session"></div><div id="hx-sr"></div>';
  Object.assign(st.state, { tab: 'session' });
  reg.registered('session-list')?.mount(document.getElementById('hx-list-session') as HTMLElement);
  reg.registered('session')?.mount(document.getElementById('hx-view-session') as HTMLElement);
  /* where F8 lands: the session, and what kind of part */
  const where = (): string => { const a = document.activeElement as HTMLElement;
    return view.current + ':' + (a.closest('[data-hold]') ? (a.closest('[data-kit~="AskCard"]') ? 'approval' : 'row') : a.closest('[data-blank]') ? 'blank' : a.closest('hx-card') ? 'card:' + String((a.closest('hx-card') as unknown as { data: { id: string } }).data.id) : a.id || a.tagName); };
  const f8 = (dir: 1 | -1 = 1): string => { next(dir); vi.advanceTimersByTime(200); return where(); };
  return { rows, ev, got, ids: () => reg.needsOf('session')?.ids(), current: () => view.current, f8, select: (id) => { session.select(id); } };
}
const CARD2: FormSpec = { id: 'f-host', kind: 'setup', title: 'The host', schema: { properties: { host: { type: 'string', title: 'Host' } } } };
describe('F8 by part keys over real redraws', () => {
  it('a second card form opening in the same turn rebuilds every card: F8 goes on to it, not to the next session', async () => {
    const f = await fresh([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's2', project: 'b', title: 'two', when: '1h', needs: 'question' }, { id: 's3', project: 'b', title: 'three', when: '2h', needs: 'approval' }]);
    expect(f.f8()).toBe('s2:card:f-key');
    f.ev.emit({ type: 'form-opened', turnId: 'a2', form: CARD2 });
    expect([f.f8(), f.f8()]).toEqual(['s2:card:f-host', 's3:approval']);
  });
  it('a session reset redraws everything: F8 goes on from the part it was on (row, approval, then blank, card), never back to the row', async () => {
    const f = await fresh([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's5', project: 'b', title: 'five', when: '1h', needs: 'approval' }, { id: 's2', project: 'b', title: 'two', when: '2h', needs: 'question' }]);
    expect([f.f8(), f.f8()]).toEqual(['s5:row', 's5:approval']);
    f.ev.emit({ type: 'reset' });
    expect([f.f8(), f.f8(), f.f8()]).toEqual(['s5:blank', 's5:card:f-key', 's2:card:f-key']);
  });
  it('the person opens a session that is not the next (three stops): F8 goes on from it', async () => {
    const f = await fresh([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's4', project: 'b', title: 'four', when: '1h', needs: 'question' }, { id: 's2', project: 'b', title: 'two', when: '2h', needs: 'question' }, { id: 's3', project: 'b', title: 'three', when: '3h', needs: 'approval' }]);
    expect(f.f8()).toBe('s4:blank');
    f.select('s3');
    expect([f.f8(), f.f8()]).toEqual(['s3:approval', 's4:blank']);
  });
  it('a session not drawn answers no parts, though another session\'s parts are on screen', async () => {
    const f = await fresh([{ id: 's2', project: 'b', title: 'two', when: 'now', needs: 'question' }, { id: 's3', project: 'b', title: 'three', when: '1h', needs: 'approval' }]);
    expect(f.current()).toBe('s2');
    const { needsOf: src } = await import('../../core/registry');
    expect([src('session')?.parts('s2').length, src('session')?.parts('s3').length, src('session')?.shown()]).toEqual([1, 0, 's2']);
  });
});

describe('the keys of what waits in a session', () => {
  it('a tool row, an approval, a blank and a form card: each its own key, none the element fallback, none twice', async () => {
    const f = await fresh([{ id: 's5', project: 'b', title: 'five', when: 'now', needs: 'approval' }]);
    expect(f.current()).toBe('s5');
    const { needsOf: src } = await import('../../core/registry'), { waitKey } = await import('../../core/dom');
    expect((src('session')?.parts('s5') ?? []).map(waitKey)).toEqual(['id:f-perm', 'id:f-ok', 'blank:a5', 'card:f-key']);
  });
});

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
  it('a worker\'s question that Stop closed keeps its row and its change, and waits on nobody', async () => {
    const f = await fresh([{ id: 's1', project: 'b', title: 'one', when: 'now' }]);
    f.ev.emit({ type: 'form-opened', turnId: 'a1', form: { ...PERM, about: { files: [{ path: 'a.css', state: 'changed', rows: [['+', 1, 'new line']], add: 1, del: 0 }] } } });
    expect(f.got.at(-1)).toBe(1);
    f.ev.emit({ type: 'form-resolved', turnId: 'a1', formId: PERM.id, status: 'expired', stopped: true });
    expect(f.got.at(-1)).toBe(0);
    const row = document.querySelector('[data-form-id="f-perm"]');
    expect(row?.classList.contains('k7-tool')).toBe(true);
    expect(row?.textContent).toMatch(/Stopped \d\d:\d\d/);
    expect(row?.textContent).toContain('new line');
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
