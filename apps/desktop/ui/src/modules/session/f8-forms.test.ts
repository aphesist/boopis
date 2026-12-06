// @vitest-environment jsdom
/* The Session tab's answers from the store (session/index.ts): F8's stops are the list's Needs you flag (a key press loads nothing), a stop
   lands on what waits in its session (a form card, a hold); before the tab mounts its attention follows the session it would open. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { emitter, store } from '../../data/store';
import type { Store } from '../../data/store';
import type { AgentTurn, Conversation, ConversationEvent, DataProvider, FormSpec, SessionSummary, Turn } from '../../data';
import { on, resetBus } from '../../core/bus';
import { needsOf, registered } from '../../core/registry';
import { state } from '../../core/state';
import '../cards';
import './index';
import { VIEW } from './conversation';
import { nextAttention } from '../shell/regions';

const CARD: FormSpec = { id: 'f-key', kind: 'credential', title: 'The deploy key', schema: { properties: { key: { type: 'string', title: 'Key' } }, required: ['key'] } };
const APPROVE: FormSpec = { id: 'f-ok', kind: 'approval', title: 'Deploy to staging?', schema: {} };
const agent = (o: Partial<AgentTurn> = {}): AgentTurn => ({ id: 'a1', role: 'assistant', model: 'sonnet 5.5', time: '', cost: '', stepCount: 0, steps: [], paragraphs: ['Done.'], bullets: [], status: 'done', ...o });
const TURNS: Record<string, Turn[]> = {
  s1: [agent()], s2: [agent({ id: 'a2', forms: [CARD] })], s3: [agent({ id: 'a3', forms: [APPROVE] })],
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

describe('the Session tab\'s prepare', () => {
  it('counts the session the view would open, and follows the list when its first changes', () => {
    provider([{ id: 's1', project: 'b', title: 'one', when: 'now' }, { id: 's4', project: 'b', title: 'four', when: '1h' }]);
    const got: number[] = [];
    on('hx:attention', (d) => { if (d.source === 'session') got.push(d.count); });
    registered('session')?.prepare?.();
    expect(got).toEqual([0]);
    list.set([{ id: 's4', project: 'b', title: 'four', when: '1h' }, { id: 's1', project: 'b', title: 'one', when: 'now' }]);
    expect(got).toEqual([0, 1]);
  });
});
