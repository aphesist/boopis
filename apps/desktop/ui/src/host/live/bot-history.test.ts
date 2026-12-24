/* A bot's chat is one conversation across launches (bot-history.ts): a fake engine keeps every bot's sessions across two runs of the
   live source; the second run reads the latest back, continues it, says what was left unanswered, and says when it cannot read it. */
import { describe, expect, it } from 'vitest';
import type { BotsEvent } from '../../data';
import type { GatewayClient, GatewayEvent } from '../gateway';
import { createLiveBots } from './bots';
import type { LiveBots } from './bots';

/** the page the source reads (bot-history.ts) */
const PAGE_ROWS = 60;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const NOW = new Date('2026-12-15T10:00:00Z'), SEC = NOW.getTime() / 1000;
class Link {
  calls: { method: string; params: Json }[] = [];
  private subs = new Set<(e: GatewayEvent) => void>();
  constructor(private readonly handle: (method: string, params: Json, link: Link) => unknown) {}
  request(method: string, params: Json): Promise<unknown> { return this.requestRaw(method, params); }
  async requestRaw(method: string, params: Json): Promise<unknown> { this.calls.push({ method, params }); return this.handle(method, params, this); }
  onEvent(fn: (e: GatewayEvent) => void): () => void { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  onState(): () => void { return () => undefined; }
  close(): Promise<void> { return Promise.resolve(); }
  emit(ev: GatewayEvent): void { for (const f of this.subs) f(ev); }
}
interface Row { role: string; text: string }
/** the engine's picker preview (hermes_state_common `_shape_preview`): the first user message on one line, 60 characters then "..." */
const preview = (s: { rows: Row[] }): string => { const t = (s.rows.find((r) => r.role === 'user')?.text ?? '').trim().replace(/[\n\r]/g, ' '); return t.length > 60 ? t.slice(0, 60) + '...' : t; };
interface Stored { id: string; rows: Row[]; active: number; /** a routine's run */ cron?: boolean }
/** the engine: profiles, and each profile's sessions kept on disk across runs of the app */
class Engine {
  sessions = new Map<string, Stored[]>();
  running = new Set<string>();
  failResume = false;
  /** the bot answers only once this is set false (a reply that takes long) */
  slow = false;
  /** the next turn is cut short with the engine's own words, as it says them live */
  cut: { warning: string; text: string } | null = null;
  links = new Map<string, Link>();
  private live = new Map<string, string>();   /* a live id → its stored session */
  private n = 0;
  main = new Link((m) => {
    if (m === 'profiles.list') return { profiles: [{ name: 'default', path: '/h', is_default: true }, { name: 'kai', path: '/h/profiles/kai', description: 'reviews' }] };
    if (m === 'profiles.describe') return { name: 'kai', description: 'reviews', soul: '', model: { provider: 'main', default: 'fake-a' }, skills: [], toolsets: [] };
    if (m === 'model.options') return { providers: [], provider: 'main', model: 'fake-a' };
    if (m === 'plugin.boopis.bots.read') return { root: '/h', bots: [{ name: 'kai', path: '/h/profiles/kai', record: null, problem: null, archived: null }] };
    throw new Error('unknown ' + m);
  });
  of = (profile: string): Stored[] => { let s = this.sessions.get(profile); if (!s) { s = []; this.sessions.set(profile, s); } return s; };
  linkTo = (profile: string): Promise<GatewayClient> => { const l = new Link((m, p, me) => this.call(profile, m, p, me)); this.links.set(profile, l); return Promise.resolve(l as unknown as GatewayClient); };
  private call(profile: string, m: string, p: Json, link: Link): unknown {
    const mine = this.of(profile), find = (live: string): Stored => mine.find((s) => s.id === this.live.get(live)) as Stored;
    switch (m) {
      case 'cron.manage': return { success: true, jobs: [] };
      case 'session.list': return { sessions: [...mine].sort((a, b) => b.active - a.active).slice(0, p['limit'] ?? 8).map((s) => ({ id: s.id, title: '', started_at: SEC - 60, source: s.cron ? 'cron' : 'gui', ...(p['picker'] ? { preview: preview(s) } : {}) })) };
      case 'session.create': { const id = 'st-' + (++this.n), gw = 'gw-' + this.n; mine.push({ id, rows: [], active: this.n }); this.live.set(gw, id); return { session_id: gw, stored_session_id: id, info: {} }; }
      case 'session.resume': {
        if (this.failResume) throw new Error('the session store could not be read');
        const s = mine.find((x) => x.id === p['session_id']); if (!s) throw new Error('no such session');
        const gw = 'gw-' + (++this.n); this.live.set(gw, s.id);
        return { session_id: gw, stored_session_id: s.id, running: this.running.has(s.id), execution_generation: 4, info: { cwd: '/h/work' }, ...(p['omit_messages'] ? { messages: [], messages_omitted: true } : { messages: s.rows }) };
      }
      case 'session.transcript': {
        const rows = find(p['session_id']).rows, end = p['cursor'] ? Number(p['cursor']) : rows.length, start = Math.max(0, end - (p['limit'] as number));
        return { session_id: p['session_id'], rows: rows.slice(start, end).map((r) => ({ ...r, row_kind: 'message' })), next_cursor: start > 0 ? String(start) : null, reset: false };
      }
      case 'prompt.submit': {
        const s = find(p['session_id']); s.rows.push({ role: 'user', text: p['text'] }); s.active = ++this.n;
        const cut = this.cut;
        if (cut) { this.cut = null; queueMicrotask(() => { s.rows.push({ role: 'assistant', text: cut.warning }); link.emit({ type: 'message.start', session_id: p['session_id'], payload: {} }); link.emit({ type: 'message.complete', session_id: p['session_id'], payload: { text: cut.text, status: 'interrupted', outcome: 'interrupted', warning: cut.warning } }); }); return { ok: true }; }
        if (!this.slow) queueMicrotask(() => { const text = 'Answer to ' + String(p['text']); s.rows.push({ role: 'assistant', text }); link.emit({ type: 'message.start', session_id: p['session_id'], payload: {} }); link.emit({ type: 'message.complete', session_id: p['session_id'], payload: { text } }); });
        return { ok: true };
      }
      default: throw new Error('unexpected ' + m);
    }
  }
}
const tick = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
/** a run of the app on the engine as it is now */
async function launch(e: Engine): Promise<{ bots: LiveBots; events: BotsEvent[] }> {
  const bots = createLiveBots({ client: e.main as unknown as GatewayClient, linkTo: e.linkTo, now: () => NOW, pollMs: null });
  const events: BotsEvent[] = [];
  bots.source.subscribe((ev) => events.push(ev));
  await bots.ready; await bots.settled();
  return { bots, events };
}
const said = (b: LiveBots): string[] => (b.source.snapshot().threads['kai'] ?? []).map((m) => (m.kind === 'text' ? (m.who === 'you' ? '> ' : '') + m.text : m.kind === 'note' ? '[' + m.text + (m.again ? ' | again: ' + m.again : '') + ']' : m.kind));

describe('a bot’s chat is one conversation across launches', () => {
  it('after a relaunch its last conversation is the thread, and a new message continues that same session', async () => {
    const e = new Engine();
    const first = await launch(e);
    first.bots.source.send('kai', 'a question for kai', 'bots'); await tick();
    expect(said(first.bots)).toEqual(['> a question for kai', 'Answer to a question for kai']);
    const was = first.bots.source.sessions!.current('kai');
    e.of('kai').push({ id: 'st-routine', rows: [{ role: 'user', text: 'Review what changed' }], active: 99, cron: true });   /* a routine ran since: not the conversation */
    /* quit; launched again on the same engine */
    const { bots } = await launch(e);
    expect(said(bots), 'nothing is read before the chat is shown').toEqual([]);
    await bots.source.sessions!.latest!('kai');
    expect(said(bots)).toEqual(['> a question for kai', 'Answer to a question for kai']);
    expect(bots.source.sessions!.current('kai')).toBe(was);
    bots.source.send('kai', 'and another', 'bots'); await tick();
    const calls = e.links.get('kai')!.calls;
    expect(calls.map((c) => c.method)).not.toContain('session.create');
    expect(calls.find((c) => c.method === 'session.resume')!.params).toEqual({ session_id: was, omit_messages: true });
    expect(e.of('kai').filter((s) => !s.cron).map((s) => s.rows.length), 'one session, four messages').toEqual([4]);
    expect(said(bots).slice(-2)).toEqual(['> and another', 'Answer to and another']);
    await bots.source.sessions!.latest!('kai');
    expect(calls.filter((c) => c.method === 'session.resume').length, 'once a run').toBe(1);
  });
  it('a message sent while the history is read waits for it, goes after it, and continues that session', async () => {
    const e = new Engine();
    e.of('kai').push({ id: 'st-old', rows: [{ role: 'user', text: 'old q' }, { role: 'assistant', text: 'old a' }], active: 1 });
    const { bots } = await launch(e);
    const read = bots.source.sessions!.latest!('kai');
    bots.source.send('kai', 'quick one', 'bots');
    await read; await tick();
    expect(said(bots)).toEqual(['> old q', 'old a', '> quick one', 'Answer to quick one']);
    expect(e.of('kai').length).toBe(1);
  });
  it('a message left with no reply is shown with a line under it and Ask again; a turn the engine still runs is shown working', async () => {
    const e = new Engine();
    e.of('kai').push({ id: 'st-old', rows: [{ role: 'user', text: 'q1' }, { role: 'assistant', text: 'a1' }, { role: 'user', text: 'cut off' }], active: 1 });
    const { bots } = await launch(e);
    await bots.source.sessions!.latest!('kai');
    expect(said(bots)).toEqual(['> q1', 'a1', '> cut off', '[kai did not get to answer this. | again: cut off]']);
    const again = new Engine();
    again.of('kai').push({ id: 'st-old', rows: [{ role: 'user', text: 'still going' }], active: 1 });
    again.running.add('st-old');
    const run = await launch(again);
    await run.bots.source.sessions!.latest!('kai');
    expect(said(run.bots)).toEqual(['> still going']);
    expect(run.events.filter((x) => x.type === 'run').at(-1)).toEqual({ type: 'run', botId: 'kai', running: true });
    expect(run.bots.source.stop('kai'), 'it can be stopped').toBe(true);
  });
  it('a history that cannot be read is said in one sentence, and a message still goes (a new session)', async () => {
    const e = new Engine();
    e.of('kai').push({ id: 'st-old', rows: [{ role: 'user', text: 'q' }], active: 1 });
    e.failResume = true;
    const { bots } = await launch(e);
    await bots.source.sessions!.latest!('kai');
    expect(said(bots)).toEqual(['[Your earlier conversation with kai could not be read.]']);
    bots.source.send('kai', 'hello', 'bots'); await tick();
    expect(said(bots).slice(-2)).toEqual(['> hello', 'Answer to hello']);
  });
  it('a long history comes newest page first, and the page before as it is asked for', async () => {
    const e = new Engine();
    const rows: Row[] = Array.from({ length: PAGE_ROWS + 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'm' + String(i) }));
    e.of('kai').push({ id: 'st-long', rows, active: 1 });
    const { bots } = await launch(e);
    await bots.source.sessions!.latest!('kai');
    expect(said(bots).length).toBe(PAGE_ROWS);
    expect(said(bots)[0]).toBe('> m20');
    expect(await bots.source.sessions!.older!('kai')).toBe(true);
    expect(said(bots).length).toBe(PAGE_ROWS + 20);
    expect(said(bots)[0]).toBe('> m0');
    expect(new Set(bots.source.snapshot().threads['kai']!.map((m) => m.id)).size, 'every message its own id').toBe(PAGE_ROWS + 20);
    expect(await bots.source.sessions!.older!('kai')).toBe(false);
  });
});

/* the engine's own words for a turn it cut short (its gateway's session_settlement_recovery.py and agent/turn_failure_copy.py), verbatim */
const SHUTDOWN = 'Gateway shutting down: this turn was interrupted and will not be run again. Send your message again once Hermes is back.';
const RESTART = 'Gateway restarting: this turn was interrupted and will not be run again. Send your message again once Hermes reconnects.';
const PARTIAL = 'This turn did not complete. Some actions may already have run; verify their effects before resending.';
describe('a turn the engine cut short is the bot not getting to answer, never the engine’s words', () => {
  it('read back after a normal quit (the engine wrote its shutdown words as the reply): the line and Ask again, into the same session', async () => {
    for (const words of [SHUTDOWN, RESTART, PARTIAL]) {
      const e = new Engine();
      e.of('kai').push({ id: 'st-old', rows: [{ role: 'user', text: 'q1' }, { role: 'assistant', text: 'a1' }, { role: 'user', text: 'a long one' }, { role: 'assistant', text: words }], active: 1 });
      const { bots } = await launch(e);
      await bots.source.sessions!.latest!('kai');
      expect(said(bots), words).toEqual(['> q1', 'a1', '> a long one', '[kai did not get to answer this. | again: a long one]']);
      expect(JSON.stringify(bots.source.snapshot().threads['kai'])).not.toMatch(/Gateway|Hermes/);
      bots.source.send('kai', 'a long one', 'bots'); await tick();   /* Ask again (modules/bots/history.ts) sends the message again */
      const calls = e.links.get('kai')!.calls;
      expect(calls.map((c) => c.method)).not.toContain('session.create');
      expect(e.of('kai').map((x) => x.rows.slice(-2).map((r) => r.text)), 'the same session goes on').toEqual([['a long one', 'Answer to a long one']]);
      expect(said(bots).slice(-2)).toEqual(['> a long one', 'Answer to a long one']);
    }
  });
  it('live: the engine restarts mid-reply and says so on the link: the line and Ask again, not its words', async () => {
    for (const cut of [{ warning: RESTART, text: '' }, { warning: SHUTDOWN, text: SHUTDOWN }]) {
      const e = new Engine();
      const { bots } = await launch(e);
      e.cut = cut;
      bots.source.send('kai', 'build it', 'bots'); await tick();
      expect(said(bots)).toEqual(['> build it', '[kai did not get to answer this. | again: build it]']);
      expect(JSON.stringify(bots.source.snapshot().threads['kai'])).not.toMatch(/Gateway|Hermes|stopped/);
    }
  });
  it('read back after Stop (the engine wrote its own closing line as the reply): the reply was stopped, in boopis\u2019s words', async () => {
    const e = new Engine();
    e.of('kai').push({ id: 'st-old', rows: [{ role: 'user', text: 'take your time' }, { role: 'assistant', text: 'Operation interrupted: waiting for model response (6.6s elapsed).' }], active: 1 });
    const { bots } = await launch(e);
    await bots.source.sessions!.latest!('kai');
    expect(said(bots)).toEqual(['> take your time', '[The reply was stopped.]']);
  });
  it('a hard kill (no reply row at all): the same line, from the message left at the end', async () => {
    const e = new Engine();
    e.of('kai').push({ id: 'st-old', rows: [{ role: 'user', text: 'killed mid-turn' }], active: 1 });
    const { bots } = await launch(e);
    await bots.source.sessions!.latest!('kai');
    expect(said(bots)).toEqual(['> killed mid-turn', '[kai did not get to answer this. | again: killed mid-turn]']);
  });
});

/* the sessions the host starts for its own work, as it writes them: onboarding `ask_text` and boopis-hostops `labelled` */
const PROPOSE = 'Propose a starter team for: Code and reviews, Research and writing, Videos and posts. Use house_propose_team. Job: onboarding.';
const SAID = 'From boopis, for root. This is not an approval.\n\nReview the pull request kai opened.';
describe('the app’s own work is never read back as the person’s conversation', () => {
  it('after the first run with nothing said after Done: the team proposal is not the chat, and is not in its Library either', async () => {
    const e = new Engine();
    e.of('kai').push({ id: 'st-propose', rows: [{ role: 'user', text: PROPOSE }, { role: 'assistant', text: 'Here is a team.' }], active: 5 });
    const { bots } = await launch(e);
    await bots.source.sessions!.latest!('kai');
    expect(said(bots)).toEqual([]);
    expect(e.links.get('kai')!.calls.map((c) => c.method)).not.toContain('session.resume');
    await bots.source.admin!.open('kai'); await bots.settled();
    expect(bots.source.snapshot().bots.find((b) => b.id === 'kai')!.info!.sessions!.map((x) => x.id)).toEqual([]);
  });
  it('the person’s own conversation is read back, though the proposal and a message from boopis came after it', async () => {
    for (const house of [PROPOSE, 'Propose a starter team for: Code and reviews. Job: onboarding.', SAID]) {
      const e = new Engine();
      e.of('kai').push({ id: 'st-mine', rows: [{ role: 'user', text: 'my question' }, { role: 'assistant', text: 'my answer' }], active: 1 });
      e.of('kai').push({ id: 'st-house', rows: [{ role: 'user', text: house }, { role: 'assistant', text: 'done' }], active: 9 });
      const { bots } = await launch(e);
      await bots.source.sessions!.latest!('kai');
      expect(said(bots), house).toEqual(['> my question', 'my answer']);
      expect(JSON.stringify(bots.source.snapshot().threads['kai'])).not.toMatch(/starter team|From boopis/);
      await bots.source.admin!.open('kai'); await bots.settled();
      expect(bots.source.snapshot().bots.find((b) => b.id === 'kai')!.info!.sessions!.map((x) => x.id), house).toEqual(['st-mine']);
    }
  });
  it('only the host’s own words mark a session: a person who asks for a team in their own words keeps their conversation', async () => {
    const e = new Engine();
    e.of('kai').push({ id: 'st-mine', rows: [{ role: 'user', text: 'Propose a starter team for: me' }, { role: 'assistant', text: 'Sure.' }], active: 1 });
    const { bots } = await launch(e);
    await bots.source.sessions!.latest!('kai');
    expect(said(bots)).toEqual(['> Propose a starter team for: me', 'Sure.']);
  });
});

describe('a turn the plugin refused is the app’s line in a bot’s chat', () => {
  const REFUSED = 'Governed mode runs only on frontier models (Claude Opus 5.5 or later), and this session runs anthropic/claude-sonnet-5-5, which is not one: it is not in a family on that list.';
  it('live', async () => {
    const e = new Engine();
    const { bots } = await launch(e);
    e.slow = true;
    bots.source.send('kai', 'build it', 'bots'); await tick();
    const link = e.links.get('kai')!, gw = link.calls.find((c) => c.method === 'prompt.submit')!.params['session_id'] as string;
    link.emit({ type: 'message.start', session_id: gw, payload: {} });
    link.emit({ type: 'plugin.boopis.turn.refused', session_id: gw, payload: { turn_id: 't', message: REFUSED } });
    link.emit({ type: 'message.complete', session_id: gw, payload: { text: REFUSED, status: 'complete' } }); await tick();
    expect(said(bots)).toEqual(['> build it', '[Governed mode needs a frontier model.]']);
  });
  it('read back, with the words the person typed', async () => {
    const e = new Engine();
    e.of('kai').push({ id: 'st-old', rows: [{ role: 'user', text: '[Message withheld: a pre_llm_call policy hook blocked it.]', display_metadata: { withheld_prompt: 'build it' } }, { role: 'assistant', text: REFUSED }, { role: 'user', text: 'and now' }, { role: 'assistant', text: 'done' }] as Row[], active: 1 });
    const { bots } = await launch(e);
    await bots.source.sessions!.latest!('kai');
    expect(said(bots)).toEqual(['> build it', '[Governed mode needs a frontier model.]', '> and now', 'done']);
  });
});
