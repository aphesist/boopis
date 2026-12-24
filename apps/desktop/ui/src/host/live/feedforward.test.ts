import { beforeEach, describe, expect, it } from 'vitest';
import { createMockProvider } from '../../data/mock-provider';
import { GatewayClient } from '../gateway';
import { createLiveProvider } from '../live-provider';
import type { LiveProvider } from '../live-provider';
import { FakeHost } from '../testing';
import { enableDrafts, liveFeedforward, readResultFrom } from './feedforward';
import type { LaterFeature } from '../../data/types';

const SESSION = 'local-feedforward';
const META = { governed: false, smart: false, model: '', assume: [] };
let host: FakeHost;
let provider: LiveProvider;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function gateway(f: Record<string, unknown>): void {
  const id = f['id'];
  if (f['method'] === 'session.list') host.result(id, { sessions: [{ id: SESSION, title: '', preview: 'a thing', started_at: 0 }] });
  else if (f['method'] === 'session.resume') host.result(id, { session_id: SESSION, message_count: 0, messages: [], info: { model: 'fake-a' } });
  else if (f['method'] === 'prompt.submit') host.result(id, { status: 'streaming', admission_id: 'a1' });
  else host.error(id, -32601, 'unexpected ' + String(f['method']));
}
beforeEach(async () => {
  host = new FakeHost();
  host.autoReply = gateway;
  const client = new GatewayClient(host);
  await client.connect();
  provider = createLiveProvider({ defaultFolder: '/work/proj', client, now: () => new Date(2026, 11, 15), mock: createMockProvider({ simulate: false }) });
  await provider.ready;
});

describe('feedforward: the draft is read by the plugin, and its readings are armed before the message goes', () => {
  const FF = { draftId: 'd1', readings: [{ id: 'r1', text: 'ship it', kind: 'ambiguous', reading: 'When done', value: 'pr', label: 'open a pull request', source: 'user' as const }], assumptions: [{ id: 'a1', text: 'the helpers in billing/' }] };
  const order = (): string[] => host.sent.map((s) => String(s.frame['method'])).filter((m) => /feedforward|prompt\.submit/.test(m));

  it('commits the readings to the session, then submits the same text', async () => {
    host.autoReply = (f) => { if (f['method'] === 'plugin.boopis.feedforward.commit') host.result(f['id'], { armed: true }); else gateway(f); };
    provider.sessions.conversation(SESSION);
    await tick();
    provider.sessions.send(SESSION, 'refactor billing and ship it', { ...META, feedforward: FF });
    await tick(); await tick();
    expect(order()).toEqual(['plugin.boopis.feedforward.commit', 'prompt.submit']);
    expect(host.last('plugin.boopis.feedforward.commit')?.['params']).toEqual({
      session_id: SESSION, draft_id: 'd1', text: 'refactor billing and ship it',
      readings: [{ id: 'r1', text: 'ship it', kind: 'ambiguous', reading: 'When done', value: 'pr', label: 'open a pull request', source: 'user' }],
      assumptions: [{ id: 'a1', text: 'the helpers in billing/' }]
    });
    expect((host.last('prompt.submit')?.['params'] as { text: string }).text).toBe('refactor billing and ship it');
  });

  it('sends the message without its readings when the commit is refused', async () => {
    provider.sessions.conversation(SESSION);
    await tick();
    provider.sessions.send(SESSION, 'refactor billing and ship it', { ...META, feedforward: FF });
    await tick(); await tick();
    expect(order()).toEqual(['plugin.boopis.feedforward.commit', 'prompt.submit']);
  });

  it('commits nothing when nothing travels', async () => {
    provider.sessions.conversation(SESSION);
    await tick();
    provider.sessions.send(SESSION, 'hello there friend', META);
    await tick(); await tick();
    expect(order()).toEqual(['prompt.submit']);
  });

  it('reads a draft with the plugin, with the engine\'s session id, and never from the mock\'s catalogue', async () => {
    host.autoReply = (f) => {
      if (f['method'] !== 'plugin.boopis.feedforward.read') { gateway(f); return; }
      host.result(f['id'], { rev: 2, stale: false, marks: [{ id: 'm1', at: 9, text: 'billing', kind: 'scope', reading: 'Read as', question: 'Which billing?', options: [{ value: 'src/billing', label: 'src/billing', desc: 'The folder' }], guess: 'src/billing', confidence: 0.6, free: true }], assumptions: [], level: { value: 1, why: 'one module' }, route: 'p/m', cached: false });
    };
    provider.sessions.conversation(SESSION);
    await tick();
    const res = await provider.feedforward.read({ sessionId: SESSION, draftId: 'd2', rev: 2, draft: 'refactor billing now', cursor: 20, prior: [], answering: { provider: 'p', model: 'm' }, governed: true });
    expect(host.last('plugin.boopis.feedforward.read')?.['params']).toEqual({ session_id: SESSION, draft_id: 'd2', rev: 2, draft: 'refactor billing now', cursor: 20, prior: [], context: { answering: { provider: 'p', model: 'm' }, governed: true } });
    expect(res.marks.map((m) => [m.at, m.text, m.free, m.guess])).toEqual([[9, 'billing', true, 'src/billing']]);
    expect(res.level).toEqual({ value: 1, why: 'one module' });
  });

  it('a read the plugin refuses is no marks, quietly', async () => {
    const res = await provider.feedforward.read({ sessionId: null, draftId: 'd3', rev: 1, draft: 'refactor billing now', cursor: 0, prior: [], answering: { provider: 'p', model: 'm' }, governed: false });
    expect(res).toMatchObject({ marks: [], assumptions: [], skipped: 'failed' });
    expect(host.last('plugin.boopis.feedforward.read')?.['params']).not.toHaveProperty('session_id');
  });
});

describe('the plugin\'s answer, as the composer reads it', () => {
  it('keeps what is well formed and leaves the rest out', () => {
    const r = readResultFrom({ rev: 3, stale: false, marks: [{ id: 'm', at: 2, text: 'it', kind: 'scope', options: [{ value: 'a' }, { label: 'no value' }], guess: 'a', free: false }, { id: 'bad', text: 'no at' }], assumptions: [{ id: 'x', text: 'y' }, { text: 'no id' }], level: { value: 2, why: 'big' } }, 3);
    expect(r.marks).toEqual([{ id: 'm', at: 2, text: 'it', kind: 'scope', reading: 'Read as', question: '', options: [{ value: 'a', label: 'a', desc: '' }], guess: 'a', free: false }]);
    expect(r.assumptions).toEqual([{ id: 'x', text: 'y' }]);
    expect(r.level).toEqual({ value: 2, why: 'big' });
  });
  it('a malformed answer is no marks', () => {
    expect(readResultFrom('nope', 4)).toEqual({ rev: 4, stale: false, marks: [], assumptions: [], level: null, skipped: 'failed' });
    expect(readResultFrom({ rev: 4, stale: true, marks: [], assumptions: [], level: null }, 4).stale).toBe(true);
  });
});

describe('drafts: granted by the plugin the app talks to', () => {
  it('only when describe lists the reader; a describe that fails or does not answer grants nothing', async () => {
    const later = new Set<LaterFeature>();
    const calls: string[] = [];
    expect(await enableDrafts((m) => { calls.push(m); return Promise.resolve({ capabilities: ['rules-v1', 'feedforward', 'feedforward.read'] }); }, later)).toBe(true);
    expect(calls).toEqual(['describe']);
    expect(later.has('drafts')).toBe(true);
    const none = new Set<LaterFeature>();
    expect(await enableDrafts(() => Promise.resolve({ capabilities: ['rules-v1'] }), none)).toBe(false);
    expect(await enableDrafts(() => Promise.reject(new Error('no plugin')), none)).toBe(false);
    expect(await enableDrafts(() => new Promise(() => undefined), none, 10)).toBe(false);
    expect(none.size).toBe(0);
  });
});

describe('the reader of a draft', () => {
  it('is told which models there are before it reads, and again only when they changed', async () => {
    const asked: string[] = [], models = [{ provider: 'anthropic', model: 'claude-opus-5-5' }];
    const src = liveFeedforward((m: string) => { asked.push(m.replace(/^plugin\.boopis\./, '')); return Promise.resolve({ rev: 1, marks: [], assumptions: [] }); }, () => 'gw', () => models);
    const read = (): Promise<unknown> => src.read({ draftId: 'd', rev: 1, draft: 'ship it', cursor: 0, prior: [], sessionId: 's', answering: null, governed: false } as never);
    await read(); await read();
    expect(asked[0]).toBe('dispatch.roster');
    expect(asked.filter((m) => m === 'dispatch.roster')).toHaveLength(1);
    models.push({ provider: 'openai-codex', model: 'gpt-6-luna' });
    await read();
    expect(asked.filter((m) => m === 'dispatch.roster')).toHaveLength(2);
  });
});
