/* Blanks: a session's questions (`blank.opened`), which wait inline until their deadline, then lapse to the agent's guess; answered
   with `blank.fill`. Pure helpers; the provider owns the conversation and the waits (blank-flow.ts). */
import type { BlankData } from '../../data/types';
import type { BlankState } from './session-model';

/** the short form of the question the popover shows under the sentence it came from */
export function shortOf(question: string): string {
  const q = question.trim().replace(/\s+/g, ' ');
  if (q.length <= 48) return q;
  const cut = q.slice(0, 48), at = cut.lastIndexOf(' ');
  return (at > 20 ? cut.slice(0, at) : cut) + '…';
}
/** whether a blank still waits for an answer inside its turn (it has a deadline, and it has neither an answer nor lapsed) */
export const waits = (b: BlankState): boolean => b.answer === null && !b.lapsed && b.deadline !== null;
export function blankData(b: BlankState, at?: number): BlankData {
  return {
    id: b.id, question: b.question, short: shortOf(b.question), options: b.options, free: ['You answered', '.'],
    ...(b.answer !== null ? { answer: b.answer } : {}), ...(b.lapsed && b.guess ? { guess: b.guess } : {}),
    ...(waits(b) && b.deadline ? { deadline: b.deadline } : {}), ...(at !== undefined ? { at } : {})
  };
}
/** the blank waiting for an answer: the oldest not yet filled */
export const openBlank = (blanks: readonly BlankState[]): BlankState | undefined => blanks.find((b) => b.answer === null);

/** the blanks a session's ledger records, in order: opened, then filled or lapsed (for a window that draws the session again) */
export function blanksFromLedger(events: readonly { type: string; payload: Record<string, unknown> }[]): BlankState[] {
  const out: BlankState[] = [];
  const text = (v: unknown): string => (typeof v === 'string' ? v : '');
  for (const e of events) {
    const p = e.payload, id = text(p['blank_id']);
    if (!id) continue;
    if (e.type === 'blank.opened') {
      out.push({ id, question: text(p['question']), options: Array.isArray(p['options']) ? (p['options'] as string[]) : [], blocks: Array.isArray(p['blocks']) ? (p['blocks'] as string[]) : [], answer: null, lapsed: false, guess: text(p['guess']), deadline: text(p['deadline']) || null });
    } else if (e.type === 'blank.filled') { const b = out.find((x) => x.id === id); if (b) b.answer = text(p['answer']); }
    else if (e.type === 'blank.lapsed') { const b = out.find((x) => x.id === id); if (b) b.lapsed = true; }
  }
  return out;
}
/** a correction to send: `blank.fill` returned its text (a late answer different from the guess) */
export function correctionOf(res: unknown): { message: string; held: boolean } | null {
  const r = (res ?? {}) as { delivered?: unknown; message?: unknown; held?: unknown };
  return r.delivered === 'message' && typeof r.message === 'string' && r.message ? { message: r.message, held: r.held === true } : null;
}
