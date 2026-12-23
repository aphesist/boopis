/* The provider's half of a session's blanks (ADR-0065): each blank of the plugin drawn in the turn that asked it, kept as a wait in
   the dock, answered with `blank.fill`, and a late answer's one correction sent as the person's own message once the turn ended. */
import type { AgentTurn, BlankData, BlankWait, ConversationEvent, Turn, WaitOutcome } from '../../data/types';
import { blankData, correctionOf, waits } from './blanks';
import type { BlankState } from './session-model';
import { paragraphs } from '../map';

export interface BlankConvo {
  uiId: string; gwId: string | null; turns: Turn[]; attaching?: Promise<void> | null;
  running: { turn: AgentTurn; text: string } | null;
  events: { emit(e: ConversationEvent): void };
}
export interface BlankFlowDeps {
  blanksOf(uiId: string): readonly BlankState[];
  convo(uiId: string): BlankConvo | undefined;
  request(method: string, params: Record<string, unknown>): Promise<unknown>;
  /** a wait for the dock: added, then settled with its answer */ addWait(w: BlankWait, uiId: string): void; settle(id: string, outcome: WaitOutcome): void;
  /** the person's own message in that session */ send(uiId: string, text: string): void;
  warn(what: string, e: unknown): void;
}
export interface BlankFlow {
  sync(uiId: string): void;
  answer(uiId: string, answer: string, blankId?: string): void;
  /** the blank Send answers: the one waiting in this session, when exactly one waits */ sendAnswers(uiId: string): string | null;
  turnEnded(uiId: string): void;
  owns(waitId: string): string | undefined;
}

export function createBlankFlow(d: BlankFlowDeps): BlankFlow {
  const seen = new Map<string, 'open' | 'lapsed' | 'answered'>();
  const route = new Map<string, string>();
  const held = new Map<string, string>();
  /** the turn a blank belongs to: the one running, else the last answer */
  const turnOf = (c: BlankConvo): AgentTurn | undefined => {
    if (c.running) return c.running.turn;
    for (let i = c.turns.length - 1; i >= 0; i--) { const t = c.turns[i]; if (t?.role === 'assistant') return t; }
    return undefined;
  };
  const drawnIn = (c: BlankConvo, id: string): AgentTurn | undefined => c.turns.find((x): x is AgentTurn => x.role === 'assistant' && !!x.blank && (x.blank.id === id || !!x.blank.before?.some((p) => p.id === id)));
  /** the turn's blank `id` (the newest, or one of its earlier ones) replaced by `next` */
  const put = (t: AgentTurn, id: string, next: (was: BlankData) => BlankData): void => {
    const q = t.blank; if (!q) return;
    const before = q.before?.map((p) => (p.id === id ? next(p) : p));
    t.blank = q.id === id ? { ...next(q), ...(before ? { before } : {}) } : { ...q, ...(before ? { before } : {}) };
  };
  function opened(c: BlankConvo, b: BlankState): void {
    const data = blankData(b);
    route.set(b.id, c.uiId);
    d.addWait({ id: b.id, kind: 'blank', who: 'agent', title: data.short, data }, c.uiId);
    const t = turnOf(c);
    /* a second blank in the same turn is drawn in place as the newest; the earlier stay drawn before it, each with its card */
    if (!t || (t.blank && !t.blank.id)) return;
    const r = c.running?.turn === t ? c.running : null;
    /* inline in the running reply: where its text stands now, and what it says next starts a paragraph of its own */
    const at = r && waits(b) ? paragraphs(r.text).join('\n\n').length : undefined;
    if (r && at !== undefined && r.text.trim() && !/\n\s*\n\s*$/.test(r.text)) r.text += '\n\n';
    const was = t.blank, { before = [], ...prior } = was ?? {};
    t.blank = { ...blankData(b, at), ...(was ? { before: [...before, prior as BlankData] } : {}) };
    c.events.emit({ type: 'blank-opened', turnId: t.id, blank: t.blank });
  }
  function sync(uiId: string): void {
    const c = d.convo(uiId);
    if (!c) return;
    for (const b of d.blanksOf(uiId)) {
      const was = seen.get(b.id);
      if (was === undefined && c.attaching && !turnOf(c)) continue;
      if (was === undefined && b.answer === null) { seen.set(b.id, b.lapsed ? 'lapsed' : 'open'); opened(c, b); continue; }
      const t = drawnIn(c, b.id);
      if (b.answer !== null && was !== 'answered') {
        seen.set(b.id, 'answered');
        d.settle(b.id, b.answer);
        const answer = b.answer;
        if (t?.blank) { put(t, b.id, (q) => ({ ...blankData(b, q.at), answer })); emitFor(c, t, b.id, answer); }
      } else if (b.lapsed && was === 'open') {
        seen.set(b.id, 'lapsed');
        if (t?.blank) { put(t, b.id, (q) => blankData(b, q.at)); c.events.emit({ type: 'blank-opened', turnId: t.id, blank: t.blank }); }
      }
    }
  }
  /** the newest blank answered is drawn filled; an earlier one of the turn is drawn again with the turn's blanks */
  function emitFor(c: BlankConvo, t: AgentTurn, id: string, answer: string): void {
    if (t.blank?.id === id) c.events.emit({ type: 'blank-answered', turnId: t.id, answer });
    else if (t.blank) c.events.emit({ type: 'blank-opened', turnId: t.id, blank: t.blank });
  }
  function sendAnswers(uiId: string): string | null {
    const open = d.blanksOf(uiId).filter((b) => waits(b) && seen.get(b.id) === 'open');
    return open.length === 1 && open[0] ? open[0].id : null;
  }
  function answer(uiId: string, text: string, blankId?: string): void {
    const c = d.convo(uiId), list = d.blanksOf(uiId);
    /* the card's own blank, by its id; with none, only the one blank that waits (Send's), never a guess at another */
    const id = blankId ?? sendAnswers(uiId), b = id ? list.find((x) => x.id === id) : undefined;
    if (!b || b.answer !== null || !c?.gwId) return;
    d.request('plugin.boopis.blank.fill', { session_id: c.gwId, blank_id: b.id, answer: text })
      .then((res) => {
        const fix = correctionOf(res);
        if (!fix) return;
        /* the turn that made the guess still runs: the correction waits for its end (the plugin merges answers that come meanwhile) */
        if (fix.held && d.convo(uiId)?.running) held.set(uiId, fix.message); else { held.delete(uiId); d.send(uiId, fix.message); }
      })
      .catch((e: unknown) => { d.warn('the answer was not delivered', e); });
  }
  function turnEnded(uiId: string): void {
    const text = held.get(uiId);
    if (!text) return;
    held.delete(uiId);
    d.send(uiId, text);
  }
  return { sync, answer, sendAnswers, turnEnded, owns: (id) => route.get(id) };
}
