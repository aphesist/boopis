/* What Try it asks the reader right after the model step (feedforward section 13): no session exists yet, so the model that would
   answer is the engine's own, and the plugin is told the models before the first read (try-reader.ts, host/live/feedforward.ts). */
import { beforeEach, describe, expect, it } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { GatewayClient } from '../../host/gateway';
import { createLiveProvider } from '../../host/live-provider';
import type { LiveProvider } from '../../host/live-provider';
import { FakeHost } from '../../host/testing';
import { firstReader } from './try-reader';
import { TRY_DRAFT } from './try-it';

const SUB = 'claude-subscription-directsdk-experimental';
let host: FakeHost, provider: LiveProvider, options: unknown;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const methods = (): string[] => host.sent.map((s) => String(s.frame['method'])).filter((m) => /roster|feedforward/.test(m));

beforeEach(async () => {
  host = new FakeHost();
  host.autoReply = (f) => {
    const id = f['id'], m = f['method'];
    if (m === 'session.list') host.result(id, { sessions: [] });
    else if (m === 'model.options') host.result(id, options);
    else if (m === 'plugin.boopis.describe') host.result(id, { capabilities: ['feedforward', 'feedforward.read'] });
    else if (m === 'plugin.boopis.dispatch.roster') host.result(id, { aliases: [] });
    else if (m === 'plugin.boopis.feedforward.read') host.result(id, { rev: 1, stale: false, marks: [], assumptions: [], level: null, route: null, cached: false, skipped: 'no_reader' });
    else host.error(id, -32601, 'unexpected ' + String(m));
  };
});
async function boot(): Promise<void> {
  const client = new GatewayClient(host);
  await client.connect();
  provider = createLiveProvider({ defaultFolder: '/work/proj', client, now: () => new Date(2026, 11, 15), mock: createMockProvider({ simulate: false }) });
  setProvider(provider);
  await provider.ready;
}

describe('the app’s first view', () => {
  it('does not wait for the models, which are asked for once every other first read is answered', async () => {
    const answer = host.autoReply!, held: Record<string, unknown>[] = [];
    host.autoReply = (f) => { if (f['method'] === 'model.options') held.push(f); else answer(f); };
    options = { provider: SUB, model: 'sonnet', providers: [{ slug: SUB, name: 'Claude subscription', authenticated: true, models: ['sonnet'] }] };
    await boot();
    await tick();
    const asked = host.sent.map((s) => String(s.frame['method']));
    expect(held.length).toBeGreaterThan(0);
    for (const m of ['session.list', 'profiles.list', 'plugin.boopis.describe']) expect(asked.indexOf(m), m).toBeLessThan(asked.indexOf('model.options'));
    expect(provider.details.governance.get().model, 'unknown until it is read').toBe('');
    let known = false; void provider.info.known?.then(() => { known = true; });
    await tick(); expect(known).toBe(false);
    host.autoReply = answer; for (const f of held) answer(f);
    await provider.info.known;
    expect(provider.details.governance.get().model).toBe(SUB + '/sonnet');
  });
});

describe('Try it right after the model step, before any session', () => {
  it('with only the Claude subscription signed in, the draft goes to it: the models first, then the read', async () => {
    options = { provider: SUB, model: 'sonnet', providers: [{ slug: SUB, name: 'Claude subscription', authenticated: true, models: ['haiku', 'sonnet', 'opus'] }, { slug: 'anthropic', authenticated: false, models: ['claude-haiku-5-5'] }] };
    await boot();
    const r = await firstReader(provider);
    expect(r?.model).toBe(true);
    expect(r?.answering, 'the page asks the reader with the model that answers, before the writing').toEqual({ provider: SUB, model: 'sonnet' });
    await r?.read({ sessionId: null, draftId: 'd1', rev: 1, draft: TRY_DRAFT, cursor: 0, prior: [], answering: { provider: SUB, model: 'sonnet' }, governed: false });
    await r?.read({ sessionId: null, draftId: 'd1', rev: 2, draft: TRY_DRAFT + ' ', cursor: 0, prior: [], answering: { provider: SUB, model: 'sonnet' }, governed: false });
    await tick();
    expect(methods()).toEqual(['plugin.boopis.dispatch.roster', 'plugin.boopis.feedforward.read', 'plugin.boopis.feedforward.read']);   /* told once, while the models stay the same */
    expect((host.last('plugin.boopis.dispatch.roster')?.['params'] as { models: unknown[] }).models).toEqual([{ provider: SUB, model: 'haiku' }, { provider: SUB, model: 'sonnet' }, { provider: SUB, model: 'opus' }]);
    expect(provider.details.governance.get().model).toBe(SUB + '/sonnet');
  });

  it('with no model signed in, no model answers: the recording stands in, and nothing is read', async () => {
    options = { providers: [{ slug: 'anthropic', authenticated: false, models: ['claude-haiku-5-5'] }] };
    await boot();
    const r = await firstReader(provider);
    expect(r?.model).toBe(false);
    expect(methods()).toEqual([]);
  });
});
