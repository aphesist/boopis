import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BotsEvent } from '../../data';
import type { ApprovalMessage } from '../../data/types';
import { engineDetails } from '../errors';
import type { GatewayClient } from '../gateway';
import { createBotChat } from './bot-chat';
import type { BotChat, ChatDeps } from './bot-chat';

type Call = { method: string; params: Record<string, unknown> };
const RULE = 'kai asks: Run a command · git push\ngit push origin main\nRule: “Pushes to a shared branch”\n(plugin approval rule)';
const ASKED = '<terminal> (plugin approval rule)';
const settle = async (): Promise<void> => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

let calls: Call[], events: BotsEvent[], chat: BotChat;
function open(keepDraft?: ChatDeps['keepDraft'], stored?: string): void {
  calls = []; events = [];
  const link = { requestRaw: (method: string, params: Record<string, unknown>) => { calls.push({ method, params }); return Promise.resolve(method === 'session.create' ? { session_id: 'gw', stored_session_id: stored } : {}); } } as unknown as GatewayClient;
  chat = createBotChat({ link: () => Promise.resolve(link), emit: (e) => { events.push(e); }, now: () => new Date(0), live: () => undefined, changed: () => undefined, ...(keepDraft ? { keepDraft } : {}) });
}
const ev = (type: string, payload: Record<string, unknown> = {}): void => { chat.onEvent('kai', { type, session_id: 'gw', payload }); };
const cards = (): ApprovalMessage[] => chat.thread('kai').filter((m): m is ApprovalMessage => m.kind === 'approval');
const answers = (): unknown[][] => calls.filter((c) => c.method === 'approval.respond').map((c) => [c.params['prompt_id'], c.params['choice']]);
const engineAsks = (id: string, over: Record<string, unknown> = {}): void => { ev('approval.request', { prompt_id: id, execution_generation: 7, command: 'git push origin main', description: 'Command flagged as dangerous', ...over }); };

beforeEach(async () => { open(); chat.send('kai', 'go', 'bots'); await settle(); ev('message.start'); });
afterEach(() => { vi.useRealTimers(); });

describe('one yes for one call: the answer on a rule\'s card also answers the engine\'s own card', () => {
  const allow = async (): Promise<void> => {
    ev('approval.request', { prompt_id: 'r1', execution_generation: 7, command: ASKED, description: RULE });
    chat.decide('kai', 'ap-r1', 'approved');
    await settle();
  };
  it('for that very command, in that run, soon after', async () => {
    await allow();
    engineAsks('e1');
    await settle();
    expect(answers()).toEqual([['r1', 'once'], ['e1', 'once']]);
  });
  it('never for another command', async () => {
    await allow();
    engineAsks('e1', { command: 'git push --force origin main' });
    await settle();
    expect(answers()).toEqual([['r1', 'once']]);
    expect(cards().filter((c) => !c.resolved)).toHaveLength(1);
  });
  it('never in a later run', async () => {
    await allow();
    engineAsks('e1', { execution_generation: 8 });
    await settle();
    expect(answers()).toEqual([['r1', 'once']]);
  });
  it('never long after', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await allow();
    vi.setSystemTime(Date.now() + 60 * 60_000);
    engineAsks('e1');
    await settle();
    expect(answers()).toEqual([['r1', 'once']]);
  });
  it('never for a second rule\'s card: a rule always asks', async () => {
    await allow();
    ev('approval.request', { prompt_id: 'r2', execution_generation: 7, command: ASKED, description: RULE });
    await settle();
    expect(answers()).toEqual([['r1', 'once']]);
    expect(cards().filter((c) => !c.resolved)).toHaveLength(1);
  });
  it('and a no answers nothing else', async () => {
    ev('approval.request', { prompt_id: 'r1', execution_generation: 7, command: ASKED, description: RULE });
    chat.decide('kai', 'ap-r1', 'denied');
    await settle();
    engineAsks('e1');
    await settle();
    expect(answers()).toEqual([['r1', 'deny']]);
  });
});

describe('a card that is not a question for the person', () => {
  it('a call the plugin holds while the person has the bot\'s screen draws none', () => {
    ev('approval.request', { prompt_id: 'h1', execution_generation: 7, command: 'ls', description: 'kai is paused: a person is in control of its screen. This step waits and goes ahead when they hand control back. Do not try another tool and do not end the task; wait.' });
    expect(cards()).toEqual([]);
    engineAsks('e1');
    expect(cards()).toHaveLength(1);
  });
});

describe('"Always allow"', () => {
  const always = async (kept: string | null): Promise<ApprovalMessage | undefined> => {
    open(() => Promise.resolve(kept));
    chat.send('kai', 'go', 'bots'); await settle(); ev('message.start');
    engineAsks('e1');
    chat.decide('kai', 'ap-e1', 'always');
    await settle();
    return cards()[0];
  };
  it('the receipt says an exception was drafted only once the host kept one', async () => {
    expect(await always('x1')).toMatchObject({ resolved: 'approved', drafted: true });
    const none = await always(null);
    expect(none?.resolved).toBe('approved');
    expect(none?.drafted).toBeUndefined();
  });
});

describe('a reply that failed', () => {
  const RAW = 'Unknown provider "x". Check "model" for available providers.';
  const texts = (): string[] => chat.thread('kai').flatMap((m) => (m.kind === 'text' && m.who === 'kai' ? [m.text] : []));
  it('that is only the engine\'s error text is not the bot\'s reply; Diagnostics has the words', () => {
    ev('message.delta', { text: RAW });
    ev('message.complete', { text: RAW, status: 'error', error: RAW });
    expect(texts()).toEqual([]);
    expect(chat.thread('kai').at(-1)?.kind).toBe('note');
    expect(JSON.stringify(chat.thread('kai'))).not.toContain('Unknown provider');
    expect(engineDetails().some((d) => d.detail === RAW)).toBe(true);
  });
  it('keeps what the bot had said before it failed', () => {
    ev('message.delta', { text: 'I looked at the build.' });
    ev('message.complete', { text: 'I looked at the build.', status: 'error', error: RAW });
    expect(texts()).toEqual(['I looked at the build.']);
    expect(chat.thread('kai').at(-1)?.kind).toBe('note');
  });
});

describe('a bot that is replying', () => {
  it('is not started over: its reply would land in the wrong thread', () => {
    const before = chat.thread('kai').length;
    chat.fresh('kai');
    expect(chat.thread('kai')).toHaveLength(before);
    ev('message.complete', { text: 'done' });
    chat.fresh('kai');
    expect(chat.thread('kai')).toEqual([]);
    expect(chat.current('kai')).toBeNull();
  });
  it('is stopped by the run it is in: the engine stops nothing for a run it cannot tell', async () => {
    chat.onEvent('kai', { type: 'message.delta', session_id: 'gw', payload: { text: 'a' }, execution_generation: 7 });
    chat.stop('kai');
    await settle();
    expect(calls.find((c) => c.method === 'session.interrupt')?.params).toEqual({ session_id: 'gw', execution_generation: 7 });
  });
  it('is not taken over by the same conversation opened elsewhere: its reply is still coming here', async () => {
    open(undefined, 'st');
    chat.send('kai', 'go', 'bots'); await settle(); ev('message.start');
    const said = (): boolean => chat.onEvent('kai', { type: 'connection.said', session_id: 'other', payload: { stored_session_id: 'st', text: 'from the command line' } });
    expect(said()).toBe(false);
    ev('message.complete', { text: 'done' });
    expect(said()).toBe(true);
    expect(chat.thread('kai').at(-1)).toMatchObject({ who: 'you', text: 'from the command line' });
  });
});

describe('the order and the end of what is shown', () => {
  const shape = (): string[] => chat.thread('kai').filter((m) => m.kind !== 'text' || m.who === 'kai').map((m) => (m.kind === 'text' ? m.text : m.kind));
  it('a card stands after what the bot said before it asked, and what it says next comes after the card', () => {
    ev('message.delta', { text: 'Ready to push.' });
    engineAsks('e1');
    ev('message.delta', { text: 'Pushed.' });
    expect(shape()).toEqual(['Ready to push.', 'approval', 'Pushed.']);
  });
  it('a call the engine never closed ends with the turn: nothing runs for ever', () => {
    ev('tool.start', { name: 'terminal', tool_id: 't1' });
    const call = (): unknown => chat.thread('kai').find((m) => m.kind === 'tool');
    expect(call()).toMatchObject({ state: 'running' });
    ev('message.complete', { text: 'done' });
    expect(call()).toMatchObject({ state: 'done' });
  });
});
