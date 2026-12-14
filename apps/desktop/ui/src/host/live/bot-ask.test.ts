import { afterEach, describe, expect, it } from 'vitest';
import type { BotsEvent } from '../../data/provider';
import type { GatewayClient, GatewayEvent } from '../gateway';
import { createBotChat } from './bot-chat';
import { ASK_CHOICES, ANSWER_DONE, TOLD_TAKEN } from './bot-ask';
import { holds } from './holds';

/* the words the plugin teaches and the app answers with: plugins/boopis/control/guide.py, pinned by tests/test_control_guide.py */
describe('the words of an ask', () => {
  it('are the plugin\'s', () => {
    expect(ASK_CHOICES).toEqual(['Take over', 'Skip']);
    expect(ANSWER_DONE).toBe('The person is done with your computer and handed it back. Carry on.');
    expect(TOLD_TAKEN).toBe('The person is in control of your computer. Your next steps will wait until they hand it back.');
  });
});

function rig() {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const events: BotsEvent[] = [];
  const link = { requestRaw: (method: string, params: Record<string, unknown>) => { calls.push({ method, params }); return Promise.resolve(method === 'session.create' ? { session_id: 'gw1' } : {}); } } as unknown as GatewayClient;
  const chat = createBotChat({ link: () => Promise.resolve(link), emit: (e) => { events.push(e); }, now: () => new Date(2026, 11, 14, 10, 0), live: () => undefined, changed: () => undefined });
  const ev = (type: string, payload: Record<string, unknown>): GatewayEvent => ({ type, session_id: 'gw1', execution_generation: 2, payload } as unknown as GatewayEvent);
  const open = async (): Promise<void> => { chat.send('iris', 'hello', 'bots'); await new Promise((r) => { setTimeout(r, 0); }); };
  const asks = (): Array<Record<string, unknown>> => chat.thread('iris').filter((m) => m.kind === 'ask') as unknown as Array<Record<string, unknown>>;
  return { calls, events, chat, ev, open, asks };
}
const ask = { prompt_id: 'c1', execution_generation: 2, question: 'Sign in to the staging site', choices: ['Take over', 'Skip'], multi_select: false };
let off: Array<() => void> = [];
afterEach(() => { off.forEach((f) => { f(); }); off = []; });

describe('a bot asking for its screen', () => {
  it('draws a clarify with the fixed pair as the ask card, and leaves any other clarify alone', async () => {
    const r = rig(); await r.open();
    r.chat.onEvent('iris', r.ev('clarify.request', { ...ask, prompt_id: 'c0', choices: ['Red', 'Blue'] }));
    r.chat.onEvent('iris', r.ev('clarify.request', { ...ask, prompt_id: 'c2', multi_select: true }));
    expect(r.asks()).toHaveLength(0);
    r.chat.onEvent('iris', r.ev('clarify.request', ask));
    r.chat.onEvent('iris', r.ev('clarify.request', ask));
    expect(r.asks()).toEqual([expect.objectContaining({ id: 'ask-c1', ask: 'Sign in to the staging site', state: 'needs', who: 'iris' })]);
  });
  it('answers "I\'m done" with the one fixed sentence and Skip with nothing, and folds the card', async () => {
    const r = rig(); await r.open();
    r.chat.onEvent('iris', r.ev('clarify.request', ask));
    r.chat.decide('iris', 'ask-c1', 'approved');
    await new Promise((x) => { setTimeout(x, 0); });
    expect(r.calls.at(-1)).toEqual({ method: 'clarify.respond', params: { session_id: 'gw1', execution_generation: 2, prompt_id: 'c1', answer: ANSWER_DONE } });
    expect(r.asks()[0]).toMatchObject({ state: 'done' });
    r.chat.onEvent('iris', r.ev('clarify.request', { ...ask, prompt_id: 'c3' }));
    r.chat.decide('iris', 'ask-c3', 'denied');
    await new Promise((x) => { setTimeout(x, 0); });
    expect(r.calls.at(-1)?.params).toMatchObject({ prompt_id: 'c3', answer: '' });
    expect(r.asks()[1]).toMatchObject({ state: 'skipped' });
  });
  it('ends by itself when the engine settles the question (it timed out) or the reply is over', async () => {
    const r = rig(); await r.open();
    r.chat.onEvent('iris', r.ev('clarify.request', ask));
    r.chat.onEvent('iris', r.ev('clarify.settled', { prompt_id: 'c1', execution_generation: 2 }));
    expect(r.asks()[0]).toMatchObject({ state: 'ended' });
    r.chat.onEvent('iris', r.ev('clarify.request', { ...ask, prompt_id: 'c4' }));
    r.chat.onEvent('iris', r.ev('message.complete', { text: 'ok', status: 'complete' }));
    expect(r.asks()[1]).toMatchObject({ state: 'ended' });
  });
  it('is answered done when the person hands the screen back, and the bot is told once when they take it', async () => {
    const r = rig(); await r.open();
    r.chat.onEvent('iris', r.ev('clarify.request', ask));
    holds.say('taken', 'iris');
    await new Promise((x) => { setTimeout(x, 0); });
    expect(r.calls.filter((c) => c.method === 'session.steer')).toEqual([{ method: 'session.steer', params: { session_id: 'gw1', execution_generation: 2, text: TOLD_TAKEN } }]);
    holds.say('done', 'iris');
    await new Promise((x) => { setTimeout(x, 0); });
    expect(r.calls.at(-1)).toMatchObject({ method: 'clarify.respond', params: { prompt_id: 'c1', answer: ANSWER_DONE } });
    expect(r.asks()[0]).toMatchObject({ state: 'done' });
    holds.say('done', 'iris');   /* nothing waits any more: the bot is told instead */
    await new Promise((x) => { setTimeout(x, 0); });
    expect(r.calls.filter((c) => c.method === 'clarify.respond')).toHaveLength(1);
    expect(r.calls.at(-1)).toEqual({ method: 'session.steer', params: { session_id: 'gw1', execution_generation: 2, text: ANSWER_DONE } });
  });
  it('answers every question of the bot that waits when the screen is handed back, and tells it when none does', async () => {
    const r = rig(); await r.open();
    r.chat.onEvent('iris', r.ev('clarify.request', ask));
    r.chat.onEvent('iris', r.ev('clarify.request', { ...ask, prompt_id: 'c5' }));
    holds.say('done', 'iris');
    await new Promise((x) => { setTimeout(x, 0); });
    expect(r.calls.filter((c) => c.method === 'clarify.respond').map((c) => c.params['prompt_id']).sort()).toEqual(['c1', 'c5']);
    expect(r.asks().map((a) => a['state'])).toEqual(['done', 'done']);
    const quiet = rig(); await quiet.open();
    quiet.chat.onEvent('iris', quiet.ev('clarify.request', ask));
    quiet.chat.onEvent('iris', quiet.ev('clarify.settled', { prompt_id: 'c1', execution_generation: 2 }));   /* it timed out while the person had the screen */
    holds.say('done', 'iris');
    await new Promise((x) => { setTimeout(x, 0); });
    expect(quiet.calls.filter((c) => c.method === 'clarify.respond')).toEqual([]);
    expect(quiet.calls.at(-1)).toMatchObject({ method: 'session.steer', params: { text: ANSWER_DONE } });
  });
});
