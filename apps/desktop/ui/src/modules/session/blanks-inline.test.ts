/* A session's blank inline in its reply (docs/specs/blanks-inline.md section 4): waiting with the countdown to the plugin's deadline, answered
   with the reply going on in the same bubble, lapsed to the guess with the question as the card under the reply; Send answers it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { emitter, store } from '../../data/store';
import type { AgentTurn, BlankData, Conversation, ConversationEvent, DataProvider, Turn } from '../../data';
import { mountView } from './conversation';

const NOW = Date.parse('2026-12-15T05:00:00.000Z');
const SAID = 'Looking at the config.';
const BLANK: BlankData = { id: 'b1', question: 'Which environment should this deploy to?', short: 'Which environment?', options: ['staging', 'production'], free: ['You answered', '.'], deadline: '2026-12-15T05:00:42.000Z', at: SAID.length };
const agent = (o: Partial<AgentTurn> = {}): AgentTurn => ({ id: 'a1', role: 'assistant', model: 'sonnet 5.5', time: '', cost: '', stepCount: 0, steps: [], paragraphs: [SAID], bullets: [], status: 'running', startedAt: NOW, blank: BLANK, ...o });
let ev: ReturnType<typeof emitter<ConversationEvent>>, root: HTMLElement, open: string | null;
const calls: Array<[string, ...unknown[]]> = [];
const q = <T extends HTMLElement = HTMLElement>(s: string): T => { const n = root.querySelector<T>(s); if (!n) throw new Error('missing ' + s); return n; };
function boot(turns: Turn[]): void {
  ev = emitter<ConversationEvent>();
  const base = createMockProvider({ simulate: false });
  calls.length = 0;
  const p: DataProvider = {
    ...base,
    details: { ...base.details, todos: store([]) },
    sessions: { ...base.sessions, list: store([{ id: 's1', project: 'boopis', title: 'Deploy', when: '', branch: 'main' }]), draft: () => '',
      conversation: () => ({ snapshot: (): Conversation => ({ turns }), subscribe: (fn) => ev.subscribe(fn) }),
      send: (...a: unknown[]) => { calls.push(['send', ...a]); }, answerBlank: (...a: unknown[]) => { calls.push(['blank', ...a]); }, blankToAnswer: () => open }
  };
  setProvider(p);
  document.body.innerHTML = '<div id="v"></div>';
  root = document.getElementById('v') as HTMLElement;
  mountView(root);
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  open = null;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } };
});
afterEach(() => { vi.useRealTimers(); });

describe('a blank inline in the reply', () => {
  it('waits in the same bubble, right after what was said, and counts down to the plugin\'s deadline', () => {
    boot([{ id: 'u1', role: 'user', at: '05:00', text: 'Deploy it.' }, agent()]);
    const bubble = q('[data-part="text"] [data-kit~="Bubble"]');
    const paras = [...bubble.querySelectorAll('p')];
    expect(paras[0]?.textContent).toBe(SAID);
    expect(paras[1]?.querySelector('.k7-blank[data-blank="waiting"]')).not.toBeNull();
    expect(q('[data-deadline] .k7-count').textContent).toBe('0:42');
    expect(q('.k7-blank__word').textContent).toBe('waiting for you');
    expect(q('.k7-status__phrase').textContent).toBe('Waiting for you');
    vi.advanceTimersByTime(2000);
    expect(q('[data-deadline] .k7-count').textContent).toBe('0:40');
    vi.advanceTimersByTime(60_000);
    expect(q('[data-deadline] .k7-count').textContent).toBe('0:00');
  });
  it('answered in time: your words fill it and the reply goes on below it, in the same bubble', () => {
    boot([{ id: 'u1', role: 'user', at: '05:00', text: 'Deploy it.' }, agent()]);
    ev.emit({ type: 'blank-answered', turnId: 'a1', answer: 'production' });
    ev.emit({ type: 'turn-text', turnId: 'a1', paragraphs: [SAID, 'Deploying to production now.'] });
    ev.emit({ type: 'turn-finished', turnId: 'a1', time: '9s', cost: '', stepCount: 0, paragraphs: [SAID, 'Deploying to production now.'], stopped: false });
    expect(root.querySelectorAll('[data-turn="agent"] [data-kit~="Bubble"]')).toHaveLength(1);
    const paras = [...q('[data-part="text"] [data-kit~="Bubble"]').querySelectorAll('p')].map((p) => p.textContent);
    expect(paras).toEqual([SAID, 'Which environment should this deploy to? production', 'Deploying to production now.']);
    expect(q('[data-blank="filled"]').textContent).toBe('production');
    expect(root.querySelector('[data-deadline]')).toBeNull();
  });
  it('lapsed: the guess in its place marked "(my guess)", and the question as the card under the reply', () => {
    const lapsed: BlankData = { id: 'b1', question: BLANK.question, short: BLANK.short, options: BLANK.options, guess: 'staging', at: SAID.length };
    boot([{ id: 'u1', role: 'user', at: '05:00', text: 'Deploy it.' }, agent({ status: 'done', paragraphs: [SAID, 'Assumed staging.'], blank: lapsed })]);
    expect(q('[data-blank="lapsed"]').textContent).toBe('staging');
    expect(q('.k7-blank').textContent).toBe('staging (my guess)');
    const card = q('.k7-ask[data-blank]');
    expect(card.dataset['variant']).toBe('lapsed');
    expect(card.querySelector('.k7-ask__sub')?.textContent).toBe('I went on with my guess: staging');
    (card.querySelector('[data-value="production"]') as HTMLElement).click();
    expect(calls).toEqual([['blank', 's1', 'production', 'b1']]);
  });
  it('Send answers the one blank that waits, and never sends a message', () => {
    open = 'b1';
    boot([{ id: 'u1', role: 'user', at: '05:00', text: 'Deploy it.' }, agent()]);
    const text = q('.ss-composer .k7-composer__text');
    text.textContent = 'production';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    text.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(calls).toEqual([['blank', 's1', 'production', 'b1']]);
  });
  it('two blanks in one turn: both inline in order, each with its card, and a click answers the blank it was on', () => {
    const first: BlankData = { id: 'b1', question: BLANK.question, short: BLANK.short, options: BLANK.options, guess: 'staging', at: SAID.length };
    const second: BlankData = { id: 'b2', question: 'Which region?', short: 'Region', options: ['eu', 'us'], deadline: new Date(Date.now() + 30_000).toISOString(), at: (SAID + '\n\nAssumed staging.').length, before: [first] };
    boot([{ id: 'u1', role: 'user', at: '05:00', text: 'Deploy it.' }, agent({ paragraphs: [SAID, 'Assumed staging.'], blank: second })]);
    expect([...root.querySelectorAll('.ss-q')].map((p) => p.textContent?.split('?')[0])).toEqual(['Which environment should this deploy to', 'Which region']);
    const cards = [...root.querySelectorAll<HTMLElement>('.k7-ask[data-blank]')];
    expect(cards.map((c) => c.dataset['variant'])).toEqual(['lapsed', 'question']);
    (cards[0]?.querySelector('[data-value="production"]') as HTMLElement).click();
    (cards[1]?.querySelector('[data-value="eu"]') as HTMLElement).click();
    expect(calls).toEqual([['blank', 's1', 'production', 'b1'], ['blank', 's1', 'eu', 'b2']]);    /* the earlier blank answered late: its sentence in the reply is drawn filled */
    ev.emit({ type: 'blank-opened', turnId: 'a1', blank: { ...second, before: [{ ...first, answer: 'production' }] } });
    expect(q('[data-blank="filled"]').textContent).toBe('production');
  });
});
