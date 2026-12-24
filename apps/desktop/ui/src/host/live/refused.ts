import type { NewLine, ThreadLine } from '../../data/session-s0';
import type { ConversationEvent, Turn } from '../../data/types';
import { keepDetail, unlessEngine } from '../errors';

const CODE = 'hx.policy.denied';
const FRONTIER = /^Governed mode runs only on frontier models/, UNTOLD = /boopis could not tell|this session runs [^/\s]+, which/;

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

interface Dropping { turns: Turn[]; running: { turn: { id: string } } | null; dropping: boolean; events: { emit(e: ConversationEvent): void } }
export function dropTurn(c: Dropping): void {
  const gone = c.running?.turn.id;
  c.dropping = true;
  if (!gone) return;
  c.turns = c.turns.filter((t) => t.id !== gone);
  c.running = null;
  c.events.emit({ type: 'reset' });
}
