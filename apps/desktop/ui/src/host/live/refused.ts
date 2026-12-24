import type { NewLine, ThreadLine } from '../../data/session-s0';
import type { Turn } from '../../data/types';
import { keepDetail, unlessEngine } from '../errors';

const CODE = 'hx.policy.denied';
const FRONTIER = /^Governed mode runs only on frontier models/, UNTOLD = /boopis could not tell|this session runs [^/\s]+, which/;

export function withheld(row: { display_metadata?: unknown }): string | null {
  const typed = (row.display_metadata as { withheld_prompt?: unknown } | null | undefined)?.withheld_prompt;
  return typeof typed === 'string' ? typed : null;
}

export function refusedLine(said: string, latest = true): Extract<NewLine, { kind: 'failed' }> {
  if (!FRONTIER.test(said)) return { kind: 'failed', text: unlessEngine(CODE, said) };
  keepDetail(CODE, said);
  const untold = UNTOLD.test(said);
  return { kind: 'failed', text: untold ? 'boopis could not tell which model this session runs.' : 'This session\'s model works only with Full access.', ...(latest ? { action: untold ? 'retry' : 'careful' } : {}) };
}

export function refusedWords(said: string): string {
  const line = refusedLine(said, false).text;
  return !FRONTIER.test(said) ? line : UNTOLD.test(said) ? 'boopis could not tell which model this bot runs.' : 'Governed mode needs a frontier model.';
}

export const refusedLines = (turns: readonly Turn[]): ThreadLine[] => turns.flatMap((t, i) => (t.role === 'assistant' && t.refused ? [{ ...refusedLine(t.refused, i === turns.length - 1), id: t.id + ':refused', afterTurn: t.id }] : []));
