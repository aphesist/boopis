import { beforeEach, describe, expect, it } from 'vitest';
import { createMockProvider } from '../../data/mock-provider';
import type { CouncilChoice, ConversationEvent, ModelChoice, AgentTurn } from '../../data';
import { GatewayClient } from '../gateway';
import { createLiveProvider } from '../live-provider';
import type { LiveProvider } from '../live-provider';
import { FakeHost } from '../testing';
import { applyMoa, bestOf, firstWrite, choiceFromPreset, defaultChoice, defaultMembers, COUNCIL_OVERRIDE, presetWrites, slotOfLabel, startedCouncil, versionOf } from './council';

const C = 'claude-subscription-directsdk-experimental';
const ch = (provider: string, model: string, tier?: number): ModelChoice => ({ value: provider + '/' + model, provider, model, providerName: provider, ...(tier !== undefined ? { tier, tierName: model } : {}) });
const CHOICES = [ch(C, 'haiku', 0), ch(C, 'sonnet', 1), ch(C, 'opus', 2), ch(C, 'claude-fable-5-2[1m]'), ch('openai-codex', 'gpt-5.1-codex-mini'), ch('openai-codex', 'gpt-6-luna'), ch('gemini', 'gemini-3.8-flash'), ch('gemini', 'gemini-3.8-pro')];

describe('who sits on a council by default', () => {
  it('reads a version out of an id', () => { expect(versionOf('claude-opus-5-5[1m]')).toEqual([5, 5]); expect(versionOf('gpt-5.1-codex')).toEqual([5, 1]); expect(versionOf('opus')).toEqual([]); });
  it('takes the main model of a family, not its small one, and the newest', () => {
    expect(bestOf(['gpt-5.1-codex-mini', 'gpt-6-luna'])).toBe('gpt-6-luna');
    expect(bestOf(['gemini-3.8-flash', 'gemini-3.8-pro'])).toBe('gemini-3.8-pro');
    expect(bestOf(['gpt-5', 'gpt-5.5'])).toBe('gpt-5.5');
  });
  it('never picks a heavy model on its own, read from the frontier list\'s mark: Fable (usage credits on a Pro plan) and Grok 4.7 and later', () => {
    expect(bestOf(['claude-opus-5-5', 'claude-fable-5-2'])).toBe('claude-opus-5-5');
    expect(bestOf(['claude-fable-5-2[1m]', 'claude-opus-5-5[1m]'])).toBe('claude-opus-5-5[1m]');
    expect(bestOf(['fable', 'opus'], C), 'the alias is heavy under the subscription').toBe('opus');
    expect(bestOf(['grok-4.7', 'grok-4.6'], 'xai')).toBe('grok-4.6');
    expect(bestOf(['grok-4.8', 'grok-5'], 'xai'), 'later Groks are heavy too').toBeNull();
    expect(bestOf(['claude-fable-5-2']), 'not even when it is all there is: the user adds it themselves').toBeNull();
    expect(bestOf(['gpt-6.2-sol', 'gpt-6.2-astra']), 'the new frontier families are not heavy').not.toBeNull();
    expect(bestOf(['gemini-4-neon', 'gemini-4-hydrogen'])).not.toBeNull();
  });
  it('a heavy model on the ladder (the user\'s own specification) is not a default member either', () => {
    const withFable = [ch(C, 'opus', 0), ch(C, 'fable', 1), ch('xai', 'grok-4.7', 0), ch('xai', 'grok-4.6')];
    expect(defaultMembers(withFable)).toEqual([{ provider: C, model: 'opus' }, { provider: 'xai', model: 'grok-4.6' }]);
    expect(defaultMembers([ch('xai', 'grok-4.7')])).toEqual([]);
  });
  it('a model the user adds to a council stays allowed: the form\'s own choice is written as it is', () => {
    const choice: CouncilChoice = { members: [{ provider: C, model: 'fable' }, { provider: 'xai', model: 'grok-4.7' }], combiner: { provider: C, model: 'fable' } };
    expect(JSON.parse(presetWrites(choice, null)[0]?.[1] ?? '')).toEqual([{ provider: C, model: 'fable' }, { provider: 'xai', model: 'grok-4.7' }]);
    expect(defaultChoice([ch(C, 'opus', 0), ch(C, 'fable', 1)], C + '/fable').combiner).toEqual({ provider: C, model: 'fable' });
  });
  it('one member per provider: the highest tier of the ladder where there is one, else the best', () => {
    expect(defaultMembers(CHOICES)).toEqual([{ provider: C, model: 'opus' }, { provider: 'openai-codex', model: 'gpt-6-luna' }, { provider: 'gemini', model: 'gemini-3.8-pro' }]);
  });
  it('the session\'s model combines them', () => {
    expect(defaultChoice(CHOICES, C + '/sonnet').combiner).toEqual({ provider: C, model: 'sonnet' });
    expect(defaultChoice(CHOICES, '').combiner).toEqual({ provider: C, model: 'opus' });
  });
});

describe('the preset', () => {
  const choice: CouncilChoice = { members: [{ provider: 'a', model: 'x' }, { provider: 'b', model: 'y' }], combiner: { provider: 'a', model: 'x' } };
  it('writes every field into the council preset, as JSON the engine parses', () => {
    const w = presetWrites(choice, null);
    expect(w.map(([k]) => k)).toEqual(['moa.presets.boopis-council.reference_models', 'moa.presets.boopis-council.aggregator', 'moa.presets.boopis-council.fanout']);
    expect(JSON.parse(w[0]?.[1] ?? '')).toEqual([{ provider: 'a', model: 'x' }, { provider: 'b', model: 'y' }]);
    expect(JSON.parse(w[1]?.[1] ?? '')).toEqual({ provider: 'a', model: 'x' });
    expect(w[2]?.[1]).toBe('user_turn');
  });
  it('writes nothing when the saved preset already is this council', () => {
    const saved = { reference_models: [{ provider: 'a', model: 'x', enabled: true }, { provider: 'b', model: 'y', enabled: true }], aggregator: { provider: 'a', model: 'x' }, fanout: 'user_turn', enabled: true };
    expect(presetWrites(choice, saved)).toEqual([]);
    expect(choiceFromPreset(saved)).toEqual(choice);
  });
  it('writes only the combiner when only it changed, and turns a disabled preset on', () => {
    const saved = { enabled: false, reference_models: [{ provider: 'a', model: 'x' }, { provider: 'b', model: 'y' }], aggregator: { provider: 'b', model: 'y' }, fanout: 'user_turn' };
    expect(presetWrites(choice, saved).map(([k]) => k)).toEqual(['moa.presets.boopis-council.aggregator', 'moa.presets.boopis-council.enabled']);
  });
  it('a preset with fewer than two members is not a council to remember', () => { expect(choiceFromPreset({ reference_models: [{ provider: 'a', model: 'x' }], aggregator: { provider: 'a', model: 'x' } })).toBeNull(); });
  it('the first write is one map: what the engine shows today, plus ours, with the seeded preset untouched', () => {
    const [key, value] = firstWrite(choice, { default: { enabled: true } });
    expect(key).toBe('moa.presets');
    expect(Object.keys(JSON.parse(value) as object)).toEqual(['default', 'boopis-council']);
  });
  it('the one-turn switch names the preset on the virtual provider (prompt.submit\'s model_override)', () => { expect(COUNCIL_OVERRIDE).toEqual({ model: 'boopis-council', provider: 'moa' }); });
});

describe('the events of a council', () => {
  const choice: CouncilChoice = { members: [{ provider: 'p', model: 'm1' }, { provider: 'custom:q', model: 'm2' }], combiner: { provider: 'p', model: 'm1' } };
  it('reads a label back to the slot it names, colon in the provider and effort suffix included', () => {
    expect(slotOfLabel('custom:q:m2[reasoning=high]', choice.members)).toEqual({ provider: 'custom:q', model: 'm2' });
    expect(slotOfLabel('x:y:z')).toEqual({ provider: 'x', model: 'y:z' });
  });
  it('progress counts, references fill the cards, the phase moves to the combiner', () => {
    let t = startedCouncil(choice);
    t = applyMoa(t, { type: 'moa.progress', payload: { label: 'p:m1', refs_done: 1, refs_total: 2 } }) ?? t;
    expect(t.done).toBe(1); expect(t.members[0]?.state).toBe('answered');
    t = applyMoa(t, { type: 'moa.reference', payload: { label: 'p:m1', text: 'one', index: 1, count: 2 } }) ?? t;
    t = applyMoa(t, { type: 'moa.reference', payload: { label: 'custom:q:m2', text: '[failed: 429 rate limit]', index: 2, count: 2 } }) ?? t;
    expect(t.members.map((m) => [m.state, m.text])).toEqual([['answered', 'one'], ['failed', '']]);
    t = applyMoa(t, { type: 'moa.phase', payload: { phase: 'aggregator', refs_done: 2, refs_total: 2, aggregator: 'p:m1' } }) ?? t;
    expect(t.phase).toBe('combining'); expect(t.combiner).toEqual({ provider: 'p', model: 'm1' });
  });
  it('a council nobody armed (a slash command) builds its members from the events', () => {
    const t = applyMoa(null, { type: 'moa.reference', payload: { label: 'p:m1', text: 'hi', index: 1, count: 3 } });
    expect(t?.members.length).toBe(1); expect(t?.total).toBe(3);
  });
  it('an event that is not a council\'s changes nothing', () => { expect(applyMoa(null, { type: 'message.delta', payload: {} })).toBeNull(); });
});

const OPTIONS = { model: 'sonnet', provider: C, providers: [{ slug: C, name: 'Claude', models: ['sonnet', 'opus'], authenticated: true }, { slug: 'openai-codex', name: 'OpenAI', models: ['gpt-6-luna'], authenticated: true }] };
let host: FakeHost; let provider: LiveProvider; let calls: { method: string; params: Record<string, unknown> }[];
const SEED = { default: { reference_models: [{ provider: 'openai-codex', model: 'gpt-5.5' }], aggregator: { provider: 'openrouter', model: 'anthropic/claude-opus-4.8' }, enabled: true } };
let userMap: Record<string, Record<string, unknown>> | null;
const merged = (): Record<string, unknown> => userMap ?? SEED;
const exec = (argv: string[]): { blocked: boolean; code: number; output: string } => {
  if (argv[1] === 'get') return { blocked: false, code: 0, output: JSON.stringify(merged(), null, 2) + '\n' };
  const key = argv[2] as string, value = JSON.parse(argv[3] === 'user_turn' ? '"user_turn"' : (argv[3] as string)) as unknown;
  const parts = key.split('.');
  if (key === 'moa.presets') userMap = value as typeof userMap;
  else { userMap ??= {}; const name = parts[2] as string; userMap[name] = { ...(userMap[name] ?? {}), [parts[3] as string]: value }; }
  return { blocked: false, code: 0, output: 'ok' };
};
const tick = (n = 5): Promise<void> => new Promise((r) => { let i = 0; const go = (): void => { if (++i >= n) r(); else setTimeout(go, 0); }; go(); });
function gateway(f: Record<string, unknown>): void {
  const id = f['id'], params = (f['params'] ?? {}) as Record<string, unknown>;
  calls.push({ method: String(f['method']), params });
  switch (f['method']) {
    case 'session.list': host.result(id, { sessions: [] }); break;
    case 'model.options': host.result(id, OPTIONS); break;
    case 'session.create': host.result(id, { session_id: 'g1', info: { model: 'sonnet' } }); break;
    case 'config.get': host.result(id, { config: { moa: userMap ? { presets: userMap } : {} } }); break;
    case 'cli.exec': host.result(id, exec(params['argv'] as string[])); break;
    case 'config.set': if (params['key'] === 'model') host.error(id, 4001, 'use_session_mutation_model', { reason: 'use_session_mutation_model' }); else host.result(id, {}); break;
    case 'prompt.submit': host.result(id, { status: 'streaming' }); break;
    case 'profiles.list': host.result(id, { profiles: [] }); break;
    case 'groups.list': host.result(id, { groups: [] }); break;
    case 'mcp.servers.status': host.result(id, { servers: [] }); break;
    default: host.result(id, {});
  }
}
beforeEach(async () => {
  host = new FakeHost(); host.autoReply = gateway; calls = []; userMap = null;
  const client = new GatewayClient(host); await client.connect();
  provider = createLiveProvider({ defaultFolder: '/work/proj', client, mock: createMockProvider({ simulate: false }) });
  await provider.ready;
});
const CHOICE: CouncilChoice = { members: [{ provider: C, model: 'opus' }, { provider: 'openai-codex', model: 'gpt-6-luna' }], combiner: { provider: C, model: 'sonnet' } };

describe('asking a council, end to end over fake frames', () => {
  it('starts from the best of each provider, with the session\'s model combining', async () => {
    const s = provider.sessions.create('p');
    provider.details.follow(s.id);
    const f = await provider.council.prepare(s.id);
    expect(f.remembered).toBe(false);
    expect(f.choice.members.map((m) => m.model)).toEqual(['gpt-6-luna', 'opus'].sort((a, b) => f.choice.members.findIndex((m) => m.model === a) - f.choice.members.findIndex((m) => m.model === b)));
    expect(f.choice.members.length).toBe(2);
  });
  it('writes the preset with the engine\'s own config command, and arms the next message', async () => {
    const s = provider.sessions.create('p');
    await provider.council.arm(s.id, CHOICE);
    const argvs = calls.filter((c) => c.method === 'cli.exec').map((c) => c.params['argv'] as string[]);
    expect(argvs.map((a) => a.slice(0, 3).join(' '))).toEqual(['config get moa.presets', 'config set moa.presets']);
    expect(provider.council.armed(s.id)).toEqual(CHOICE);
  });
  it('the first write keeps the engine\'s seeded preset: the merged presets still have default, unchanged, beside ours', async () => {
    const s = provider.sessions.create('p');
    await provider.council.arm(s.id, CHOICE);
    const m = merged() as Record<string, Record<string, unknown>>;
    expect(m['default']).toEqual(SEED.default);
    expect(m['boopis-council']).toMatchObject({ reference_models: CHOICE.members, aggregator: CHOICE.combiner, fanout: 'user_turn' });
  });
  it('with presets of the user\'s own, they stay exactly as they were and only boopis-council\'s fields are written', async () => {
    const mine = { review: { reference_models: [{ provider: 'a', model: 'x' }], aggregator: { provider: 'a', model: 'x' } }, council: { reference_models: [{ provider: 'b', model: 'y' }], aggregator: { provider: 'b', model: 'y' } } };
    userMap = JSON.parse(JSON.stringify(mine));
    const s = provider.sessions.create('p');
    await provider.council.arm(s.id, CHOICE);
    const m = merged() as Record<string, unknown>;
    expect(m['review']).toEqual(mine.review);
    expect(m['council']).toEqual(mine.council);
    expect(Object.keys(m).sort()).toEqual(['boopis-council', 'council', 'review']);
    expect(calls.filter((c) => c.method === 'cli.exec').every((c) => (c.params['argv'] as string[])[2]?.startsWith('moa.presets.boopis-council.'))).toBe(true);
  });
  it('does not write at all when the engine\'s presets cannot be read', async () => {
    host.autoReply = (f) => { if (f['method'] === 'cli.exec' && (f['params'] as { argv: string[] }).argv[1] === 'get') host.result(f['id'], { blocked: false, code: 1, output: 'boom' }); else gateway(f); };
    const s = provider.sessions.create('p');
    await expect(provider.council.arm(s.id, CHOICE)).rejects.toThrow(/presets could not be read, and nothing changed/);
    expect(userMap).toBeNull();
  });
  it('remembers the last council: a saved preset is where the form starts, and asking it again writes nothing', async () => {
    userMap = { 'boopis-council': { reference_models: CHOICE.members, aggregator: CHOICE.combiner, fanout: 'user_turn' }, default: SEED.default };
    const s = provider.sessions.create('p'); provider.details.follow(s.id);
    const f = await provider.council.prepare(s.id);
    expect(f.remembered).toBe(true); expect(f.choice).toEqual(CHOICE);
    await provider.council.arm(s.id, CHOICE);
    expect(calls.some((c) => c.method === 'cli.exec' && (c.params['argv'] as string[])[1] === 'set')).toBe(false);
  });
  it('a remembered council whose model is no longer offered is not taken as it was: only what is offered is kept', async () => {
    const gone = { provider: 'openai-codex', model: 'gpt-retired' };
    userMap = { 'boopis-council': { reference_models: [...CHOICE.members, gone], aggregator: CHOICE.combiner, fanout: 'user_turn' }, default: SEED.default };
    const s = provider.sessions.create('p'); provider.details.follow(s.id);
    expect((await provider.council.prepare(s.id)).choice.members).toEqual(CHOICE.members);
  });
  it('writes one setting at a time: the engine rewrites its whole file for each', async () => {
    userMap = { mine: { reference_models: [], aggregator: {} } };
    const ends: (() => void)[] = []; let running = 0, most = 0;
    host.autoReply = (f) => {
      if (f['method'] !== 'cli.exec' || (f['params'] as { argv: string[] }).argv[1] !== 'set') { gateway(f); return; }
      most = Math.max(most, ++running);
      ends.push(() => { running--; gateway(f); });
    };
    const s = provider.sessions.create('p');
    const armed = provider.council.arm(s.id, CHOICE);
    for (let i = 0; i < 8; i++) { await tick(); ends.shift()?.(); }
    await armed;
    expect(calls.filter((c) => c.method === 'cli.exec' && (c.params['argv'] as string[])[1] === 'set').length).toBeGreaterThan(1);
    expect(most).toBe(1);
  });
  it('refuses fewer than two members, and a refusal of the engine leaves nothing armed and says so in plain words', async () => {
    const s = provider.sessions.create('p');
    await expect(provider.council.arm(s.id, { ...CHOICE, members: [CHOICE.members[0] as CouncilChoice['members'][number]] })).rejects.toThrow(/at least 2/);
    host.autoReply = (f) => { if (f['method'] === 'cli.exec' && (f['params'] as { argv: string[] }).argv[1] === 'set') host.result(f['id'], { blocked: false, code: 1, output: 'Traceback boom' }); else gateway(f); };
    await expect(provider.council.arm(s.id, CHOICE)).rejects.toThrow(/and nothing changed/);
    expect(provider.council.armed(s.id)).toBeNull();
  });
  it('is not offered while a reply is being written, with the reason', async () => {
    const s = provider.sessions.create('p');
    provider.details.follow(s.id);
    expect(provider.council.can(s.id).ok).toBe(true);
    provider.sessions.send(s.id, 'hello', { governed: false, smart: false, model: '', assume: [] });
    await tick(20);
    host.event('message.start', 'g1');
    expect(provider.council.can(s.id)).toMatchObject({ ok: false });
  });
  it('is not offered in a governed session, with the reason', async () => {
    const s = provider.sessions.create('p');
    provider.details.follow(s.id);
    provider.details.setGovernance({ governed: true });
    const say = provider.council.can(s.id);
    expect(say.ok).toBe(false);
    if (!say.ok) expect(say.reason).toBe('A council runs only in an ungoverned session.');
  });
  it('sends the one message as a one-turn council, shows each member, then the combined answer, and spends the arming', async () => {
    const s = provider.sessions.create('p');
    await provider.council.arm(s.id, CHOICE);
    const events: ConversationEvent[] = [];
    provider.sessions.conversation(s.id).subscribe((e) => events.push(e));
    provider.sessions.send(s.id, 'which index?', { governed: false, smart: false, model: '', assume: [] });
    await tick(20);
    const order = calls.map((c) => c.method).filter((m) => ['cli.exec', 'config.set', 'prompt.submit'].includes(m));
    expect(order).toEqual(['cli.exec', 'cli.exec', 'prompt.submit']);
    expect(calls.find((c) => c.method === 'prompt.submit')?.params).toMatchObject({ session_id: 'g1', text: 'which index?', model_override: { model: 'boopis-council', provider: 'moa' } });
    expect(provider.council.armed(s.id)).toBeNull();
    host.event('message.start', 'g1');
    host.event('moa.progress', 'g1', { label: C + ':opus', refs_done: 1, refs_total: 2 });
    host.event('moa.reference', 'g1', { label: C + ':opus', text: 'use a btree', index: 1, count: 2 });
    host.event('moa.reference', 'g1', { label: 'openai-codex:gpt-6-luna', text: 'use a hash index', index: 2, count: 2 });
    host.event('moa.phase', 'g1', { phase: 'aggregator', refs_done: 2, refs_total: 2, aggregator: C + ':sonnet' });
    host.event('message.delta', 'g1', { text: 'A btree.' });
    host.event('message.complete', 'g1', { text: 'A btree.', usage: { model: 'council' } });
    await tick(5);
    const turn = provider.sessions.conversation(s.id).snapshot().turns.find((t): t is AgentTurn => t.role === 'assistant');
    expect(turn?.council?.members.map((m) => m.text)).toEqual(['use a btree', 'use a hash index']);
    expect(turn?.council?.phase).toBe('done');
    expect(turn?.model).toBe(C + '/sonnet');
    expect(turn?.why).toBe('Council of 2');
    expect(events.filter((e) => e.type === 'council').length).toBeGreaterThan(2);
  });
  it('the override is the preset on the engine\'s virtual provider, and only the council\'s message carries it', async () => {
    expect(COUNCIL_OVERRIDE).toEqual({ model: 'boopis-council', provider: 'moa' });
    const s = provider.sessions.create('p');
    await provider.council.arm(s.id, CHOICE);
    provider.sessions.send(s.id, 'hi', { governed: false, smart: false, model: '', assume: [] });
    await tick(20);
    host.event('message.start', 'g1'); host.event('message.complete', 'g1', { text: 'ok' });
    await tick(5);
    provider.sessions.send(s.id, 'and now?', { governed: false, smart: false, model: '', assume: [] });
    await tick(20);
    const submits = calls.filter((c) => c.method === 'prompt.submit').map((c) => c.params['model_override'] ?? null);
    expect(submits).toEqual([COUNCIL_OVERRIDE, null]);
    expect(calls.some((c) => c.method === 'config.set')).toBe(false);
  });
  it('a refusal of the council\'s message says the message was not sent', async () => {
    const s = provider.sessions.create('p');
    await provider.council.arm(s.id, CHOICE);
    host.autoReply = (f) => { if (f['method'] === 'prompt.submit') { calls.push({ method: 'prompt.submit', params: f['params'] as Record<string, unknown> }); host.error(f['id'], 4001, 'invalid_params', { reason: 'invalid_params' }); } else gateway(f); };
    provider.sessions.send(s.id, 'hi', { governed: false, smart: false, model: '', assume: [] });
    await tick(30);
    expect(provider.council.armed(s.id)).toBeNull();
    const snap = provider.sessions.conversation(s.id).snapshot();
    expect(snap.turns.some((t) => t.role === 'assistant')).toBe(false);
    expect((snap.lines ?? []).some((l) => l.kind === 'failed' && /not sent/i.test(l.text))).toBe(true);
  });
});
