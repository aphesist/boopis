import { cardWords, ruleCard, ruleChoice } from './live/rules';
import type { SessionListRow, TranscriptMessage } from '../vendor/hermes-shared/gateway-contract.generated';
import type { AgentTurn, ApprovalWait, ChildTask, SessionSummary, Step, Turn, UserTurn, WaitOutcome } from '../data/types';
import type { GatewayEvent } from './gateway';
import { EMPTY_BOOK, answeredBy } from './live/attribution';
import type { TurnBook } from './live/attribution';
import { valueOfSlot } from './live/council';
import { stoppedWords } from './live/interrupted';
import { answerTo, textOf, typedText } from './live/stored-rows';
import type { AnswerIs } from './live/stored-rows';
import { gateFail } from './live/gate-output';
import { callOutcome, settled } from '../data/call-outcome';
import { refusalWords } from '../data/tool-words';

const pad = (n: number): string => String(n).padStart(2, '0');
export const clock = (d: Date): string => pad(d.getHours()) + ':' + pad(d.getMinutes());
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function whenLabel(startedSeconds: number | null | undefined, now: Date): string {
  if (startedSeconds == null || !Number.isFinite(startedSeconds)) return '';
  const then = new Date(startedSeconds * 1000);
  const mins = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (mins < 1) return 'now';
  if (mins < 60) return mins + 'm';
  if (mins < 24 * 60 && then.getDate() === now.getDate()) return Math.floor(mins / 60) + 'h';
  const days = Math.floor((startOfDay(now) - startOfDay(then)) / 86_400_000);
  if (days <= 1) return 'yesterday';
  if (days < 7) return DAYS[then.getDay()] ?? '';
  return pad(then.getDate()) + '/' + pad(then.getMonth() + 1);
}
const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function elapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + (s % 60) + 's';
}

const isEngineText = (t: string): boolean => /^@@\w/.test(t) || /^[{[]\s*"/.test(t);
export const UNTITLED = 'Untitled session';
export function sessionTitle(row: Pick<SessionListRow, 'title' | 'preview'>): string {
  for (const t of [row.title, row.preview]) { const w = (t ?? '').trim(); if (w && !isEngineText(w)) return w; }
  return UNTITLED;
}

export function sessionRowToSummary(row: SessionListRow, now: Date): SessionSummary {
  return { id: row.id, project: '', title: sessionTitle(row), when: whenLabel(row.started_at, now) };
}

export function paragraphs(text: string | null | undefined): string[] {
  return (text ?? '').split(/\n{2,}/).map((p) => p.replace(/^\s*\n/, '').trimEnd()).filter((p) => p.trim().length > 0);
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function toolStep(payload: Record<string, unknown> | undefined, time = ''): Step {
  const p = obj(payload);
  const name = str(p['name']) || str(p['tool_name']);
  const context = str(p['context']);
  const meta = context && context !== name ? [context] : [];
  return { title: name, mono: true, ...(meta.length ? { meta } : {}), time };
}

export function failedStep(payload: Record<string, unknown> | undefined): Step {
  const seconds = typeof obj(payload)['duration_s'] === 'number' ? elapsed((obj(payload)['duration_s'] as number) * 1000) : '';
  return { ...toolStep(payload, seconds), kind: 'fail' };
}

export function refusedStep(payload: Record<string, unknown> | undefined): Step {
  const p = obj(payload);
  const target = str(p['target']);
  return { title: str(p['name']) || 'a tool', mono: true, ...(target ? { meta: [target] } : {}), time: '', kind: 'refused', why: refusalWords(str(p['reason']), str(p['message'])) };
}

export function transcriptToTurns(rows: readonly TranscriptMessage[], idPrefix: string, book: TurnBook = EMPTY_BOOK): Turn[] {
  const turns: Turn[] = [];
  let agent: { steps: Step[]; texts: string[]; rowIds: number[]; stopped?: boolean; refused?: string; gate?: AgentTurn['gate'] } | null = null, next: AnswerIs = 'said';
  let userRow: number | null = null;
  const flush = (): void => {
    if (!agent) return;
    const rec = [...(userRow !== null ? [userRow] : []), ...agent.rowIds].map((id) => book.get(id)).find((r) => r !== undefined);
    const id = idPrefix + 't' + turns.length;
    const council = rec?.council;
    const combiner = council?.combiner ? valueOfSlot(council.combiner) : '';
    const a: AgentTurn = {
      id, role: 'assistant', model: council ? combiner : rec ? answeredBy(rec) : '', ...(rec?.ungoverned ? { ungoverned: true } : {}), ...(council ? { ...(council.members.length ? { why: 'Council of ' + council.members.length } : {}), council } : {}),
      ...(rec?.children?.some((c) => c.asked) ? { forms: rec.children.flatMap((c) => c.asked ?? []) } : {}),
      ...(rec?.children ? { children: rec.children.map((c, i): ChildTask => ({ ...c, id: id + ':k' + i })) } : {}),
      time: '', cost: '', stepCount: agent.steps.length, steps: agent.steps, paragraphs: agent.texts.flatMap((t) => paragraphs(t)), bullets: [], status: agent.stopped || agent.refused ? 'stopped' : 'done', ...(agent.refused ? { failed: true, refused: agent.refused } : {}),
      ...(rec?.turnId ? { engineTurn: rec.turnId } : {}), ...(agent.gate ? { gate: agent.gate } : {})
    };
    turns.push(a);
    agent = null;
  };
  const rowOf = (r: TranscriptMessage): number[] => (typeof r.row_id === 'number' ? [r.row_id] : []);
  for (const r of rows) {
    const text = textOf(r);
    if (r.role === 'user') {
      const typed = typedText(r);
      if (typed === null && r.display_kind === 'model_switch') continue;
      flush(); next = answerTo(r);
      userRow = typeof r.row_id === 'number' ? r.row_id : null;
      const u: UserTurn = { id: idPrefix + 't' + turns.length, role: 'user', at: r.timestamp ? clock(new Date(r.timestamp * 1000)) : '', text: typed ?? '' };
      if (typed !== null) turns.push(u);
    } else if (r.role === 'assistant') {
      if (next === 'unasked') continue;
      agent ??= { steps: [], texts: [], rowIds: [] };
      agent.rowIds.push(...rowOf(r));
      if (next === 'refused' && text) agent.refused = text; else if (stoppedWords(idPrefix, text)) agent.stopped = true; else if (text) agent.texts.push(text);
    } else if (r.role === 'tool') {
      agent ??= { steps: [], texts: [], rowIds: [] };
      agent.rowIds.push(...rowOf(r));
      const name = r.name ?? (r as { tool_name?: string }).tool_name, step = toolStep({ name, context: r.context }), outcome = callOutcome(step.title, r.content);
      agent.steps.push(outcome ? settled(step, outcome) : step);
      if (name === 'ship') agent.gate = outcome?.of === 'gate' || outcome?.of === 'undone' ? gateFail(r.content) : outcome ? agent.gate : undefined;
    }
  }
  flush();
  return turns;
}

export function approvalToWait(ev: GatewayEvent): ApprovalWait | null {
  const p = obj(ev.payload);
  const id = str(p['prompt_id']);
  if (!id) return null;
  const why = str(p['description']);
  const w = cardWords(str(p['command']), why);
  const card = ruleCard(why);
  return { id, kind: 'approval', bot: '', who: 'agent', title: w.title, data: { id, title: w.title, quote: w.command, meta: w.meta, from: 'agent', item: [], ...(card ?? {}) } };
}

export function choiceFor(outcome: WaitOutcome): 'once' | 'session' | 'deny' {
  return ruleChoice(outcome);
}

export interface LedgerTotals { tokens: number; trips: number }
export function reduceLedger(totals: LedgerTotals, event: { type?: unknown; payload?: unknown }): LedgerTotals {
  if (event.type !== 'usage.recorded') return totals;
  const p = obj(event.payload);
  const n = (k: string): number => (typeof p[k] === 'number' ? p[k] : 0);
  const tokens = n('input_tokens') + n('output_tokens') + n('cache_read_tokens') + n('cache_write_5m_tokens') + n('cache_write_1h_tokens');
  return { tokens: totals.tokens + tokens, trips: totals.trips + 1 };
}
