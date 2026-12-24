import { describe, expect, it } from 'vitest';
import type { GatewayClient } from '../gateway';
import { GatewayError } from '../gateway';
import { createDetails } from './details';

type Answer = Record<string, unknown> | Error;
const tier = (id: string): object => ({ name: id, model: { provider: 'anthropic', id } });
const BASE: Record<string, Answer> = {
  'model.options': { model: 'haiku', provider: 'anthropic', providers: [{ slug: 'anthropic', name: 'Anthropic', models: ['haiku', 'sonnet', 'opus'], authenticated: true }] },
  'session.info': { model: 'haiku', provider: 'anthropic', cwd: '/w' },
  'session.mutate': { status: 'applied', revision: 1, execution_generation: 0 },
  'plugin.boopis.describe': { session: { session_id: 'g1', mode: 'ungoverned', locked: false, cwd: '/w' }, config: { mode: 'ungoverned' } },
  'plugin.boopis.cascade.state': { ladder: ['haiku', 'sonnet', 'opus'].map(tier), status: 'idle' },
  'plugin.boopis.ledger.tail': { events: [] }
};
const governed = { session: { session_id: 'g1', mode: 'governed', locked: true, cwd: '/w' }, config: { mode: 'governed' } };

function make(over: Record<string, Answer> = {}, more: object = {}) {
  const calls: { method: string; params: Record<string, unknown> }[] = [], changed: unknown[] = [];
  const requestRaw = (method: string, params: Record<string, unknown>): Promise<unknown> => {
    calls.push({ method, params });
    const a = over[method] ?? BASE[method] ?? {};
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  };
  const d = createDetails({ client: { requestRaw, request: requestRaw } as unknown as GatewayClient, gwId: (id: string) => (id === 's1' ? 'g1' : null), now: () => 0, onModelChanged: (_id: string, x: unknown) => { changed.push(x); }, ...more });
  const read = (from: number): string[] => calls.slice(from).filter((c) => c.params['session_id'] === 'g1').map((c) => c.method);
  return { d, calls, changed, read };
}
async function opened(over: Record<string, Answer> = {}, more: object = {}) {
  const s = make(over, more);
  await s.d.start(); await s.d.readModels();
  s.d.source.follow('s1');
  await s.d.settled();
  return s;
}

describe('a message is answered by the model that was chosen, or it does not go', () => {
  it('a governed ladder that could not start on the chosen tier stops the message', async () => {
    const { d, calls } = await opened({ 'plugin.boopis.describe': governed, 'plugin.boopis.cascade.start_tier': new Error('the ladder is busy') });
    expect(d.source.setGovernance({ model: 'anthropic/opus' })).toBeNull();
    await expect(d.prepareSend('s1', 'hello')).rejects.toThrow('the ladder is busy');
    await expect(d.prepareSend('s1', 'hello'), 'nor the next one, as if it had started').rejects.toThrow('the ladder is busy');
    expect(calls.filter((c) => c.method === 'plugin.boopis.cascade.start_tier')).toHaveLength(2);
  });
  it('Smart\'s own pick is no change the person made, so none is reported', async () => {
    const { d, calls, changed } = await opened();
    d.source.setGovernance({ smart: true });
    await d.prepareSend('s1', 'design the sync layer');
    expect(calls.some((c) => c.method === 'session.mutate')).toBe(true);
    expect(changed).toEqual([]);
    d.source.setGovernance({ model: 'anthropic/sonnet' });
    await d.prepareSend('s1', 'hello');
    expect(changed).toHaveLength(1);
  });
});

describe('what is known before any session', () => {
  it('is who would answer: the ladder the host saved is there to choose from', async () => {
    const { d } = make({}, { hostLadder: () => Promise.resolve([{ name: 'opus', provider: 'anthropic', id: 'opus' }]) });
    await d.start();
    expect(d.source.choices.get().map((c) => c.model)).toEqual(['opus']);
  });
  it('and whether that would be governed', async () => {
    const { d } = make({ 'plugin.boopis.describe': { config: { mode: 'governed' } } });
    await d.start();
    expect(d.source.governance.get().governed).toBe(true);
  });
});

describe('Stop on the run', () => {
  it('names the run it stops, or the engine stops nothing', async () => {
    const { d, calls } = await opened({}, { generation: () => 7 });
    d.onEvent('s1', { type: 'message.start', payload: {} });
    d.run.stop();
    expect(calls.find((c) => c.method === 'session.interrupt')?.params).toEqual({ session_id: 'g1', execution_generation: 7 });
    d.onEvent('s1', { type: 'message.complete', payload: { outcome: 'completed' } });
    await d.settled();
  });
});

describe('what may have been missed is read again', () => {
  const OF_A_SESSION = ['session.info', 'plugin.boopis.describe', 'plugin.boopis.checkpoint.diff', 'plugin.boopis.ledger.stats'];
  it('after the link was lost and is back', async () => {
    const { d, calls, read } = await opened(), from = calls.length;
    d.onLinkReady();
    await d.settled();
    expect(read(from)).toEqual(expect.arrayContaining(OF_A_SESSION));
  });
  it('after events were lost, and what was built from them is dropped', async () => {
    const { d, calls, read } = await opened();
    d.onEvent('s1', { type: 'todo.updated', payload: { revision: 9, todos: [{ id: '1', content: 'old', status: 'pending' }] } });
    expect(d.source.todos.get()).toHaveLength(1);
    const from = calls.length;
    d.onReplayGap('s1');
    await d.settled();
    expect(read(from)).toEqual(expect.arrayContaining(OF_A_SESSION));
    expect(d.source.todos.get()).toEqual([]);
  });
});

describe('a panel says what it does not know', () => {
  it('no plugin, and changes that could not be read, each have a note; a session read whole has neither', async () => {
    const whole = await opened({ 'plugin.boopis.checkpoint.diff': { files: [] } });
    expect(whole.d.source.notes.get().changes).toBeUndefined();
    const unread = await opened({ 'plugin.boopis.checkpoint.diff': new Error('busy') });
    expect(unread.d.source.notes.get().changes).toBeTruthy();
    const none = await opened({ 'plugin.boopis.describe': new GatewayError(-32601, 'unknown method', { reason: 'unknown_method' }) });
    expect(none.d.source.notes.get().governance).toBeTruthy();
    expect(none.d.source.notes.get().governance).not.toBe(whole.d.source.notes.get().governance);
  });
});
