// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import type { BotsEvent, DataProvider, ThreadMessage } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { boardFirstRunBots } from '../../lab/board-fixtures';
import { KEYS, writeJSON } from '../../core/settings';
import { emit } from '../../core/bus';
import { setState } from '../../core/state';
import { registered } from '../../core/registry';
import '../cards';
import { S } from './model';
import './index';

const tick = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms));
let push: (ev: BotsEvent) => void = () => undefined;
const sent: Array<[string, string]> = [], asked: string[] = [];
let pageAbove: (() => void) | null = null;
function provider(read: Record<string, ThreadMessage[] | 'fail'>): { release: (id: string) => void } {
  const base = boardFirstRunBots(true)(createMockProvider({ simulate: false })) as DataProvider;
  const subs = new Set<(ev: BotsEvent) => void>(), waits = new Map<string, () => void>();
  push = (ev) => { for (const f of subs) f(ev); };
  const latest = (id: string): Promise<void> => new Promise<void>((done) => { asked.push(id); waits.set(id, () => {
    const got = read[id];
    if (got === 'fail') push({ type: 'message', botId: id, message: { kind: 'note', id: 'n1', who: 'app', t: '', text: 'Your earlier conversation with ' + id + ' could not be read.' }, streaming: false });
    else if (got) push({ type: 'thread', botId: id, messages: got });
    done();
  }); });
  setProvider({ ...base, bots: { ...base.bots, subscribe: (f: (ev: BotsEvent) => void) => { subs.add(f); const off = base.bots.subscribe(f); return () => { subs.delete(f); off(); }; },
    send: (id: string, text: string) => { sent.push([id, text]); }, sessions: { open: () => Promise.resolve(), fresh: () => undefined, current: () => null, latest, older: () => { if (!pageAbove) return Promise.resolve(false); pageAbove(); pageAbove = null; return Promise.resolve(true); } } } } as DataProvider);
  return { release: (id) => { waits.get(id)?.(); } };
}
function mount(): void {
  S.bots = []; S.rows.clear(); S.groupRows.clear(); S.view = 'bot'; S.sel = null; S.groupSel = null; S.groups = []; S.groupThreads = {}; S.sheetOpen = false; S.sheetFor = null; S.threads = {};
  document.body.replaceChildren();
  const list = document.createElement('div'), root = document.createElement('div'), shell = document.createElement('aside');
  shell.id = 'hx-right-shell';
  document.body.append(list, root, shell);
  registered('bots-list')?.mount(list); registered('bots')?.mount(root);
  setState({ tab: 'bots' });
}
const log = (): string => document.querySelector('.bt-log')?.textContent ?? '';
const text = (id: string, who: string, t: string): ThreadMessage => ({ kind: 'text', id, who, t: '10:00', text: t });

beforeEach(() => {
  localStorage.clear(); sent.length = 0; asked.length = 0; pageAbove = null;
  Element.prototype.scrollIntoView = (): void => undefined; Element.prototype.scrollTo = (): void => undefined;
  (Element.prototype as unknown as { animate: () => unknown }).animate = (): unknown => ({ finished: Promise.resolve(), cancel: () => undefined });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('ResizeObserver', class { observe(): void { } unobserve(): void { } disconnect(): void { } });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('scene: a bot’s chat opened after a relaunch', { timeout: 20000 }, () => {
  it('while its conversation is read the chat says so, never "Ask kai anything."; then the conversation stands, the composer there', async () => {
    const p = provider({ kai: [text('h1', 'you', 'a question for kai'), text('h2', 'kai', 'An answer from kai.')] });
    mount(); emit('hx:bot-select', { id: 'kai', from: 'test' }); await tick();
    expect(log()).toContain('Reading your conversation');
    expect(log()).not.toContain('Ask kai anything.');
    p.release('kai'); await tick();
    expect(log()).toContain('a question for kai'); expect(log()).toContain('An answer from kai.');
    expect(log()).not.toContain('Reading your conversation');
    expect(document.querySelector('.bt-composer-zone [data-kit~="Composer"]')).toBeTruthy();
  });
  it('a bot with nothing to read back has its empty chat once the read is done', async () => {
    const p = provider({});
    mount(); emit('hx:bot-select', { id: 'kai', from: 'test' }); await tick();
    p.release('kai'); await tick();
    expect(log()).toContain('Ask kai anything.'); expect(log()).not.toContain('Reading your conversation');
  });
  it('is read once a run, however often the chat is opened', async () => {
    const p = provider({ kai: [text('h1', 'you', 'a question')] });
    mount(); emit('hx:bot-select', { id: 'kai', from: 'test' }); await tick(); p.release('kai'); await tick();
    emit('hx:bot-select', { id: 'nina', from: 'test' }); await tick(); emit('hx:bot-select', { id: 'kai', from: 'test' }); await tick();
    expect(asked.filter((id) => id === 'kai')).toEqual(['kai']);
  });
  it('a page read back above keeps the place the person was reading', async () => {
    provider({ kai: [text('h1', 'you', 'a question')] });
    mount(); emit('hx:bot-select', { id: 'kai', from: 'test' }); await tick();
    const sc = document.querySelector<HTMLElement>('.bt-scroll') as HTMLElement;
    let high = 1000, top = 40;
    Object.defineProperty(sc, 'scrollHeight', { configurable: true, get: () => high });
    Object.defineProperty(sc, 'clientHeight', { configurable: true, get: () => 500 });
    Object.defineProperty(sc, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => { top = v; } });
    pageAbove = () => { high = 1700; };
    sc.dispatchEvent(new Event('scroll')); await tick(80);
    expect(top).toBe(740);
  });
  it('a message the bot did not get to answer has its line under it, and Ask again sends it again', async () => {
    const p = provider({ kai: [text('h1', 'you', 'cut off'), { kind: 'note', id: 'hn1', who: 'app', t: '', text: 'kai did not get to answer this.', again: 'cut off' }] });
    mount(); emit('hx:bot-select', { id: 'kai', from: 'test' }); await tick();
    p.release('kai'); await tick();
    expect(log().indexOf('cut off')).toBeLessThan(log().indexOf('kai did not get to answer this.'));
    document.querySelector<HTMLButtonElement>('[data-again] [data-line]')?.click();
    expect(sent).toEqual([['kai', 'cut off']]);
  });
  it('a conversation that cannot be read is said in one sentence, and the composer still works', async () => {
    const p = provider({ kai: 'fail' });
    mount(); emit('hx:bot-select', { id: 'kai', from: 'test' }); await tick();
    p.release('kai'); await tick();
    expect(log()).toContain('Your earlier conversation with kai could not be read.');
    expect(log()).not.toContain('Reading your conversation');
    expect(document.querySelector('.bt-composer-zone')?.hasAttribute('hidden')).toBe(false);
  });
  it('the boopis bot’s chat: the first run’s exchanges first, then the conversation read back after them', async () => {
    writeJSON(KEYS.onboarding, { version: 4, sessions: 'done', bots: 'done', met: true, said: [{ step: 'greet', you: '', lines: ['Hi again. Same eyes, now with a body.'], ask: 'Build your team now?', seen: 0 }] });
    const p = provider({ boopis: [text('h1', 'you', 'first question for boopis'), text('h2', 'boopis', 'First answer from boopis.')] });
    mount(); emit('hx:bot-select', { id: 'boopis', from: 'test' }); await tick();
    p.release('boopis'); await tick(80);
    const all = log();
    expect(all).toContain('Hi again. Same eyes, now with a body.');
    expect(all.indexOf('Hi again. Same eyes, now with a body.')).toBeLessThan(all.indexOf('first question for boopis'));
    expect(all.indexOf('first question for boopis')).toBeLessThan(all.indexOf('First answer from boopis.'));
  });
});
