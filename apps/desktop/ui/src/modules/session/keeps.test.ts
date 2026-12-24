// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { viewHasDetails } from '../../core/registry';
import { setState } from '../../core/state';
import { data, setProvider } from '../../data';
import { MIN_COUNCIL } from '../../data/types';
import type { AgentTurn, ChildTask, Conversation, ConversationEvent, DataProvider, FormSpec, SessionSummary, Turn } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { emitter, store } from '../../data/store';
import { syncDividers } from './attribution';
import { childrenBlock, resetChildren, upsertChild } from './children';
import type { ChildHost } from './children';
import { openWhoAnswers } from './composer';
import { VIEW, mountView } from './conversation';
import { openCouncilForm } from './council';
import { mountDetails, overflowEntries } from './details';

const you = (id = 'u1'): Turn => ({ id, role: 'user', at: '09:42', text: 'Fix it.' });
const agent = (o: Partial<AgentTurn> = {}): AgentTurn => ({ id: 'a1', role: 'assistant', model: 'sonnet 5.5', time: '', cost: '', stepCount: 0, steps: [], paragraphs: ['Reading the dock first.'], bullets: [], status: 'running', ...o });
const EDIT: FormSpec = { id: 'f1', kind: 'permission', title: 'Allow this change?', file: 'dock.css', diff: '+a\n-b', schema: { properties: { choice: { type: 'string', enum: ['once', 'session', 'deny'] } } } };
const YES = { ok: true };
const CAPS = store({ launch: { efforts: ['low'], careful: { supervised: YES, auto_edits: YES, auto: YES, full: YES } }, session: { changeEffort: YES, changeModel: YES } });
const GATE = { checks: ['tests'], output: ['FAIL'], files: ['dock.css'], note: 'Nothing was kept.' };
const tick = (ms = 0): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
let root: HTMLElement, ev: ReturnType<typeof emitter<ConversationEvent>>, turns: Turn[];
const q = <T extends HTMLElement = HTMLElement>(s: string): T => { const n = root.querySelector<T>(s); if (!n) throw new Error('missing ' + s); return n; };
const text = (): HTMLElement => q('.ss-composer .k7-composer__text');
const menuRows = (): string[] => [...document.querySelectorAll('.k7-menu[data-floating] [data-kit~="MenuRow"]')].map((r) => (r as HTMLElement).dataset['value'] ?? '');
function boot(start: Turn[], more: (p: DataProvider) => Partial<DataProvider> = () => ({})): void {
  const p = createMockProvider({ simulate: false });
  turns = start; ev = emitter<ConversationEvent>();
  setProvider({ ...p, details: { ...p.details, todos: store([]) },
    sessions: { ...p.sessions, list: store([{ id: 's1', project: 'boopis', title: 'Fix the dock', when: '', branch: 'w32/dock' }]), draft: () => '', conversation: () => ({ snapshot: (): Conversation => ({ turns }), subscribe: (fn) => ev.subscribe(fn) }) }, ...more(p) });
  document.body.innerHTML = '<div id="v"></div>';
  root = document.getElementById('v') as HTMLElement;
  mountView(root);
}
beforeEach(() => {
  localStorage.clear(); kit.notifyReset();
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal('ResizeObserver', class { observe(): void { return; } unobserve(): void { return; } disconnect(): void { return; } });
});
afterEach(() => { kit.closeMenu(); document.body.replaceChildren(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('who answered', () => {
  it('a turn whose model is unknown draws no line, and hides none that stands between two known ones', () => {
    const col = document.createElement('div'), at = (...models: string[]): number => {
      col.innerHTML = models.map((m) => '<article data-hx-turn data-answered="' + m + '"></article>').join('');
      syncDividers(col);
      return col.querySelectorAll('.ss-divider').length;
    };
    expect([at('sonnet 5.5', '', 'sonnet 5.5'), at('sonnet 5.5', '', 'haiku 5.5'), at('', 'haiku 5.5')]).toEqual([0, 1, 0]);
  });
});

describe('a task handed to another model', () => {
  const task = (o: Partial<ChildTask> = {}): ChildTask => ({ id: 't1', subagentId: 'sa', childSession: 'cs', index: 0, goal: 'Review', model: 'haiku 5.5', status: 'running', startedAt: 0, seconds: null, summary: '', ...o } as ChildTask);
  const host = (): ChildHost => ({ col: () => document.body, now: () => Date.now(), stop: vi.fn(), transcript: () => Promise.resolve([]) });
  beforeEach(() => { resetChildren(); });
  it('drawn again under the focus, it gives the focus back to the same control', () => {
    document.body.innerHTML = '<div data-turn-id="a1"></div>';
    document.querySelector('[data-turn-id]')?.append(childrenBlock([task()], host()));
    const stop = (): HTMLElement => { const n = document.querySelector<HTMLElement>('[data-action="stop"] button, button[data-action="stop"]'); if (!n) throw new Error('no Stop'); return n; };
    const was = stop();
    was.focus();
    upsertChild('a1', task({ goal: 'Review the diff' }), host());
    expect(stop()).not.toBe(was);
    expect(document.activeElement).toBe(stop());
  });
  it('has a clock only while one runs', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div data-turn-id="a1"></div>';
    document.querySelector('[data-turn-id]')?.append(childrenBlock([task()], host()));
    expect(vi.getTimerCount()).toBe(1);
    upsertChild('a1', task({ status: 'done', seconds: 3 }), host());
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the composer', () => {
  it('draws its line again only when what the line says changed', () => {
    boot([you(), agent({ status: 'done' })]);
    const line = q('.ss-composer .k7-composer__line');
    VIEW.composer?.redrawLine();
    expect(q('.ss-composer .k7-composer__line')).toBe(line);
  });
  it('a menu it opens stands over its box; the control pressed says it is open, and as it closes the focus is in the text', async () => {
    boot([you(), agent({ status: 'done' })]);
    const plus = q('.ss-composer [data-plus]'), box = q('.ss-composer .k7-composer__box');
    plus.focus(); plus.click();
    expect([plus.getAttribute('aria-expanded'), box.getAttribute('aria-expanded')]).toEqual(['true', null]);
    kit.closeMenu();
    document.querySelector('.k7-menu[data-floating]')?.remove();
    await tick(60);
    expect(plus.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(text());
  });
  it('says why an effort was refused', async () => {
    boot([you()], (p) => ({ sessionControls: { ...p.sessionControls, launch: store({ folder: '/w', careful: 'auto', effort: null, fellBack: false }), capabilities: CAPS, setEffort: () => Promise.resolve('This engine cannot change the effort now.') } as never }));
    let pickOf: (v: string) => void = () => undefined, low = '';
    openWhoAnswers(root, { sessionId: 's1', place: 'above', align: 'start', open: (_a, m) => { pickOf = m.onSelect as (v: string) => void; low = m.entries.flatMap((e) => (typeof e === 'object' && 'value' in e && /low$/.test(String(e.value)) ? [String(e.value)] : []))[0] ?? ''; return null; } });
    pickOf(low);
    await tick();
    expect(kit.notifyText()).toBe('This engine cannot change the effort now.');
  });
});

describe('a turn', () => {
  it('whose answer the provider refuses keeps its form open, and the reason is said', async () => {
    boot([you(), agent({ forms: [EDIT] })], (p) => ({ forms: { ...p.forms, submit: () => Promise.reject(new Error('The engine is not answering.')) } }));
    q('.k7-tool [data-value="session"]').click();
    await tick();
    expect(kit.notifyText()).toBe('The engine is not answering.');
    expect(root.querySelector('.k7-tool [data-value="deny"]')).not.toBeNull();
  });
  it('that is over offers Retry only as the last answer, with nothing running', async () => {
    boot([you(), agent({ status: 'done' }), you('u2'), agent({ id: 'a2', status: 'done' })]);
    const more = async (id: string): Promise<string[]> => {
      kit.closeMenu(); document.querySelector('.k7-menu[data-floating]')?.remove();
      q('[data-turn-id="' + id + '"] .k7-hoverbar [data-act="more"]').click(); await tick();
      return menuRows();
    };
    expect(await more('a1')).not.toContain('retry');
    expect(await more('a2')).toContain('retry');
    turns = [...turns, agent({ id: 'a3' })];
    expect(await more('a2')).not.toContain('retry');
  });
  it('has the thread’s keys on itself; a control inside it keeps Enter and the arrows', () => {
    boot([you(), agent({ status: 'done', steps: [{ title: 'read_file', mono: true, time: '' }] }), you('u2')]);
    const t = q('[data-turn-id="a1"]'), inner = q('[data-turn-id="a1"] .k7-disc__sum');
    const down = (el: HTMLElement): boolean => { const e = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
    inner.focus();
    expect(down(inner)).toBe(false);
    expect(document.activeElement).toBe(inner);
    t.focus();
    expect(down(t)).toBe(true);
    expect(document.activeElement).toBe(q('[data-turn-id="u2"]'));
  });
  it('gives up what only the last turn shows as the next one starts', () => {
    boot([you(), agent({ status: 'done', gate: GATE }), you('u2')]);
    const fix = (): boolean => [...root.querySelectorAll('[data-turn-id="a1"] button')].some((b) => !!b.closest('[data-part="gate"], [data-kit~="FilesCard"]') && b.matches('[data-kit~="Button"]'));
    expect(fix()).toBe(true);
    ev.emit({ type: 'turn-added', turn: agent({ id: 'a2' }) });
    expect(fix()).toBe(false);
  });
  it('with two blanks: each card stands for its own answer', () => {
    const blank = (id: string, answer?: string): object => ({ id, question: 'Which ' + id + '?', short: id, options: ['yes', 'no'], ...(answer ? { answer } : {}) });
    boot([you(), agent({ status: 'done', blank: { ...blank('b2'), before: [blank('b1', 'yes')] } as never })]);
    const state = (part: string): string | undefined => { const c = q('[data-part="' + part + '"]'); return (c.matches('[data-kit~="AskCard"]') ? c : c.querySelector<HTMLElement>('[data-kit~="AskCard"]'))?.dataset['state']; };
    expect([state('blank:b1'), state('blank')]).toEqual(['asked', 'needs']);
  });
});

describe('the thread', () => {
  it('ends with the line that says the engine stopped', async () => {
    boot([you()], (p) => ({ engine: { ...p.engine, state: store({ stopped: true, why: null, restarting: false }) } as never }));
    await tick();
    expect(q('.ss-col').lastElementChild?.hasAttribute('data-engine')).toBe(true);
  });
  it('started with ctrl+Enter goes on in the background, and an empty canvas stays in front; Enter alone goes to it', () => {
    const start = (ctrlKey: boolean): { sent: string | undefined; front: string } => {
      const send = vi.fn<(id: string, text: string) => void>(), draft = (id: string): SessionSummary => ({ id, project: 'boopis', title: 'New session', when: '', draft: true }), list = store<readonly SessionSummary[]>([draft('n0')]);
      boot([], (p) => ({ sessions: { ...p.sessions, list, draft: () => '', send, create: () => { const s = draft('n' + String(list.get().length)); list.set([s, ...list.get()]); return s; }, conversation: () => ({ snapshot: (): Conversation => ({ turns: [] }), subscribe: () => () => undefined }) },
        sessionControls: { ...p.sessionControls, launch: store({ folder: '/w', careful: 'auto', effort: null, fellBack: false }), capabilities: CAPS } as never }));
      const box = q('.ss-new__composer .k7-composer__text');
      box.textContent = 'Fix the dock';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey, bubbles: true, cancelable: true }));
      expect(send.mock.calls.map((c) => c[1])).toEqual(['Fix the dock']);
      return { sent: send.mock.calls[0]?.[0], front: VIEW.current };
    };
    const behind = start(true), first = start(false);
    expect(behind.front).not.toBe(behind.sent);
    expect(first.front).toBe(first.sent);
  });
  it('with no folder to work in sends nothing, keeps your words and asks for the folder', () => {
    const send = vi.fn(), pickFolder = vi.fn(() => Promise.resolve(null));
    boot([], (p) => ({ sessions: { ...data().sessions, ...p.sessions, send, list: store([{ id: 's1', project: 'boopis', title: 'New session', when: '', branch: '', draft: true }]), conversation: () => ({ snapshot: (): Conversation => ({ turns }), subscribe: (fn) => ev.subscribe(fn) }) }, sessionControls: { ...p.sessionControls, launch: store({ folder: null, careful: 'auto', effort: null, fellBack: false }), capabilities: CAPS, pickFolder } as never }));
    const box = q('.ss-new__composer .k7-composer__text');
    box.textContent = 'Fix the dock';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect([send.mock.calls.length, box.textContent, pickFolder.mock.calls.length]).toEqual([0, 'Fix the dock', 1]);
  });
});

describe('the details', () => {
  const pane = (): HTMLElement => {
    const host = document.createElement('div');
    document.body.append(host);
    setState({ right: 'closed' }); mountDetails(host); setState({ right: 'open' });
    return host;
  };
  afterEach(() => { setState({ right: 'closed' }); });
  it('say under Use what the engine said of a cap or a mode it did not take', () => {
    boot([you()], (p) => ({ details: { ...p.details, todos: store([]), notes: store({ governance: 'The cap was not changed.' }) } as never }));
    VIEW.current = 's1';
    expect(pane().textContent).toContain('The cap was not changed.');
  });
  it('a new session with nothing in it has none; its first turn gives it some', () => {
    boot([], (p) => ({ sessions: { ...data().sessions, ...p.sessions, list: store([{ id: 's1', project: 'boopis', title: 'New session', when: '', branch: '', draft: true }]), conversation: () => ({ snapshot: (): Conversation => ({ turns }), subscribe: (fn) => ev.subscribe(fn) }) }, sessionControls: undefined as never }));
    VIEW.current = 's1';
    expect(viewHasDetails('session')).toBe(false);
    turns = [you()];
    expect(viewHasDetails('session')).toBe(true);
  });
  it('offer no Fork where the engine cannot, and say an unknown context is unknown', () => {
    boot([you()], (p) => ({ info: { ...p.info, unavailable: { ...p.info.unavailable, 'sessions.fork': 'Not in this engine.' } }, details: { ...p.details, todos: store([]), context: store({ ...p.details.context.get(), used: 0, total: 0 }) } }));
    VIEW.current = 's1';
    expect(overflowEntries().length).toBeGreaterThan(0);
    expect(overflowEntries().map((e) => e.value)).not.toContain('fork');
    expect(pane().querySelector('[data-pane="context"]')?.textContent).toContain('unknown');
  });
  it('drawn again, keep the focus on the control it was on', () => {
    boot([you()]);
    const host = document.createElement('div');
    document.body.append(host);
    setState({ right: 'closed' });
    mountDetails(host);
    setState({ right: 'open' });
    const row = (): HTMLElement => host.querySelector('[data-pane="context"]') as HTMLElement, was = row();
    was.focus();
    was.click();
    expect(row()).not.toBe(was);
    expect(document.activeElement).toBe(row());
    setState({ right: 'closed' });
  });
});

describe('a council', () => {
  it('of fewer than two models that can be used is said, and no form opens', async () => {
    boot([you()], (p) => ({ council: { ...p.council, can: () => ({ ok: true }), prepare: () => Promise.resolve({ options: [{ value: 'haiku 5.5', label: 'Haiku' }], choice: { members: [], combiner: '' } }) } as never }));
    await openCouncilForm(q('.ss-composer [data-plus]'), 's1', () => undefined);
    expect(kit.notifyText()).toContain(String(MIN_COUNCIL));
    expect(document.querySelector('.k7-menu[data-floating]')).toBeNull();
  });
});
