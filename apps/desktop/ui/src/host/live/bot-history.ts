/* A bot's chat is one conversation across launches (the engine's own calls, nothing patched): its latest conversation (`session.list`, by
   last activity) is opened again (`session.resume`) and read newest page first (`session.transcript`), the next message continuing it. */
import { logger } from '../../core/log';
import type { BotSessions } from '../../data/provider';
import type { NoteMessage, ThreadMessage } from '../../data/types';
import type { TranscriptMessage } from '../../vendor/hermes-shared/gateway-contract.generated';
import type { GatewayClient } from '../gateway';
import { clock } from '../map';
import type { BotChat } from './bot-chat';
import { cutWords, didNotAnswer } from './interrupted';

const log = logger('bot-history');
/** the messages of one page: the newest this many rows of the session, and as many again for each page before */
const PAGE_ROWS = 60;

/** a stored transcript as a thread: the user's messages and the bot's own words (a turn the engine cut short is the line that says the
    bot did not get to answer, interrupted.ts); the tool rows between are not thread */
export function threadFrom(rows: readonly TranscriptMessage[], botId: string, prefix: string, name = botId): ThreadMessage[] {
  const out: ThreadMessage[] = [];
  for (const r of rows) {
    if (r.role !== 'user' && r.role !== 'assistant') continue;
    if (r.display_kind === 'hidden') continue;
    const text = (r.text ?? (typeof r.content === 'string' ? r.content : '') ?? '').trim();
    if (!text) continue;
    const t = r.timestamp ? clock(new Date(r.timestamp * 1000)) : '';
    if (r.role === 'assistant' && cutWords(botId, text)) { out.push(didNotAnswer(prefix + out.length, name, out, t)); continue; }
    out.push({ kind: 'text', id: prefix + out.length, who: r.role === 'user' ? 'you' : botId, t, text });
  }
  return out;
}

interface Resumed { session_id: string; stored_session_id?: string | null; messages?: TranscriptMessage[]; running?: boolean | null; execution_generation?: number | null; pending?: unknown[] | null; info?: { cwd?: unknown } }
interface Page { rows?: (TranscriptMessage & { row_kind?: string })[]; next_cursor?: string | null }
interface HistoryDeps { link(botId: string): Promise<GatewayClient>; /** the bot's name, as the person sees it */ name(botId: string): string }

/** the read-back of each bot's latest conversation, once a run; `latest` and `older` are the source's (`BotSessions`) */
export function botHistory(chat: BotChat, deps: HistoryDeps): Pick<BotSessions, 'latest' | 'older'> {
  const asked = new Map<string, Promise<void>>(), cursors = new Map<string, { gw: string; cursor: string }>();
  let pages = 0;
  const note = (botId: string, text: string, again?: string): void => {
    const m: NoteMessage = { kind: 'note', id: 'hn' + (++pages).toString(36), who: 'app', t: '', text, ...(again ? { again } : {}) };
    chat.tell(botId, m);
  };
  async function read(botId: string): Promise<void> {
    const link = await deps.link(botId);
    const listed = await link.request('session.list', { limit: 8, include_hidden: false }) as { sessions?: { id?: string; source?: string | null }[] };
    const sid = listed.sessions?.find((x) => x.source !== 'cron')?.id;   /* the latest conversation, not a routine's run */
    if (!sid) return;   /* it has not talked yet: its chat starts empty, and the first message begins its first session */
    let res = await link.requestRaw('session.resume', { session_id: sid, omit_messages: true }) as Resumed;
    let messages: ThreadMessage[], cursor: string | null = null;
    const prefix = 'h' + sid.slice(-6) + ':' + (++pages).toString(36) + ':';
    try {
      const page = await link.requestRaw('session.transcript', { session_id: res.session_id, order: 'latest', limit: PAGE_ROWS }) as Page;
      messages = threadFrom((page.rows ?? []).filter((r) => (r.row_kind ?? 'message') === 'message'), botId, prefix, deps.name(botId));
      cursor = page.next_cursor ?? null;
    } catch (e) {   /* an engine without pages: the session is read whole, every message at once */
      log.warn('the transcript was not read in pages; the session is read whole', e);
      res = await link.requestRaw('session.resume', { session_id: sid }) as Resumed;
      messages = threadFrom(res.messages ?? [], botId, prefix, deps.name(botId));
    }
    const cwd = typeof res.info?.cwd === 'string' && res.info.cwd ? res.info.cwd : null;
    if (!chat.adopt(botId, { gw: res.session_id, stored: res.stored_session_id ?? sid, cwd, generation: res.execution_generation ?? 0 }, messages)) return;
    if (cursor) cursors.set(botId, { gw: res.session_id, cursor });
    const last = messages[messages.length - 1];
    /* a turn the engine still runs is shown working and its reply arrives here; a message left with no reply says so, and can be asked again */
    if (res.running || res.pending?.length) chat.working(botId);
    else if (last?.who === 'you' && last.kind === 'text') note(botId, deps.name(botId) + ' did not get to answer this.', last.text);
  }
  return {
    latest(botId) {
      let p = asked.get(botId);
      if (!p) {
        p = read(botId).catch((e: unknown) => { log.warn('the latest conversation with ' + botId + ' was not read', e); note(botId, 'Your earlier conversation with ' + deps.name(botId) + ' could not be read.'); });
        asked.set(botId, p);
        chat.hold(botId, p);   /* a message sent meanwhile waits for it, and continues that session */
      }
      return p;
    },
    async older(botId) {
      const at = cursors.get(botId);
      if (!at || chat.current(botId) === null) return false;
      const link = await deps.link(botId);
      const page = await link.requestRaw('session.transcript', { session_id: at.gw, order: 'latest', limit: PAGE_ROWS, cursor: at.cursor }) as Page;
      const messages = threadFrom((page.rows ?? []).filter((r) => (r.row_kind ?? 'message') === 'message'), botId, 'h' + at.gw.slice(-6) + ':' + (++pages).toString(36) + ':', deps.name(botId));
      if (page.next_cursor) cursors.set(botId, { gw: at.gw, cursor: page.next_cursor }); else cursors.delete(botId);
      if (messages.length) chat.earlier(botId, messages);
      return messages.length > 0;
    }
  };
}
