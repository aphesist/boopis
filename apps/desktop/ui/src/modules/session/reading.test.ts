/* The session composer reads its draft (feedforward, reading.ts): marks after a pause, the line's hints, a mark's menu, and the
   readings that travel with the message; nothing when Settings turned it off. */
import { beforeEach, describe, expect, it } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { store } from '../../data/store';
import { emitter } from '../../data/store';
import type { AgentTurn, Conversation, ConversationEvent, DataProvider, ReadRequest, ReadResult, SendMeta, Turn } from '../../data';
import { mountView } from './conversation';

const agent = (o: Partial<AgentTurn> = {}): AgentTurn => ({ id: 'a1', role: 'assistant', model: 'sonnet 5.5', time: '', cost: '', stepCount: 0, steps: [], paragraphs: ['Done.'], bullets: [], status: 'done', ...o });
let root: HTMLElement, blankWaits: string | null = null;
const calls: Array<[string, ...unknown[]]> = [];
const q = <T extends HTMLElement = HTMLElement>(s: string): T => { const n = root.querySelector<T>(s); if (!n) throw new Error('missing ' + s); return n; };
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
function boot(start: Turn[], more: Partial<DataProvider> = {}): void {
  const ev = emitter<ConversationEvent>(), base = createMockProvider({ simulate: false });
  calls.length = 0;
  const p: DataProvider = {
    ...base,
    details: { ...base.details, todos: store([]) },
    sessions: { ...base.sessions, list: store([{ id: 's1', project: 'boopis', title: 'Fix the dock', when: '', branch: 'w32/dock-paint' }]), draft: () => '',
      conversation: () => ({ snapshot: (): Conversation => ({ turns: start }), subscribe: (fn) => ev.subscribe(fn) }),
      send: (...a: unknown[]) => { calls.push(['send', ...a]); }, answerBlank: (...a: unknown[]) => { calls.push(['blank', ...a]); }, blankToAnswer: () => blankWaits },
    ...more
  };
  setProvider(p);
  document.body.innerHTML = '<div id="v"></div>';
  root = document.getElementById('v') as HTMLElement;
  mountView(root);
}
const type = (t: string): void => { const c = q('.ss-composer .k7-composer__text'); c.textContent = t; c.dispatchEvent(new Event('input', { bubbles: true })); };
const enter = (): void => { q('.ss-composer .k7-composer__text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); };
beforeEach(() => {
  localStorage.clear(); blankWaits = null;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } };
});

describe('the composer reads the draft (feedforward)', () => {
  const DRAFT = 'refactor the billing helpers and ship it ';
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const reader = (reads: ReadRequest[]) => ({
    read: (req: ReadRequest): Promise<ReadResult> => {
      reads.push(req);
      const at = req.draft.indexOf('ship it');
      return Promise.resolve({ rev: req.rev, stale: false, level: null, assumptions: [{ id: 'x1', text: 'the tests run first' }],
        marks: at < 0 ? [] : [{ id: 'm1', at, text: 'ship it', kind: 'ambiguous', reading: 'When done', question: 'What does ship it mean?', options: [{ value: 'pr', label: 'open a pull request', desc: '' }, { value: 'push', label: 'push to main', desc: '' }], guess: 'pr', free: true }] });
    }
  });

  it('marks the words after a pause, says what it will assume, and a pick turns the mark solid and travels with the message', async () => {
    const reads: ReadRequest[] = [];
    boot([{ id: 'u1', role: 'user', at: '09:42', text: 'Fix it.' }, agent()], { feedforward: reader(reads) });
    type(DRAFT);
    expect(reads).toHaveLength(0);
    await wait(700);
    expect(reads.map((r) => r.draft)).toEqual([DRAFT]);
    const m = q('.ss-composer .k7-mark[data-ff]');
    expect([m.textContent, m.dataset['mark']]).toEqual(['ship it', 'shown']);
    expect(q('.ss-composer .k7-composer__hint').textContent).toBe('Will assume: open a pull request, the tests run first');
    m.click();
    const menus = document.querySelectorAll<HTMLElement>('.k7-menu[data-floating]');
    const menu = menus[menus.length - 1] as HTMLElement;
    expect(menu.textContent).toContain('What does ship it mean?');
    expect(menu.querySelector('[data-ff-typed]')).toBeTruthy();   /* the reader takes a typed answer here */
    (menu.querySelector('[data-value="push"]') as HTMLElement).click();
    await wait(30);
    expect(q('.ss-composer .k7-mark[data-ff]').dataset['mark']).toBe('chosen');
    expect([...root.querySelectorAll('.ss-composer .k7-composer__hint')].map((h) => h.textContent)).toEqual(['Will assume: the tests run first', 'Sent with it: push to main']);
    enter();
    await tick(); await tick();
    const sent = calls.find((c) => c[0] === 'send');
    expect((sent?.[3] as SendMeta).feedforward).toEqual({
      draftId: reads[0]?.draftId,
      readings: [{ id: 'm1', text: 'ship it', kind: 'ambiguous', reading: 'When done', value: 'push', label: 'push to main', source: 'user' }],
      assumptions: [{ id: 'x1', text: 'the tests run first' }]
    });
  });

  it('reads nothing when Settings turned it off', async () => {
    localStorage.setItem('hx.v6.feedforward', JSON.stringify({ on: false }));
    const reads: ReadRequest[] = [];
    boot([{ id: 'u1', role: 'user', at: '09:42', text: 'Fix it.' }, agent()], { feedforward: reader(reads) });
    type(DRAFT);
    await wait(700);
    expect(reads).toHaveLength(0);
    expect(root.querySelector('.ss-composer .k7-mark[data-ff]')).toBeNull();
    enter();
    await tick(); await tick();
    expect((calls.find((c) => c[0] === 'send')?.[3] as SendMeta).feedforward).toBeUndefined();
  });

  it('reads nothing while one blank waits: Send answers the blank and no readings travel (blanks spec 4.1)', async () => {
    const reads: ReadRequest[] = [];
    blankWaits = 'b1';
    boot([{ id: 'u1', role: 'user', at: '09:42', text: 'Fix it.' }, agent()], { feedforward: reader(reads) });
    type(DRAFT);
    await wait(700);
    expect(reads).toHaveLength(0);
    expect(root.querySelector('.ss-composer .k7-mark[data-ff]')).toBeNull();
    enter();
    await tick(); await tick();
    expect(calls).toContainEqual(['blank', 's1', DRAFT.trim(), blankWaits]);
    expect(calls.find((c) => c[0] === 'send')).toBeUndefined();
  });
});
