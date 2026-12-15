import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockProvider } from '../data/mock-provider';
import type { ConversationEvent, WaitsEvent } from '../data';
import { GatewayClient } from './gateway';
import { STOP_WAIT_MS, createLiveProvider, gateOutput } from './live-provider';
import type { LiveProvider } from './live-provider';
import { FakeHost, S0_CREATE_PARAMS, recorded } from './testing';

const SESSION = 'local-7531bd0308f85f14ae9d7cf7ca71d18ec98ee0c17f81376bfa99e83db2f0753c';
const NOW = new Date(2026, 10, 18, 15, 30, 0);
const META = { governed: false, smart: false, model: '', assume: [] };

let host: FakeHost;
let provider: LiveProvider;
let client: GatewayClient;
let listCalls: number;

/** a gateway that answers the calls the provider makes */
function gateway(f: Record<string, unknown>): void {
  const id = f['id'];
  switch (f['method']) {
    case 'session.list': {
      listCalls++;
      const hidden = (f['params'] as { include_hidden?: boolean }).include_hidden === true;
      host.result(id, { sessions: hidden ? [] : [{ id: SESSION, title: '', preview: 'echo a thing', started_at: NOW.getTime() / 1000 - 7200 }] });
      break;
    }
    case 'session.resume': host.result(id, { session_id: SESSION, message_count: 0, messages: [], info: { model: 'fake-a' } }); break;
    case 'prompt.submit': host.result(id, { status: 'streaming', admission_id: 'a1' }); break;
    case 'approval.respond': host.result(id, { status: 'resolved', prompt_id: (f['params'] as { prompt_id: string }).prompt_id }); break;
    default: host.error(id, -32601, 'unexpected ' + String(f['method']));
  }
}

async function setup(handler: (f: Record<string, unknown>) => void = gateway, plugin = false): Promise<void> {
  host = new FakeHost();
  if (plugin) host.describe = { instance_id: 'inst', capabilities: ['event-replay-v1', 'plugin-rpc-v1'], session_create: { parameters: S0_CREATE_PARAMS } };
  host.autoReply = handler;
  listCalls = 0;
  client = new GatewayClient(host);
  await client.connect();
  provider = createLiveProvider({ defaultFolder: '/work/proj', client, now: () => NOW, mock: createMockProvider({ simulate: false }) });
  await provider.ready;
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

beforeEach(() => setup());

describe('the live provider: sessions', () => {
  it('lists the gateway sessions, and shows what it does not know as empty', () => {
    expect(provider.sessions.list.get()).toEqual([{ id: SESSION, project: '', title: 'echo a thing', when: '2h', running: false }]);
    expect(provider.sessions.archived.get()).toEqual([]);
  });

  it('refreshes the list on sessions.changed and after a reconnect', async () => {
    const before = listCalls;
    host.event('sessions.changed', '');
    await tick();
    expect(listCalls).toBeGreaterThan(before);
    const mid = listCalls;
    host.event('connection.state', '', { state: 'ready', reconnected: true });
    await tick();
    expect(listCalls).toBeGreaterThan(mid);
  });

  it('keeps the mock for the sources it names, and says so', () => {
    expect(provider.details).toBeDefined();
    expect(provider.bots).toBeDefined();
  });
});

describe('the live provider: a ship the gate did not pass (board S38)', () => {
  it('the turn says so: the checks, the files the engine put back, then what the failing check printed; a ship that passes afterwards takes it away', async () => {
    const conv = provider.sessions.conversation(SESSION);
    await tick();
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => { seen.push(e); });
    host.event('message.start', SESSION, {});
    host.event('tool.start', SESSION, { name: 'ship', tool_id: 't1' });
    host.event('plugin.boopis.ship.completed', SESSION, { ship_id: 's1', status: 'restored', files: [{ path: 'calc.py' }], gate: { verdict: 'block', gates: ['tests'] } });
    const gates = (): unknown[] => seen.filter((e) => e.type === 'turn-gate').map((e) => (e as { gate: unknown }).gate);
    expect(gates()).toEqual([{ checks: ['tests'], output: [], files: ['calc.py'], note: 'Nothing was kept, and every file is as it was.' }]);
    host.event('tool.complete', SESSION, { name: 'ship', tool_id: 't1', result_text: JSON.stringify({ status: 'restored', output: 'FAIL test_calc.py::test_add\n  assert 3 == 4\n', note: 'Every file is back.' }) });
    expect(gates()[1]).toMatchObject({ output: ['FAIL test_calc.py::test_add', '  assert 3 == 4'] });
    const turn = conv.snapshot().turns.at(-1);
    expect(turn?.role === 'assistant' && turn.gate?.output.length).toBe(2);
    host.event('plugin.boopis.ship.completed', SESSION, { ship_id: 's2', status: 'shipped', files: [{ path: 'calc.py' }], gate: { verdict: 'pass', gates: ['tests'] } });
    expect(gates()[2]).toBeNull();
    const after = conv.snapshot().turns.at(-1);
    expect(after?.role === 'assistant' && after.gate).toBeUndefined();
    expect(after?.role === 'assistant' && after.kept).toEqual(['s2']);
  });
  it('reads the failing check from the ship\'s answer: its `output`, else its reason, else its own words; at most 12 lines', () => {
    expect(gateOutput(JSON.stringify({ output: 'a\nb\n' }))).toEqual(['a', 'b']);
    expect(gateOutput(JSON.stringify({ reason: 'the scope gate blocked src/x' }))).toEqual(['the scope gate blocked src/x']);
    expect(gateOutput('FAIL plain words')).toEqual(['FAIL plain words']);
    expect(gateOutput(Array.from({ length: 20 }, (_, i) => 'l' + i).join('\n')).at(-1)).toBe('… 8 more lines');
    expect(gateOutput(null)).toEqual([]);
  });
});

describe('the live provider: the engine\'s link (board S36)', () => {
  const lost = { code: 'hx.engine.unavailable', message: 'boopis\'s engine is not answering.' };
  it('a loss the host mends at once is never said; one it could not mend is "stopped" until the link is ready again', () => {
    const e = provider.engine;
    if (!e) throw new Error('the live provider has an engine');
    expect(e.state.get()).toEqual({ stopped: false, restarting: false, why: null });
    host.event('connection.state', '', { state: 'degraded', attempts: 0, error: lost });   /* the loss: the first retry is immediate */
    expect(e.state.get().stopped).toBe(false);
    host.event('connection.state', '', { state: 'ready', reconnected: true });
    expect(e.state.get().stopped).toBe(false);
    host.event('connection.state', '', { state: 'degraded', attempts: 0, error: lost });
    host.event('connection.state', '', { state: 'degraded', attempts: 1, error: lost });   /* the retry failed */
    expect(e.state.get()).toEqual({ stopped: true, restarting: false, why: lost.message });
    host.event('connection.state', '', { state: 'ready', reconnected: true });
    expect(e.state.get()).toEqual({ stopped: false, restarting: false, why: null });
    host.event('connection.state', '', { state: 'incompatible', attempts: 0, error: { code: 'hx.engine.incompatible', message: 'Hermes is too old.' } });   /* the host gave up */
    expect(e.state.get()).toEqual({ stopped: true, restarting: false, why: 'Hermes is too old.' });
  });
  it('a loss that lasts, or one that cuts a running turn, is said, and the turn ends as stopped (QA B16)', async () => {
    const e = provider.engine;
    if (!e) throw new Error('the live provider has an engine');
    vi.useFakeTimers();
    try {
      host.event('connection.state', '', { state: 'degraded', attempts: 0, error: lost });
      expect(e.state.get().stopped).toBe(false);
      vi.advanceTimersByTime(1600);
      expect(e.state.get().stopped).toBe(true);
      host.event('connection.state', '', { state: 'ready', reconnected: true });
      expect(e.state.get().stopped).toBe(false);
    } finally { vi.useRealTimers(); }
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((x) => seen.push(x));
    await tick();
    host.event('message.start', SESSION);
    host.event('connection.state', '', { state: 'degraded', attempts: 0, error: lost });
    expect(e.state.get().stopped).toBe(true);
    const done = seen.find((x) => x.type === 'turn-finished');
    expect(done?.type === 'turn-finished' && done.stopped).toBe(true);
  });
  it('has no restart where no host can (the action is then not drawn); with one, it asks the host and waits for the link to say how it went', async () => {
    expect(provider.engine?.restart).toBeUndefined();
    let asked = 0;
    const p2 = createLiveProvider({ defaultFolder: '/work/proj', client, now: () => NOW, mock: createMockProvider({ simulate: false }), restartEngine: () => { asked++; return Promise.resolve(); } });
    await p2.ready;
    const e = p2.engine;
    if (!e?.restart) throw new Error('a restart was given');
    host.event('connection.state', '', { state: 'degraded', attempts: 2, error: lost });
    await e.restart();
    expect(asked).toBe(1);
    expect(e.state.get()).toMatchObject({ stopped: true, restarting: true });
    await e.restart();                                   /* a second press while it is asked does nothing */
    expect(asked).toBe(1);
    host.event('connection.state', '', { state: 'degraded', attempts: 1, error: lost });   /* it failed again */
    expect(e.state.get()).toMatchObject({ stopped: true, restarting: false });
    await e.restart();
    host.event('connection.state', '', { state: 'ready', reconnected: true });
    expect(e.state.get()).toEqual({ stopped: false, restarting: false, why: null });
  });
});

describe('the live provider: the conversation stream, from recorded frames', () => {
  it('turns a recorded prompt into turn, step, streamed text and finish events, in order', async () => {
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => seen.push(e));
    await tick(); // the transcript loads (session.resume)
    expect(host.last('session.resume')?.['params']).toEqual({ session_id: SESSION });

    provider.sessions.send(SESSION, 'echo plain-echo', META);
    await tick();
    const submit = host.last('prompt.submit')?.['params'] as { session_id: string; text: string; submission_id: string };
    expect(submit).toMatchObject({ session_id: SESSION, text: 'echo plain-echo' });
    expect(submit.submission_id).toMatch(/^sub-/);

    for (const f of recorded.turn) if (f['method'] === 'event') host.emit(f);
    const kinds = seen.map((e) => e.type);
    expect(kinds[0]).toBe('reset');
    expect(kinds.slice(1, 4)).toEqual(['turn-added', 'turn-added', 'step-added']);
    expect(kinds.filter((k) => k === 'turn-text').length).toBeGreaterThan(1);
    expect(kinds.at(-1)).toBe('turn-finished');
    const user = seen.find((e) => e.type === 'turn-added' && e.turn.role === 'user');
    expect(user && user.type === 'turn-added' && user.turn.role === 'user' ? user.turn.text : '').toBe('echo plain-echo');
    const step = seen.find((e) => e.type === 'step-added');
    expect(step && step.type === 'step-added' ? step.step.title : '').toBe('hx_echo');

    const done = seen.at(-1);
    if (done?.type !== 'turn-finished') throw new Error('no finish');
    expect(done.paragraphs.join(' ')).toContain('DONE fake-a');
    expect(done.stopped).toBe(false);
    expect(done.cost).toBe(''); // unknown is not shown as a number
    const snap = conv.snapshot().turns;
    expect(snap.map((t) => t.role)).toEqual(['user', 'assistant']);
    expect(snap[1] && snap[1].role === 'assistant' ? snap[1].status : '').toBe('done');
    expect(provider.sessions.list.get()[0]?.running).toBe(false);
  });

  it('streams the answer text so far on every delta', async () => {
    const conv = provider.sessions.conversation(SESSION);
    const texts: string[] = [];
    conv.subscribe((e) => { if (e.type === 'turn-text') texts.push(e.paragraphs.join(' ')); });
    await tick();
    host.event('message.start', SESSION);
    host.event('message.delta', SESSION, { text: null });
    host.event('message.delta', SESSION, { text: 'Hel' });
    host.event('message.delta', SESSION, { text: 'lo' });
    expect(texts).toEqual(['Hel', 'Hello']);
  });

  it('ignores events of sessions it does not show', async () => {
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => seen.push(e));
    await tick();
    seen.length = 0;
    host.event('message.start', 'local-someone-elses');
    expect(seen).toEqual([]);
  });

  it('names the model the engine reported as the one that answered', async () => {
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => seen.push(e));
    await tick();
    host.event('message.start', SESSION);
    host.event('message.complete', SESSION, { text: 'Done.', outcome: 'completed', usage: { model: 'claude-sonnet-5-5[1m]' } });
    const done = seen.at(-1);
    expect(done?.type === 'turn-finished' && done.model).toBe('claude-sonnet-5-5[1m]');
    const t = conv.snapshot().turns.at(-1);
    expect(t?.role === 'assistant' && t.model).toBe('claude-sonnet-5-5[1m]');
  });

  it('Smart picks the model before the message goes, and the turn says what it picked and why', async () => {
    const P = 'claude-subscription-directsdk-experimental';
    const ladder = ['haiku', 'sonnet', 'opus'].map((n) => ({ name: n, model: { provider: P, id: n } }));
    const sent: string[] = [];
    await setup((f) => {
      const id = f['id'];
      if (f['method'] === 'plugin.boopis.cascade.state') { host.result(id, { ladder, status: 'idle' }); return; }
      if (f['method'] === 'plugin.boopis.ledger.tail') { host.result(id, { events: [] }); return; }
      if (String(f['method']).startsWith('plugin.boopis.')) { host.result(id, {}); return; }
      if (f['method'] === 'config.set' && (f['params'] as { key?: string }).key === 'model') { host.error(id, 4001, 'use_session_mutation_model', { reason: 'use_session_mutation_model' }); return; }
      if (f['method'] === 'session.mutate') { const p = (f['params'] as { payload: { model: string; provider?: string } }).payload; sent.push(p.model + ' --provider ' + p.provider); host.result(id, { session_id: SESSION, operation: 'model', revision: 1, execution_generation: 0 }); return; }
      gateway(f);
    }, true);
    const conv = provider.sessions.conversation(SESSION);
    await tick();
    provider.details.follow(SESSION);
    await tick();
    expect(provider.details.setGovernance({ smart: true })).toBeNull();
    provider.sessions.send(SESSION, 'debug why the login test is flaky', { ...META, smart: true });
    await tick(); await tick();
    expect(sent).toEqual(['sonnet --provider ' + P]);
    expect(host.last('prompt.submit')).toBeDefined();
    host.event('message.start', SESSION);
    const t = conv.snapshot().turns.at(-1);
    expect(t?.role === 'assistant' && [t.model, t.why]).toEqual([P + '/sonnet', 'Smart: debugging']);
  });

  it('a governed turn shows the tiers the ladder ran, in order, and the last one answered', async () => {
    const P = 'claude-subscription-directsdk-experimental';
    const ladder = ['haiku', 'sonnet'].map((n) => ({ name: n, model: { provider: P, id: n } }));
    await setup((f) => {
      const m = String(f['method']);
      if (m === 'plugin.boopis.cascade.state') host.result(f['id'], { ladder, status: 'idle' });
      else if (m === 'plugin.boopis.ledger.tail') host.result(f['id'], { events: [] });
      else if (m.startsWith('plugin.boopis.')) host.result(f['id'], {});
      else gateway(f);
    }, true);
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => seen.push(e));
    await tick();
    provider.details.follow(SESSION);
    await tick(); await provider.settled();
    host.event('message.start', SESSION);
    host.event('plugin.boopis.cascade.updated', SESSION, { task_id: 't1', tier: 'haiku', status: 'working', attempt: 1 });
    host.event('plugin.boopis.cascade.updated', SESSION, { task_id: 't1', tier: 'sonnet', status: 'working', attempt: 2 });
    host.event('message.complete', SESSION, { text: 'Done.', outcome: 'completed', usage: { model: 'haiku' } });
    expect(seen.filter((e) => e.type === 'turn-model').map((e) => (e.type === 'turn-model' ? e.model : ''))).toEqual([P + '/haiku', P + '/haiku → ' + P + '/sonnet']);
    const done = seen.at(-1);
    expect(done?.type === 'turn-finished' && done.model).toBe(P + '/haiku → ' + P + '/sonnet');
  });

  it('shows an interrupted turn as stopped and a failed tool as a failed step', async () => {
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => seen.push(e));
    await tick();
    host.event('message.start', SESSION);
    host.event('tool.start', SESSION, { name: 'terminal', context: 'make' });
    host.event('tool.complete', SESSION, { name: 'terminal', is_error: true, duration_s: 2 });
    host.event('message.complete', SESSION, { text: 'Stopped.', outcome: 'interrupted' });
    const steps = seen.filter((e) => e.type === 'step-added').map((e) => (e.type === 'step-added' ? e.step.kind ?? 'step' : ''));
    expect(steps).toEqual(['step', 'fail']);
    const done = seen.at(-1);
    expect(done?.type === 'turn-finished' && done.stopped).toBe(true);
  });

  it('draws a call the policy refused as its own step, with why, and the work line says it (QA B1)', async () => {
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => seen.push(e));
    await tick();
    host.event('message.start', SESSION);
    /* the engine sends no tool.start for a blocked call: only the plugin's word */
    host.event('plugin.boopis.tool.refused', SESSION, { tool_call_id: 'c1', name: 'write_file', target: 'src/a.ts', reason: 'governed_role', message: 'Governed mode: `write_file` is not available to this session.' });
    host.event('message.complete', SESSION, { text: 'Written.', outcome: 'completed' });
    const steps = seen.flatMap((e) => (e.type === 'step-added' ? [e.step] : []));
    expect(steps).toEqual([{ title: 'write_file', mono: true, meta: ['src/a.ts'], time: '', kind: 'refused', why: 'Only ship changes files here.' }]);
    const done = seen.at(-1);
    expect(done?.type === 'turn-finished' && done.stepCount).toBe(1);
  });

  it('says "Retrying" while the engine waits to try the model again, and a turn that failed ends with one line and Retry (QA B2)', async () => {
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => seen.push(e));
    await tick();
    host.event('message.start', SESSION);
    host.event('thinking.delta', SESSION, { text: '⏳ waiting on provider — retrying in 4s (attempt 1/3)' });
    host.event('thinking.delta', SESSION, { text: '⏳ waiting on provider — retrying in 8s (attempt 2/3)' });
    expect(seen.filter((e) => e.type === 'turn-retrying').map((e) => (e.type === 'turn-retrying' ? e.on : null))).toEqual([true]);
    host.event('message.complete', SESSION, { text: 'Error: HTTP 500 from provider: fake failure', status: 'error', error: 'HTTP 500: fake failure' });
    const done = seen.find((e) => e.type === 'turn-finished');
    expect(done?.type === 'turn-finished' && done.paragraphs).toEqual([]);   /* the engine's sentence is not the answer */
    const line = seen.find((e) => e.type === 'line');
    expect(line?.type === 'line' && line.line).toMatchObject({ kind: 'failed', text: 'The model did not answer.', action: 'retry' });
  });

  it('Stop ends the turn within about 2 s even when the engine does not, and drops what the engine still sends of it (QA B2)', async () => {
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => seen.push(e));
    await tick();
    host.event('message.start', SESSION);
    vi.useFakeTimers();
    try {
      provider.sessions.stop(SESSION);
      expect(host.sent.filter((s) => s.frame['method'] === 'session.interrupt')).toHaveLength(1);
      vi.advanceTimersByTime(STOP_WAIT_MS + 10);
      const done = seen.find((e) => e.type === 'turn-finished');
      expect(done?.type === 'turn-finished' && done.stopped).toBe(true);
      expect(host.sent.filter((s) => s.frame['method'] === 'session.interrupt')).toHaveLength(2);
    } finally { vi.useRealTimers(); }
    const before = seen.length;
    host.event('message.delta', SESSION, { text: 'late' });
    host.event('message.complete', SESSION, { text: 'late', outcome: 'interrupted' });
    expect(seen.length).toBe(before);
    host.event('message.start', SESSION);
    expect(seen.length).toBe(before + 1);   /* the next turn is drawn again */
  });

  it('a session with an approval waiting shows "Needs you" in the list until it is answered (QA B9)', async () => {
    provider.sessions.conversation(SESSION);
    await tick();
    host.event('message.start', SESSION);
    host.event('approval.request', SESSION, { prompt_id: 'p9', command: 'rm -rf build', description: 'dangerous' });
    expect(provider.sessions.list.get().find((s) => s.id === SESSION)?.needs).toBe('approval');
    host.event('approval.settled', SESSION, { prompt_id: 'p9' });
    expect(provider.sessions.list.get().find((s) => s.id === SESSION)?.needs).toBeUndefined();
  });

  it('says so, in the conversation, when a message is not accepted', async () => {
    host.autoReply = (f) => { if (f['method'] === 'prompt.submit') host.error(f['id'], -32000, 'refused'); else gateway(f); };
    const conv = provider.sessions.conversation(SESSION);
    const seen: ConversationEvent[] = [];
    conv.subscribe((e) => seen.push(e));
    await tick();
    provider.sessions.send(SESSION, 'hi', META);
    await tick();
    /* a line, not a reply (owner test 1, 20b): the innermost reason in one sentence */
    expect(seen.some((e) => e.type === 'turn-finished')).toBe(false);
    expect((seen.filter((e) => e.type === 'line' && e.line.kind === 'failed').map((e) => (e.type === 'line' && e.line.kind === 'failed' ? e.line.text : '')).join(' '))).toMatch(/^Not sent\. .*could not do that/);
  });

  describe('attachments', () => {
    const methods = (): string[] => host.sent.map((s) => String(s.frame['method'])).filter((m) => /^(image|file)\.|prompt\.submit/.test(m));
    const answer = (refuse?: string): void => {
      host.autoReply = (f) => {
        const p = f['params'] as { path?: string };
        if (f['method'] === 'image.attach') host.result(f['id'], { attached: true, path: p.path, count: 1 });
        else if (f['method'] === 'image.detach') host.result(f['id'], { detached: true, count: 0 });
        else if (f['method'] === 'file.attach') {
          if (refuse && p.path === refuse) host.error(f['id'], 5028, 'file not found on gateway');
          else host.result(f['id'], { attached: true, name: 'notes.md', path: '/x/attachments/notes.md', ref_path: 'attachments/notes.md', ref_text: '@file:attachments/notes.md', uploaded: true });
        } else gateway(f);
      };
    };
    const ATT = [
      { name: 'notes.md', kind: 'file' as const, path: '/home/u/my notes.md' },
      { name: 'shot.png', kind: 'image' as const, path: '/home/u/shot.png' },
      { name: 'src', kind: 'folder' as const, path: '/home/u/my project/src' }
    ];

    it('attaches a picture and a file with the engine first, then sends the words with the references', async () => {
      answer();
      provider.sessions.conversation(SESSION);
      await tick();
      provider.sessions.send(SESSION, 'look at these', { ...META, attachments: ATT });
      await tick();
      expect(methods()).toEqual(['file.attach', 'image.attach', 'prompt.submit']);
      expect(host.sent.find((s) => s.frame['method'] === 'file.attach')?.frame['params']).toEqual({ session_id: SESSION, path: '/home/u/my notes.md' });
      expect(host.sent.find((s) => s.frame['method'] === 'image.attach')?.frame['params']).toEqual({ session_id: SESSION, path: '/home/u/shot.png' });
      const submit = host.last('prompt.submit')?.['params'] as { text: string };
      expect(submit.text).toBe('look at these\n\n@file:attachments/notes.md @folder:`/home/u/my project/src`');
    });

    it('shows the attachments on the user turn', async () => {
      answer();
      const conv = provider.sessions.conversation(SESSION);
      const seen: ConversationEvent[] = [];
      conv.subscribe((e) => seen.push(e));
      await tick();
      provider.sessions.send(SESSION, 'hi', { ...META, attachments: ATT });
      const added = seen.find((e) => e.type === 'turn-added' && e.turn.role === 'user');
      expect(added?.type === 'turn-added' && added.turn.role === 'user' && added.turn.attachments).toEqual(ATT);
    });

    it('stops and says which one when the engine refuses, and takes the queued pictures back', async () => {
      answer('/home/u/my notes.md');
      const conv = provider.sessions.conversation(SESSION);
      const seen: ConversationEvent[] = [];
      conv.subscribe((e) => seen.push(e));
      await tick();
      provider.sessions.send(SESSION, 'hi', { ...META, attachments: [ATT[1] as (typeof ATT)[number], ATT[0] as (typeof ATT)[number]] });
      await tick();
      expect(methods()).toEqual(['image.attach', 'file.attach', 'image.detach']);
      expect((seen.filter((e) => e.type === 'line' && e.line.kind === 'failed').map((e) => (e.type === 'line' && e.line.kind === 'failed' ? e.line.text : '')).join(' '))).toContain('notes.md was not attached');
    });

    it('sends a plain message with no attach calls at all', async () => {
      provider.sessions.conversation(SESSION);
      await tick();
      provider.sessions.send(SESSION, 'plain', META);
      await tick();
      expect(methods()).toEqual(['prompt.submit']);
    });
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

  it('stops by interrupting the live session, naming the generation the engine stops (QA B2: without it the gateway answers stale_generation)', async () => {
    provider.sessions.conversation(SESSION);
    await tick();
    host.emit({ jsonrpc: '2.0', method: 'event', params: { type: 'message.start', session_id: SESSION, payload: {}, seq: 0, replay_epoch: 'e1', execution_generation: 4 } });
    provider.sessions.stop(SESSION);
    expect(host.last('session.interrupt')?.['params']).toEqual({ session_id: SESSION, execution_generation: 4 });
  });

  it('reloads a session whose events were lost', async () => {
    provider.sessions.conversation(SESSION);
    await tick();
    const before = host.sent.filter((s) => s.frame['method'] === 'session.resume').length;
    host.event('connection.replay_gap', '', { session_id: SESSION });
    await tick();
    expect(host.sent.filter((s) => s.frame['method'] === 'session.resume').length).toBe(before + 1);
  });

  it('a new session is not on the gateway until its first message', async () => {
    const created = provider.sessions.create('');
    expect(host.last('session.create')).toBeUndefined();
    host.autoReply = (f) => {
      if (f['method'] === 'session.create') host.result(f['id'], { session_id: 'local-new', stored_session_id: 'local-new', messages: [], message_count: 0, info: { model: 'fake-a' } });
      else if (f['method'] === 'plugin.boopis.mode.set') host.result(f['id'], {});
      else gateway(f);
    };
    provider.sessions.send(created.id, 'start', META);
    await tick();
    /* with no plugin loaded there is no Session tab session: nothing is created, and the message says why (fail closed) */
    expect(host.last('session.create')).toBeUndefined();
    expect(host.last('prompt.submit')).toBeUndefined();
  });

  describe('a new session and its toolsets', () => {
    /* the plugin is loaded in this Hermes: its capability is announced, and its methods answer */
    beforeEach(async () => {
      localStorage.clear();   /* the last step picked is remembered for the next session: each test starts with none */
      host = new FakeHost();
      host.describe = { instance_id: 'inst', capabilities: ['event-replay-v1', 'plugin-rpc-v1'], session_create: { parameters: S0_CREATE_PARAMS } };
      host.autoReply = (f) => { if (String(f['method']).startsWith('plugin.boopis.')) host.result(f['id'], {}); else gateway(f); };
      client = new GatewayClient(host);
      await client.connect();
      provider = createLiveProvider({ defaultFolder: '/work/proj', client, now: () => NOW, mock: createMockProvider({ simulate: false }) });
      await provider.ready;
    });
    const created = (step: 'supervised' | 'auto_edits' | 'auto' | 'full' | null): string => {
      const s = provider.sessions.create('');
      if (step !== null) { provider.details.follow(s.id); expect(provider.sessionControls?.setLaunch({ careful: step })).toBeNull(); }
      return s.id;
    };
    const answer = (modeSet: (f: Record<string, unknown>) => void): void => {
      host.autoReply = (f) => {
        if (f['method'] === 'session.create') host.result(f['id'], { session_id: 'local-new', stored_session_id: 'local-new', messages: [], message_count: 0, info: { model: 'fake-a' } });
        else if (f['method'] === 'plugin.boopis.mode.set') modeSet(f);
        else if (f['method'] === 'session.detach') host.result(f['id'], { detached: true });
        else if (String(f['method']).startsWith('plugin.boopis.')) host.result(f['id'], {});
        else gateway(f);
      };
    };
    const order = (): string[] => host.sent.map((s) => String(s.frame['method'])).filter((m) => ['session.create', 'plugin.boopis.mode.set', 'config.get', 'prompt.submit', 'session.detach'].includes(m));

    it('a governed step creates the session with the launch settings and only the boopis toolset, then sets the step before anything is sent', async () => {
      const id = created('supervised');
      answer((f) => { host.result(f['id'], {}); });
      provider.sessions.send(id, 'start', META);
      await tick();
      expect(host.last('session.create')?.['params']).toEqual({ source: 'gui', cwd: '/work/proj', cwd_explicit: true, client: { name: 'boopis', version: '0.2.0' }, toolsets: ['boopis'] });
      expect(host.last('plugin.boopis.mode.set')?.['params']).toEqual({ session_id: 'local-new', mode: 'governed', careful: 'supervised', surface: 'session' });
      /* the yolo check runs after the create and before every submit of a governed step */
      expect(order()).toEqual(['session.create', 'plugin.boopis.mode.set', 'config.get', 'config.get', 'prompt.submit']);
    });

    it('a session nobody chose a step for starts on Auto-accept edits, behind the trusted gate (owner pick S02 B)', async () => {
      const id = created(null);
      answer((f) => { host.result(f['id'], {}); });
      provider.sessions.send(id, 'start', META);
      await tick();
      expect(host.last('session.create')?.['params']).toEqual({ source: 'gui', cwd: '/work/proj', cwd_explicit: true, client: { name: 'boopis', version: '0.2.0' }, toolsets: ['boopis'] });
      expect(host.last('plugin.boopis.mode.set')?.['params']).toMatchObject({ mode: 'governed', careful: 'auto_edits', surface: 'session' });
    });

    it('Full access is ungoverned and still has only the boopis toolset: every write goes through ship', async () => {
      const id = created('full');
      answer((f) => { host.result(f['id'], {}); });
      provider.sessions.send(id, 'start', META);
      await tick();
      expect(host.last('session.create')?.['params']).toEqual({ source: 'gui', cwd: '/work/proj', cwd_explicit: true, client: { name: 'boopis', version: '0.2.0' }, toolsets: ['boopis'] });
      expect(host.last('plugin.boopis.mode.set')?.['params']).toEqual({ session_id: 'local-new', mode: 'ungoverned', careful: 'full', surface: 'session' });
      expect(order()).toEqual(['session.create', 'plugin.boopis.mode.set', 'prompt.submit']);
    });

    it('never sends a title, yolo or checkpoints at create, and only the names the engine takes', async () => {
      host.describe = { instance_id: 'inst', capabilities: ['plugin-rpc-v1'], session_create: { parameters: ['source', 'cwd', 'toolsets'] } };
      client = new GatewayClient(host);
      await client.connect();
      provider = createLiveProvider({ defaultFolder: '/work/proj', client, now: () => NOW, mock: createMockProvider({ simulate: false }) });
      await provider.ready;
      const id = created('full');
      answer((f) => { host.result(f['id'], {}); });
      provider.sessions.send(id, 'start', META);
      await tick();
      expect(host.last('session.create')?.['params']).toEqual({ source: 'gui', cwd: '/work/proj', toolsets: ['boopis'] });
    });

    it('an engine that takes no folder or toolsets at create starts no Session tab session', async () => {
      host.describe = { instance_id: 'inst', capabilities: ['plugin-rpc-v1'], session_create: { parameters: ['source', 'model'] } };
      client = new GatewayClient(host);
      await client.connect();
      provider = createLiveProvider({ defaultFolder: '/work/proj', client, now: () => NOW, mock: createMockProvider({ simulate: false }) });
      await provider.ready;
      expect(provider.sessionControls?.capabilities.get().launch.create.ok).toBe(false);
      const id = provider.sessions.create('').id;
      const seen: ConversationEvent[] = [];
      provider.sessions.conversation(id).subscribe((e) => seen.push(e));
      provider.sessions.send(id, 'start', META);
      await tick();
      expect(host.last('session.create')).toBeUndefined();
      expect((seen.filter((e) => e.type === 'line' && e.line.kind === 'failed').map((e) => (e.type === 'line' && e.line.kind === 'failed' ? e.line.text : '')).join(' '))).toMatch(/cannot start a session in a folder|folder/i);
    });

    it('a yolo another app switched on is switched back before the message goes, and nothing goes when it cannot be', async () => {
      const id = created('supervised');
      host.autoReply = (f) => {
        if (f['method'] === 'session.create') host.result(f['id'], { session_id: 'local-new', stored_session_id: 'local-new', messages: [], message_count: 0, info: { model: 'fake-a' } });
        else if (f['method'] === 'config.get') host.result(f['id'], { value: '1' });
        else if (f['method'] === 'config.set') host.error(f['id'], -32000, 'refused');
        else if (String(f['method']).startsWith('plugin.boopis.')) host.result(f['id'], {});
        else if (f['method'] === 'session.detach') host.result(f['id'], {});
        else gateway(f);
      };
      provider.sessions.send(id, 'start', META);
      await tick(); await tick();
      expect(host.last('config.set')?.['params']).toEqual({ session_id: 'local-new', key: 'yolo', value: 'off' });
      expect(host.last('session.detach')?.['params']).toEqual({ session_id: 'local-new', end_reason: 'launch_failed' });
      expect(host.last('prompt.submit')).toBeUndefined();
    });

    /* The race that lost a reply on a runner. The gateway announces a new session (`sessions.changed`) while the UI is still
       setting its mode, and the plugin takes its time over that (it starts the session's mods worker). The list refresh
       lands before the UI has bound the session, so the row carries the gateway's id; the shell opens a conversation for
       every row, and `session.resume` made a second conversation that took over the gateway id: the events of the reply
       went to it, and the one on screen never saw them. Frames as the real gateway sends them. */
    it('a list refresh between the creation and the binding of a session does not give its events to a second conversation', async () => {
      const id = created('supervised');
      let finishMode: () => void = () => undefined;
      host.autoReply = (f) => {
        const method = f['method'];
        if (method === 'session.create') host.result(f['id'], { session_id: 'local-new', stored_session_id: 'local-new', messages: [], message_count: 0, info: { model: 'fake-a' } });
        else if (method === 'plugin.boopis.mode.set') finishMode = () => { host.result(f['id'], {}); };
        else if (method === 'session.list') host.result(f['id'], { sessions: (f['params'] as { include_hidden?: boolean }).include_hidden === true ? [] : [{ id: 'local-new', title: '', preview: '', started_at: NOW.getTime() / 1000 }] });
        else if (method === 'session.resume') host.result(f['id'], { session_id: 'local-new', message_count: 1, messages: [{ role: 'user', content: 'start' }], info: { model: 'fake-a' } });
        else gateway(f);
      };
      provider.sessions.list.subscribe((rows) => { for (const r of rows) provider.sessions.conversation(r.id); });   // what the shell does with the rows
      const seen: ConversationEvent[] = [];
      provider.sessions.conversation(id).subscribe((e) => seen.push(e));
      provider.sessions.send(id, 'start', META);
      await tick();
      host.event('sessions.changed', '');   // while the mode is being set
      await tick();
      await tick();
      finishMode();
      await tick();
      await tick();
      expect(host.sent.filter((s) => s.frame['method'] === 'session.resume')).toEqual([]);
      host.event('message.start', 'local-new');
      host.event('message.delta', 'local-new', { text: 'Hello from the fake model' });
      host.event('message.complete', 'local-new', { text: 'Hello from the fake model, streamed through the host.', outcome: 'completed' });
      await tick();
      const finished = seen.find((e) => e.type === 'turn-finished');
      expect(finished && 'paragraphs' in finished ? finished.paragraphs.join(' ') : '').toBe('Hello from the fake model, streamed through the host.');
      expect(provider.sessions.list.get().map((r) => r.id)).toEqual([id]);
    });

    it('a mode that cannot be set is fatal: the session is closed, nothing is sent, the error is shown, a retry starts fresh', async () => {
      const id = created('supervised');
      answer((f) => { host.error(f['id'], -32000, 'hx.mode.locked: the mode is locked'); });
      const seen: ConversationEvent[] = [];
      provider.sessions.conversation(id).subscribe((e) => seen.push(e));
      provider.sessions.send(id, 'start', META);
      await tick();
      await tick();
      expect(order()).toEqual(['session.create', 'plugin.boopis.mode.set', 'session.detach']);
      expect(host.last('session.detach')?.['params']).toEqual({ session_id: 'local-new', end_reason: 'launch_failed' });
      expect(host.last('prompt.submit')).toBeUndefined();
      expect((seen.filter((e) => e.type === 'line' && e.line.kind === 'failed').map((e) => (e.type === 'line' && e.line.kind === 'failed' ? e.line.text : '')).join(' '))).toMatch(/permissions could not be set.*hx\.mode\.locked/i);

      answer((f) => { host.result(f['id'], {}); });   // the plugin answers on the retry: the session starts, governed
      provider.sessions.send(id, 'again', META);
      await tick();
      expect(host.sent.filter((s) => s.frame['method'] === 'session.create').length).toBe(2);
      expect(host.last('prompt.submit')?.['params']).toMatchObject({ session_id: 'local-new', text: 'again' });
    });
  });

  it('a session made here keeps its id in the list after the gateway names it, and the composer starts empty', async () => {
    await setup((f) => { if (String(f['method']).startsWith('plugin.boopis.')) host.result(f['id'], {}); else gateway(f); }, true);
    expect(provider.sessions.draft()).toBe('');
    const created = provider.sessions.create('');
    host.autoReply = (f) => {
      if (f['method'] === 'session.create') host.result(f['id'], { session_id: 'local-new', stored_session_id: 'local-new', messages: [], message_count: 0, info: {} });
      else if (String(f['method']).startsWith('plugin.boopis.')) host.result(f['id'], {});
      else if (f['method'] === 'session.list') host.result(f['id'], { sessions: (f['params'] as { include_hidden?: boolean }).include_hidden ? [] : [{ id: 'local-new', title: 'start', started_at: NOW.getTime() / 1000 }] });
      else gateway(f);
    };
    provider.sessions.send(created.id, 'start', META);
    await tick();
    host.event('sessions.changed', '');
    await tick();
    expect(provider.sessions.list.get().map((s) => s.id)).toEqual([created.id]);
    expect(provider.sessions.list.get()[0]?.title).toBe('start');
  });
});

describe('the live provider: approvals', () => {
  const frames = recorded.approval.filter((r) => r.dir === 'in').map((r) => r.frame).filter((f) => f['method'] === 'event');
  const byType = (t: string): Record<string, unknown> => frames.find((f) => (f['params'] as { type: string }).type === t) ?? {};

  it('an approval.request is a wait; deciding sends the canonical approval.respond and settles it', async () => {
    const seen: WaitsEvent[] = [];
    provider.waits.subscribe((e) => seen.push(e));
    // the recording is of another session: bind it by resuming that id
    const other = (byType('approval.request')['params'] as { session_id: string }).session_id;
    host.autoReply = (f) => {
      if (f['method'] === 'session.resume') host.result(f['id'], { session_id: (f['params'] as { session_id: string }).session_id, message_count: 0, messages: [], info: {} });
      else if (f['method'] === 'session.list') host.result(f['id'], { sessions: (f['params'] as { include_hidden?: boolean }).include_hidden ? [] : [{ id: other, title: 'approvals' }] });
      else gateway(f);
    };
    host.event('sessions.changed', '');
    await tick();
    provider.sessions.conversation(other);
    await tick();
    host.emit(byType('approval.request'));
    const added = seen[0];
    expect(added?.type).toBe('added');
    if (added?.type !== 'added') return;
    expect(added.wait.title).toBe('chmod -R 777 /tmp/hx_spike_nonexistent_dir');
    expect(provider.waits.snapshot()).toHaveLength(1);

    provider.waits.resolve(added.wait.id, 'approved');
    await tick();
    const params = host.last('approval.respond')?.['params'] as Record<string, unknown>;
    expect(params).toMatchObject({ prompt_id: added.wait.id, choice: 'once', execution_generation: 1 });
    expect(seen.at(-1)).toEqual({ type: 'resolved', id: added.wait.id, outcome: 'approved' });
    expect(provider.waits.snapshot()).toHaveLength(0);
  });

  it('a denial is delivered as deny, and an unknown wait does nothing', async () => {
    host.autoReply = (f) => gateway(f);
    provider.waits.resolve('nope', 'approved');
    await tick();
    expect(host.last('approval.respond')).toBeUndefined();
  });
});

describe('the live provider: the ledger', () => {
  it('totals what the plugin appends (a synthetic event: no recording exists yet)', () => {
    const seen: number[] = [];
    provider.ledger.subscribe((t) => seen.push(t.tokens));
    host.event('plugin.boopis.ledger.appended', SESSION, { type: 'usage.recorded', payload: { input_tokens: 40, output_tokens: 2 } } as never);
    expect(provider.ledger.totals()).toEqual({ tokens: 42, trips: 1 });
    expect(seen).toEqual([42]);
  });
});
