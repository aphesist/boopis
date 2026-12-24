import type { TranscriptMessage } from '../../vendor/hermes-shared/gateway-contract.generated';

type Row = Pick<TranscriptMessage, 'role' | 'text' | 'content' | 'display_kind' | 'display_metadata'>;
const TYPED: ReadonlySet<string> = new Set(['steer', 'skill_invocation', 'content_refused']);
const STEER = /^\s*\[OUT-OF-BAND USER MESSAGE[^\]]*\]\s*([\s\S]*?)\s*\[\/OUT-OF-BAND USER MESSAGE\]\s*$/;

export const textOf = (r: Row): string => r.text ?? (typeof r.content === 'string' ? r.content : '');

function withheld(r: Row): string | null {
  const typed = (r.display_metadata as { withheld_prompt?: unknown } | null | undefined)?.withheld_prompt;
  return typeof typed === 'string' ? typed : null;
}

export function typedText(r: Row): string | null {
  if (r.role !== 'user' || (r.display_kind && !TYPED.has(r.display_kind))) return null;
  const text = withheld(r) || textOf(r);
  return r.display_kind === 'steer' ? STEER.exec(text)?.[1] ?? text : text;
}

export type AnswerIs = 'said' | 'refused' | 'unasked';
export const answerTo = (r: Row): AnswerIs => (withheld(r) === null ? 'said' : typedText(r) === null ? 'unasked' : 'refused');
