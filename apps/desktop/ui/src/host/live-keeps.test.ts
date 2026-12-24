import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockProvider } from '../data/mock-provider';
import type { AgentTurn, ThreadLine } from '../data';
import { engineDetails } from './errors';
import { GatewayClient } from './gateway';
import { STOP_WAIT_MS, createLiveProvider } from './live-provider';
import type { LiveProvider } from './live-provider';
import { FakeHost, S0_CREATE_PARAMS } from './testing';

const SESSION = 'local-keeps-1';
const META = { governed: false, smart: false, model: '', assume: [] };
const OPTIONS = { model: 'haiku', provider: 'anthropic', providers: [{ slug: 'anthropic', name: 'Anthropic', models: ['haiku', 'sonnet'], authenticated: true }, { slug: 'openai-codex', name: 'OpenAI Codex', models: ['gpt-6-luna'], authenticated: true }] };
const tick = async (n = 4): Promise<void> => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

let host: FakeHost;
let provider: LiveProvider;
const methods = (): string[] => host.sent.map((s) => String(s.frame['method']));
const snap = (): { turns: AgentTurn[]; lines: readonly ThreadLine[] } => { const s = provider.sessions.conversation(SESSION).snapshot(); return { turns: s.turns.filter((t): t is AgentTurn => t.role === 'assistant'), lines: s.lines ?? [] }; };

function gateway(f: Record<string, unknown>): void {
  const id = f['id'];
  switch (f['method']) {
    case 'session.list': host.result(id, { sessions: (f['params'] as { include_hidden?: boolean }).include_hidden ? [] : [{ id: SESSION, title: '', preview: 'x', started_at: 1 }] }); break;
    case 'session.resume': host.result(id, { session_id: SESSION, message_count: 0, messages: [], info: { model: 'haiku' } }); break;
    case 'model.options': host.result(id, OPTIONS); break;
    case 'session.info': host.result(id, { model: 'haiku', provider: 'anthropic', cwd: '/w', usage: { context_used: 18000, context_max: 200000 } }); break;
    case 'session.mutate': host.result(id, { session_id: SESSION, operation: 'model', status: 'applied', revision: 1, execution_generation: 0 }); break;
    case 'prompt.submit': host.result(id, { status: 'streaming', admission_id: 'a1' }); break;
    case 'plugin.boopis.describe': host.result(id, { session: { session_id: SESSION, mode: 'ungoverned', locked: false, cwd: '/w' }, config: { mode: 'ungoverned' } }); break;
    case 'plugin.boopis.ledger.tail': host.result(id, { events: [] }); break;
    default: host.result(id, {});
  }
}

beforeEach(async () => {
  host = new FakeHost();
  host.describe = { instance_id: 'inst', capabilities: ['event-replay-v1', 'plugin-rpc-v1'], session_create: { parameters: S0_CREATE_PARAMS } };
  host.autoReply = gateway;
  const client = new GatewayClient(host);
  await client.connect();
  provider = createLiveProvider({ client, mock: createMockProvider({ simulate: false }) });
  await provider.ready;
  await provider.info.known;
});
async function opened(): Promise<void> {
  provider.sessions.conversation(SESSION);
  await tick();
  provider.details.follow(SESSION);
  await tick(); await provider.settled();
}

describe('opening a session', () => {
  it('tells the plugin which models a task can be sent to before the engine builds the session\'s tools', async () => {
    await opened();
    const at = (m: string): number => methods().indexOf(m);
    expect(at('plugin.boopis.dispatch.roster')).toBeGreaterThanOrEqual(0);
    expect(at('plugin.boopis.dispatch.roster')).toBeLessThan(at('session.resume'));
  });
});

describe('whose words and whose model a turn shows', () => {
  beforeEach(opened);
  it('a model named for one message, or a council, never becomes the session\'s own', async () => {
    provider.sessions.send(SESSION, '@GPT-6 Luna fix this', META);
    await tick();
    host.event('session.info', SESSION, { model: 'gpt-6-luna', provider: 'openai-codex' });
    expect(provider.details.governance.get().model, 'the composer keeps naming the session\'s model').toMatch(/haiku$/);
    host.event('message.start', SESSION);
    host.event('message.complete', SESSION, { text: 'ok', outcome: 'completed' });
    host.event('session.info', SESSION, { model: 'boopis-council', provider: 'moa' });
    provider.sessions.send(SESSION, 'and this', META);
    await tick();
    host.event('message.start', SESSION);
    expect(snap().turns).toHaveLength(2);
    expect(snap().turns[1]?.model).toMatch(/haiku$/);
  });
  it('a turn that failed shows none of the engine\'s words, and Diagnostics has them', () => {
    const said = 'Provider returned 529 overloaded_error (request req_1)';
    host.event('message.start', SESSION);
    host.event('message.complete', SESSION, { text: said, status: 'error', error: said });
    expect(JSON.stringify(snap())).not.toContain('529');
    expect(engineDetails().some((d) => d.detail === said)).toBe(true);
  });
  it('a new model says what its next reply reads again in tokens, never in money nobody has a price for', async () => {
    expect(provider.details.setGovernance({ model: 'anthropic/sonnet' })).toBeNull();
    provider.sessions.send(SESSION, 'go on', META);
    await tick();
    const line = snap().lines.find((l) => l.kind === 'settings');
    const cost = line?.kind === 'settings' ? line.cost : undefined;
    expect(cost?.replace(/\D/g, '')).toContain('18000');
    expect(cost).not.toContain('$');
  });
});

describe('a turn that was stopped here', () => {
  beforeEach(opened);
  it('is not heard any more, but the next message is, even when the engine never ended the stopped one', async () => {
    host.event('message.start', SESSION);
    vi.useFakeTimers();
    try { provider.sessions.stop(SESSION); vi.advanceTimersByTime(STOP_WAIT_MS + 10); } finally { vi.useRealTimers(); }
    host.event('message.delta', SESSION, { text: 'late' });
    expect(snap().turns).toHaveLength(1);
    provider.sessions.send(SESSION, 'next', META);
    await tick();
    host.event('message.start', SESSION);
    host.event('message.delta', SESSION, { text: 'heard' });
    expect(snap().turns.at(-1)?.paragraphs).toEqual(['heard']);
  });
});

describe('a card in the dock', () => {
  beforeEach(opened);
  it('"Always allow" lets this one call run and nothing more: the engine is never told to stop asking', async () => {
    host.event('message.start', SESSION);
    host.event('approval.request', SESSION, { prompt_id: 'a1', command: 'make deploy', description: 'ships it', execution_generation: 2 });
    provider.waits.resolve('a1', 'always');
    await tick();
    expect(host.last('approval.respond')?.['params']).toMatchObject({ prompt_id: 'a1', choice: 'once', execution_generation: 2 });
  });
});

describe('a permission change that means another session', () => {
  beforeEach(opened);
  it('waits for the turn that is running: nothing new is made until it ends', async () => {
    provider.sessions.send(SESSION, 'go on', META);
    await tick();
    host.event('message.start', SESSION);
    const made = (): number => methods().filter((m) => m === 'session.create').length;
    const said = (): number => snap().lines.length, before = said();
    await provider.sessionControls?.setCareful('supervised');
    await tick();
    expect(made()).toBe(0);
    expect(said(), 'the thread says it is waiting').toBe(before + 1);
    host.event('message.complete', SESSION, { text: 'done', outcome: 'completed' });
    await tick(8);
    expect(made()).toBe(1);
  });
});

describe('a task handed to another model', () => {
  beforeEach(opened);
  it('has its own model named on what it wrote', async () => {
    const reply = host.autoReply;
    host.autoReply = (f) => { if (f['method'] === 'session.transcript') host.result(f['id'], { rows: [{ role: 'user', text: 'do it' }, { role: 'assistant', text: 'did it' }] }); else reply?.(f); };
    host.event('message.start', SESSION);
    host.event('subagent.start', SESSION, { goal: 'do it', task_count: 1, task_index: 0, subagent_id: 'sa-1', model: 'claude-opus-5-5', child_session_id: 'child-1' });
    const wrote = await provider.sessions.childTranscript?.(SESSION, 'sa-1');
    expect(wrote?.filter((t): t is AgentTurn => t.role === 'assistant').map((t) => t.model)).toEqual(['claude-opus-5-5']);
  });
});
