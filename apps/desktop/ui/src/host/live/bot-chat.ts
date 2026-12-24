/* A conversation with a bot: a session of the bot's own profile, on the bot's own link to the engine (the host's
   `connect(profile)`: the engine binds a ticket to one profile, so the session runs with that profile's soul, memory,
   skills and model, and its files are that profile's). Nothing here is the user's own session: the Sessions section
   never lists these, and the bot's room lists them as its recent sessions.

     a message               `session.create` (once, on the first message) and `prompt.submit`
     the reply               `message.start`, `message.delta`, `message.complete` on the bot's link, drawn as one message of the bot
     an approval             `approval.request` is a card in the thread; the decision is `approval.respond`
     stop                    `session.interrupt`
     a recent session        `session.resume`: its transcript is the thread and the next message continues it

   The thread is the one session open. Starting over (`fresh`) or opening another replaces it; a bot that is replying is
   never switched away from, because its reply would land in the wrong thread. */
import { cardWords, ruleCard, ruleChoice } from './rules';
import { logger } from '../../core/log';
import type { BotDecision, BotsEvent } from '../../data/provider';
import type { ApprovalMessage, NoteMessage, TextMessage, ThreadMessage, ToolMessage } from '../../data/types';
import type { TranscriptMessage } from '../../vendor/hermes-shared/gateway-contract.generated';
import type { GatewayClient, GatewayEvent } from '../gateway';
import { clock } from '../map';
import { turnFailedWords } from './turn-failed';
import { heldCall } from './holds';
import { createBotAsk } from './bot-ask';
import { FILE_TOOLS, SHELL, failedWhy, fileOf } from './chat-rows';
import { refusalWords, toolTitle, toolWords } from '../../data/tool-words'; import { refusedWords } from './refused';
import { threadFrom } from './bot-history'; import { cutWords, didNotAnswer, REPLY_STOPPED, stoppedWords } from './interrupted';

const log = logger('bot-chat');

export interface ChatDeps {
  /** the bot's own link (opened once, shared with its routines) */
  link(botId: string): Promise<GatewayClient>;
  emit(ev: BotsEvent): void;
  now(): Date;
  /** what the bot is doing now, for its orb and its line: null when it is idle again. `attention` is what it waits on the user for. */
  live(botId: string, state: { state: string; activity: string; attention: string | null } | null): void;
  /** its recent sessions are read again (a session was made or grew) */
  changed(botId: string): void; /** its name as the person sees it */ name?(botId: string): string;
  /** "Always allow" on a rules card: the narrowest exception kept as a draft (host/live/rules.ts `keepDraft`); absent outside the app */
  keepDraft?: (sessionId: string, description: string) => Promise<unknown>;
}

interface Chat {
  /** the engine's id for the open session on this link, null before the first message */
  gw: string | null;
  /** the id the session is kept under (what the recent sessions list names) */
  stored: string | null;
  thread: ThreadMessage[];
  /** the reply being written: the bubble of its words now (null between a tool call and the next words) and the words already said
      in earlier bubbles of this reply (a tool call or an approval ends a bubble: the thread keeps the engine's order, QA D6) */
  running: Run | null;
  /** the tool calls of the reply, by the engine's id: the row each one draws */
  tools: Map<string, ToolMessage>;
  /** the last `execution_generation` an event carried (an approval answer needs it) */
  generation: number;
  /** while a session is being made or opened: a second message waits for it */
  busy: Promise<unknown> | null;
  approvals: Map<string, { prompt: string; generation: number; description: string; command: string }>;
  /** the call the person just allowed on a rule's card: the engine's own card for the same command, asked next in the same run, takes
      the same answer without asking again (QA D5: one approval per action). Used once */
  granted: { command: string; choice: 'once' | 'session'; generation: number; until: number } | null;
  /** the folder the session works in, as the engine said when it made or opened it (paths in its replies resolve there) */
  cwd: string | null;
}

interface Run { id: string | null; text: string; said: string[]; refused?: string }
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** how long the answer on a rule's card stands for the engine's own card of the same call */
const GRANT_MS = 60_000;

export function createBotChat(deps: ChatDeps) {
  const chats = new Map<string, Chat>();
  const byGw = new Map<string, string>();
  let counter = 0;
  const nextId = (p: string): string => p + (++counter).toString(36);
  const chat = (botId: string): Chat => {
    let c = chats.get(botId);
    if (!c) { c = { gw: null, stored: null, thread: [], running: null, tools: new Map(), generation: 0, busy: null, approvals: new Map(), granted: null, cwd: null }; chats.set(botId, c); }
    return c;
  };
  const t = (): string => clock(deps.now());
  const add = (botId: string, c: Chat, m: ThreadMessage, streaming = false): void => { c.thread.push(m); deps.emit({ type: 'message', botId, message: m, streaming }); };
  const note = (botId: string, c: Chat, text: string): void => { const m: NoteMessage = { kind: 'note', id: nextId('n'), who: 'app', t: t(), text }; add(botId, c, m); };
  const ask = createBotAsk({
    link: (b) => deps.link(b), show: (b, m) => { add(b, chat(b), m); }, now: t, session: (b) => { const c = chats.get(b); return c?.gw ? { gw: c.gw, generation: c.generation } : null; },
    change: (b, m) => { const c = chat(b), i = c.thread.findIndex((x) => x.id === m.id); if (i >= 0) { c.thread[i] = m; deps.emit({ type: 'message-replaced', botId: b, message: m }); } }
  });
  const bind = (botId: string, c: Chat, gw: string, stored: string | null): void => { if (c.gw) byGw.delete(c.gw); c.gw = gw; c.stored = stored ?? gw; byGw.set(gw, botId); };

  /* ───────── the user's side ───────── */
  async function ensureSession(botId: string, c: Chat): Promise<string> {
    if (c.gw) return c.gw;
    const link = await deps.link(botId);
    /* a second message sent while the session is being made finds it made */
    if (c.gw) return c.gw;
    const res = await link.requestRaw('session.create', { source: 'gui' }) as { session_id: string; stored_session_id?: string; info?: { cwd?: unknown } };
    bind(botId, c, res.session_id, res.stored_session_id ?? null);
    if (typeof res.info?.cwd === 'string' && res.info.cwd) c.cwd = res.info.cwd;
    return res.session_id;
  }

  function send(botId: string, text: string, via: 'bots' | 'dock'): void {
    const c = chat(botId);
    const m: TextMessage = { kind: 'text', id: nextId('m'), who: 'you', t: t(), text, via };
    add(botId, c, m);
    deps.emit({ type: 'run', botId, running: true });
    deps.live(botId, { state: 'thinking', activity: '', attention: null });
    const go = (async () => {
      if (c.busy) await c.busy.catch(() => undefined);
      const gw = await ensureSession(botId, c);
      const link = await deps.link(botId);
      await link.requestRaw('prompt.submit', { session_id: gw, text, submission_id: 'sub-' + crypto.randomUUID() });   /* the gateway requires submission_id; the vendored contract does not list it yet */
    })();
    c.busy = go;
    go.then(() => { deps.changed(botId); }, (e: unknown) => {
      log.error('the message to ' + botId + ' was not accepted', e);
      if (!c.running) { deps.emit({ type: 'run', botId, running: false }); deps.live(botId, null); }
      note(botId, c, 'The message was not sent: ' + why(e));
    }).finally(() => { if (c.busy === go) c.busy = null; });
  }

  function stop(botId: string): boolean {
    const c = chats.get(botId);
    if (!c?.gw || (!c.running && !c.busy)) return false;
    const gw = c.gw;
    void deps.link(botId).then((l) => l.requestRaw('session.interrupt', { session_id: gw, execution_generation: c.generation })).catch((e: unknown) => { log.warn('could not stop ' + botId, e); });   /* the engine stops only the generation it is told (QA B2) */
    return true;
  }

  /* The same answers the dock sends (host/live/rules.ts `ruleChoice`): `turn` is the engine's `session`, `always` is `once`
     and then the drafted exception kept as a draft; anything unknown is a denial (fail closed). */
  function decide(botId: string, messageId: string, answer: BotDecision): void {
    if (ask.has(messageId)) { ask.answer(botId, messageId, answer === 'denied' ? 'skip' : 'done').catch((e: unknown) => { note(botId, chat(botId), 'Your answer did not reach ' + botId + ': ' + why(e)); }); return; }   /* a bot's ask for its screen: Skip is denied, "I'm done" is approved */
    const c = chats.get(botId);
    const m = c?.thread.find((x): x is ApprovalMessage => x.kind === 'approval' && x.id === messageId);
    const route = c?.approvals.get(messageId);
    if (!c || !m || !route || !c.gw || m.resolved) return;
    const gw = c.gw;
    const decision = ruleChoice(answer) === 'deny' ? 'denied' : 'approved';
    void deps.link(botId)
      .then((l) => l.requestRaw('approval.respond', { session_id: gw, execution_generation: route.generation, prompt_id: route.prompt, choice: ruleChoice(answer) }))   /* the canonical shape the main provider uses */
      .then(() => {
        const how = decision === 'approved' ? (answer === 'turn' || answer === 'always' ? answer : 'once') : undefined;
        const choice = ruleChoice(answer);
        if (choice !== 'deny' && route.command && ruleCard(route.description)) c.granted = { command: route.command, choice, generation: route.generation, until: Date.now() + GRANT_MS };
        settled(botId, c, messageId, decision, how);
        /* "Always allow": the host keeps the narrowest exception as a draft; once it says it kept one, the receipt says so */
        if (answer === 'always' && deps.keepDraft) deps.keepDraft(gw, route.description).then((id) => { if (id) drafted(botId, c, messageId); }, (e: unknown) => { log.warn('the exception could not be drafted', e); });
      })
      .catch((e: unknown) => { log.error('the answer was not delivered', e); note(botId, c, 'Your answer did not reach ' + botId + ': ' + why(e)); });
  }
  function drafted(botId: string, c: Chat, messageId: string): void {
    const i = c.thread.findIndex((x) => x.id === messageId), m = c.thread[i];
    if (!m || m.kind !== 'approval' || !m.resolved) return;
    c.thread[i] = { ...m, drafted: true };
    deps.emit({ type: 'message-resolved', botId, messageId, resolved: m.resolved, resolvedAt: m.resolvedAt ?? t(), how: m.how, drafted: true });
  }
  function settled(botId: string, c: Chat, messageId: string, decision: 'approved' | 'denied', how?: 'once' | 'turn' | 'always'): void {
    const i = c.thread.findIndex((x) => x.id === messageId);
    const m = c.thread[i];
    if (!m || m.kind !== 'approval' || m.resolved) return;
    const at = t();
    c.thread[i] = { ...m, resolved: decision, resolvedAt: at, ...(how ? { how } : {}) };
    c.approvals.delete(messageId);
    deps.emit({ type: 'message-resolved', botId, messageId, resolved: decision, resolvedAt: at, ...(how ? { how } : {}) });
    if (![...c.approvals.keys()].length) deps.live(botId, c.running ? { state: 'working', activity: '', attention: null } : null);
  }

  /* ───────── the bot's side: events on its link ───────── */
  /* A message another surface said into this conversation (the local API, docs/LOCAL-API.md). The engine sends a window nothing
     for a message that was submitted elsewhere, so the host says it (`connection.said`, before the engine can start the reply) and
     the chat draws it as the owner's own message, with nothing of where it came from. Its reply then arrives as any reply does.
     A conversation that is not open here shows the message when it is opened, as before. */
  function said(botId: string, ev: GatewayEvent): boolean {
    const c = chats.get(botId);
    const gw = ev.session_id ?? '';
    const p = (ev.payload ?? {}) as Record<string, unknown>;
    const stored = str(p['stored_session_id']);
    if (!c || !gw) return false;
    const here = byGw.get(gw) === botId;
    /* the same conversation under another live id (the engine opened it again): follow it, unless a reply is being written */
    if (!here && !(stored && c.stored === stored && !c.running)) return false;
    if (!here) bind(botId, c, gw, stored);
    if (ev.type === 'connection.said_failed') {
      if (!c.running) { deps.emit({ type: 'run', botId, running: false }); deps.live(botId, null); }
      note(botId, c, str(p['reason']) || 'A message to ' + botId + ' was not sent.');
      return true;
    }
    const text = str(p['text']);
    if (!text) return true;
    const m: TextMessage = { kind: 'text', id: nextId('m'), who: 'you', t: t(), text };
    add(botId, c, m);
    deps.emit({ type: 'run', botId, running: true });
    deps.live(botId, { state: 'thinking', activity: '', attention: null });
    return true;
  }

  function onEvent(botId: string, ev: GatewayEvent): boolean {
    if (ev.type === 'connection.said' || ev.type === 'connection.said_failed') return said(botId, ev);
    const mine = ev.session_id ? byGw.get(ev.session_id) : undefined;
    if (mine !== botId) return false;
    const c = chat(botId);
    const p = (ev.payload ?? {}) as Record<string, unknown>;
    if (typeof ev.execution_generation === 'number') c.generation = ev.execution_generation;
    if (ev.type.startsWith('clarify.') && ask.event(botId, ev)) return true;   /* a bot asking for its screen (bot-ask.ts); another clarify is not drawn here */
    /* the reply is running from its first frame; its bubble is drawn with its first words (no empty capsule, QA D7) */
    const start = (): Run => {
      if (c.running) return c.running;
      c.running = { id: null, text: '', said: [] };
      deps.emit({ type: 'run', botId, running: true });
      deps.live(botId, { state: 'thinking', activity: '', attention: null });
      return c.running;
    };
    /** the bubble the words go in: the open one, else a new one at the thread's end */
    const bubble = (r: Run): string => {
      if (r.id) return r.id;
      const m: TextMessage = { kind: 'text', id: nextId('m'), who: botId, t: t(), text: '' };
      r.id = m.id; r.text = '';
      add(botId, c, m, true);
      return m.id;
    };
    /** a tool call or an approval comes next: the open bubble ends where it is, so what follows is drawn after it */
    const cut = (r: Run): void => {
      if (!r.id) return;
      if (r.text.trim()) { r.said.push(r.text); deps.emit({ type: 'message-end', botId, messageId: r.id, text: r.text }); }
      r.id = null; r.text = '';
    };
    const replace = (m: ThreadMessage): void => {
      const i = c.thread.findIndex((x) => x.id === m.id);
      if (i < 0) return;
      c.thread[i] = m;
      deps.emit({ type: 'message-replaced', botId, message: m });
    };
    switch (ev.type) {
      case 'message.start': start(); break;   case 'plugin.boopis.turn.refused': start().refused = str(p['message']); break;
      case 'tool.start': {
        cut(start());
        const name = str(p['name']) || str(p['tool_name']);
        deps.live(botId, { state: 'working', activity: toolWords(name), attention: null });   /* `Bot.activity` is words, not the tool's registry name */
        /* the call's row, as a session draws it (board 11, QA D3): the tool's name, what it was called on */
        const call = str(p['tool_id']);
        const m: ToolMessage = { kind: 'tool', id: nextId('k'), who: botId, t: t(), tool: toolTitle(name), target: str(p['context']), state: 'running', ...(SHELL.has(name) ? { shell: true } : {}), ...(call ? { call } : {}) };
        if (call) c.tools.set(call, m);
        add(botId, c, m);
        break;
      }
      case 'tool.complete': {
        const call = str(p['tool_id']), m = call ? c.tools.get(call) : undefined;
        if (!m) break;
        c.tools.delete(call);
        const name = str(p['name']);
        if (p['is_error'] === true) { replace({ ...m, state: 'failed', why: failedWhy(p) }); break; }
        /* a file it wrote is its card (board 11's CHANGELOG.md), in the row's place */
        const file = FILE_TOOLS.has(name) ? fileOf(p, m.target) : null;
        replace(file ? { kind: 'file', id: m.id, who: m.who, t: m.t, ...file } : { ...m, state: 'done' });
        break;
      }
      case 'plugin.boopis.tool.refused': {
        /* a call that never ran: the engine says nothing of it, the plugin does (QA B1) */
        cut(start());
        const name = str(p['name']);
        const m: ToolMessage = { kind: 'tool', id: nextId('k'), who: botId, t: t(), tool: toolTitle(name), target: str(p['target']), state: 'refused', why: refusalWords(str(p['reason']), str(p['message'])), ...(SHELL.has(name) ? { shell: true } : {}) };
        add(botId, c, m);
        break;
      }
      case 'message.delta': {
        const r = start();
        const d = str(p['text']);
        if (!d) break;
        const id = bubble(r);
        r.text += d;
        deps.live(botId, { state: 'speaking', activity: '', attention: null });
        patch(botId, c, id, r.text);
        deps.emit({ type: 'message-text', botId, messageId: id, text: r.text });
        break;
      }
      case 'message.complete': {
        const r = start();
        const whole = typeof p['text'] === 'string' ? p['text'] : r.text;
        /* the engine's final text can repeat what earlier bubbles of the reply said: only what is new goes in the last one */
        let text = whole;
        for (const said of r.said) { const at = text.indexOf(said.trim()); if (at >= 0 && !text.slice(0, at).trim()) text = text.slice(at + said.trim().length).replace(/^\s+/, ''); }
        if (!r.id && r.said.length && !text.trim()) text = '';   const cut = cutWords(botId, p['warning']) ?? cutWords(botId, whole); if (cut && text.trim() === cut) text = '';   /* the engine's words for a turn it cut short (interrupted.ts) never show */
        const outcome = typeof p['outcome'] === 'string' ? p['outcome'] : 'completed', stopped = outcome !== 'completed' || p['status'] === 'interrupted';
        if (r.refused || (stopped && stoppedWords(botId, whole))) text = r.id ? r.text : '';
        c.running = null; ask.ended(botId);
        for (const [call, m] of c.tools) { c.tools.delete(call); replace({ ...m, state: 'done' }); }   /* a call the engine never closed */
        deps.emit({ type: 'run', botId, running: false });
        deps.live(botId, null);
        if (p['status'] === 'error' && !cut) {
          /* a failed turn: the engine's own sentence never shows (ADR-0031). What the bot said before it failed stays; a reply that
             is only the engine's error text goes, and the failure is said in boopis's words */
          const raw = str(p['error']) || str(p['failure_reason']) || whole;
          const own = text.trim() && text.trim() !== raw.trim() && !text.trim().startsWith('⚠');
          if (own) { const id = r.id ?? bubble(r); patch(botId, c, id, text); deps.emit({ type: 'message-end', botId, messageId: id, text }); }
          else if (r.id) c.thread = c.thread.filter((m) => m.id !== r.id);
          c.thread.push({ kind: 'note', id: nextId('n'), who: 'app', t: t(), text: turnFailedWords(botId, raw, str(p['failure_reason']) || null) });
          deps.emit({ type: 'thread', botId, messages: [...c.thread] });
          deps.changed(botId);
          break;
        }
        if (text.trim() || r.id) {
          const id = r.id ?? bubble(r);
          patch(botId, c, id, text);
          deps.emit({ type: 'message-end', botId, messageId: id, text });
        }
        if (r.refused) note(botId, c, refusedWords(r.refused)); else if (cut) add(botId, c, didNotAnswer(nextId('n'), deps.name?.(botId) ?? botId, c.thread, t())); else if (stopped) note(botId, c, REPLY_STOPPED);
        deps.changed(botId);
        break;
      }
      case 'approval.request': {
        const id = str(p['prompt_id']); if (!id || heldCall(botId, p)) break;   /* the plugin holding a call while the person has the screen: no card (host/live/holds.ts) */
        const command = str(p['command']), what = str(p['description']);
        const mid = 'ap-' + id;
        if (c.thread.some((x) => x.id === mid)) break;
        const gen = typeof p['execution_generation'] === 'number' ? p['execution_generation'] : c.generation;
        const words = cardWords(command, what);
        /* the engine's own card for the call the person just allowed on the rule's card: answered with that answer, not asked again (QA D5) */
        const g = c.granted;
        if (g && !ruleCard(what) && words.command === g.command && gen === g.generation && Date.now() < g.until) {
          c.granted = null;
          void deps.link(botId).then((l) => l.requestRaw('approval.respond', { session_id: ev.session_id, execution_generation: gen, prompt_id: id, choice: g.choice })).catch((e: unknown) => { log.warn('the engine\'s second card was not answered', e); });
          break;
        }
        cut(start());   /* the card comes after what the bot said before it asked (QA D6) */
        c.approvals.set(mid, { prompt: id, generation: gen, description: what, command: words.command });
        /* a rules card carries its rule and its scope (host/live/rules.ts, ADR-0060) */
        const m: ApprovalMessage = { kind: 'approval', id: mid, who: botId, t: t(), data: { id: mid, title: words.title, ...(words.command && words.command !== words.title ? { quote: words.command } : {}), ...(words.meta && words.meta !== words.title ? { meta: words.meta } : {}), from: botId, item: [], ...(ruleCard(what) ?? {}) } };
        add(botId, c, m);
        deps.live(botId, { state: 'needs', activity: '', attention: 'approval' });
        break;
      }
      case 'plugin.boopis.budget.updated': {
        /* the plugin's count of this run against the bot's cap per run (ADR-0050); unknown stays unknown */
        const dollars = (v: unknown): string | null => (typeof v === 'number' && Number.isFinite(v) ? '$' + v.toFixed(2) : null);
        deps.emit({ type: 'spend', botId, spent: dollars(p['spent_usd']), cap: dollars(p['limit_usd']) });
        return true;
      }
      case 'approval.settled': {
        const id = str(p['prompt_id']);
        settled(botId, c, 'ap-' + id, 'approved');   /* settled elsewhere or here; the ledger says who */
        break;
      }
      default: return true;
    }
    return true;
  }
  const patch = (botId: string, c: Chat, id: string, text: string): void => {
    const i = c.thread.findIndex((x) => x.id === id);
    const m = c.thread[i];
    if (m && m.kind === 'text') c.thread[i] = { ...m, text };
    void botId;
  };

  /* ───────── which session is the thread ───────── */
  async function open(botId: string, sessionId: string): Promise<void> {
    const c = chat(botId);
    if (c.running || c.busy) throw new Error('Wait for ' + botId + ' to finish its reply, or stop it, before opening another session.');
    const link = await deps.link(botId);
    const res = await link.requestRaw('session.resume', { session_id: sessionId }) as { session_id: string; stored_session_id?: string | null; messages?: TranscriptMessage[]; info?: { cwd?: unknown } };
    if (typeof res.info?.cwd === 'string' && res.info.cwd) chat(botId).cwd = res.info.cwd;
    bind(botId, c, res.session_id, res.stored_session_id ?? sessionId);
    c.approvals.clear();
    c.thread = threadFrom(res.messages ?? [], botId, 'h' + sessionId.slice(-6) + ':', deps.name?.(botId));
    deps.emit({ type: 'thread', botId, messages: [...c.thread] });
  }
  function fresh(botId: string): void {
    const c = chat(botId);
    if (c.running || c.busy) return;
    if (c.gw) byGw.delete(c.gw);
    c.gw = null; c.stored = null; c.thread = []; c.approvals.clear(); c.tools.clear(); ask.forget(botId);
    deps.emit({ type: 'thread', botId, messages: [] });
  }

  return {
    send, stop, decide, open, fresh, onEvent,
    current: (botId: string): string | null => chats.get(botId)?.stored ?? null,
    thread: (botId: string): readonly ThreadMessage[] => chats.get(botId)?.thread ?? [],
    running: (botId: string): boolean => !!chats.get(botId)?.running,
    /** the folder the bot's session works in, when the engine has said */
    workspace: (botId: string): string | null => chats.get(botId)?.cwd ?? null,
    /* the bot's latest conversation read back after a relaunch (bot-history.ts): a message sent meanwhile waits for it (`hold`); `adopt`
       makes it the open session, before anything said since; `earlier` puts a page before it; `tell` says something; `working` shows a turn */
    hold(botId: string, p: Promise<unknown>): void { const c = chat(botId); c.busy = p; void p.finally(() => { if (c.busy === p) c.busy = null; }); },
    adopt(botId: string, s: { gw: string; stored: string | null; cwd: string | null; generation: number }, messages: ThreadMessage[]): boolean {
      const c = chat(botId); if (c.gw) return false;
      bind(botId, c, s.gw, s.stored); c.cwd = s.cwd ?? c.cwd; c.generation = s.generation; c.thread = [...messages, ...c.thread];
      deps.emit({ type: 'thread', botId, messages: [...c.thread] }); return true;
    },
    earlier(botId: string, messages: ThreadMessage[]): void { const c = chat(botId); c.thread = [...messages, ...c.thread]; deps.emit({ type: 'thread', botId, messages: [...c.thread] }); },
    tell(botId: string, m: ThreadMessage): void { add(botId, chat(botId), m); },
    working(botId: string): void { const c = chat(botId); c.running ??= { id: null, text: '', said: [] }; deps.emit({ type: 'run', botId, running: true }); deps.live(botId, { state: 'thinking', activity: '', attention: null }); },
    /** a bot that went (archived, deleted): nothing of it is kept */
    forget(botId: string): void { const c = chats.get(botId); if (c?.gw) byGw.delete(c.gw); chats.delete(botId); ask.forget(botId); }
  };
}
export type BotChat = ReturnType<typeof createBotChat>;
