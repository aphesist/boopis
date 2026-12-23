import type { TranscriptMessage } from '../../vendor/hermes-shared/gateway-contract.generated';

type Row = Pick<TranscriptMessage, 'role' | 'text' | 'content' | 'display_kind' | 'display_metadata'>;
const TYPED: ReadonlySet<string> = new Set(['steer', 'skill_invocation', 'content_refused']);
const ENGINE: readonly RegExp[] = [
  /^\[(?:System(?: note)?:|SYSTEM\]|SYSTEM NOTICE |Runtime note:|CONTEXT COMPACTION|CONTEXT SUMMARY\]|PRIOR CONTEXT|Planning state preserved|Your active task list was preserved|Model switched to |Note: (?:model was just switched|the session model override|the one-turn model override))/,
  /^\[ASYNC (?:DELEGATION\b|(?:BATCH )?COMPLETE\b)/i,
  /^\[IMPORTANT: (?:Background process |\d+ background |MCP servers have been reloaded|You are running as a scheduled cron job|The user has invoked the |The user launched this |The "[^"]+" skill is auto-loaded|The following skill\(s\) were listed)/,
  /^A background (?:subagent|fan-out of \d+ subagent\(s\)) you dispatched earlier has finished\./,
  /^\[boopis(?: cascade)?[\]:]/
];
const STEER = /^\s*\[OUT-OF-BAND USER MESSAGE[^\]]*\]\s*([\s\S]*?)\s*\[\/OUT-OF-BAND USER MESSAGE\]\s*$/;

export const textOf = (r: Row): string => r.text ?? (typeof r.content === 'string' ? r.content : '');

function withheld(r: Row): string | null {
  const typed = (r.display_metadata as { withheld_prompt?: unknown } | null | undefined)?.withheld_prompt;
  return typeof typed === 'string' ? typed : null;
}

export function typedText(r: Row): string | null {
  if (r.role !== 'user') return null;
  const text = withheld(r) || textOf(r), steer = STEER.exec(text);
  if (steer) return steer[1] ?? '';
  if (r.display_kind) return TYPED.has(r.display_kind) ? text : null;
  const opening = text.trimStart();
  return ENGINE.some((e) => e.test(opening)) ? null : text;
}

export type AnswerIs = 'said' | 'refused' | 'unasked';
export const answerTo = (r: Row): AnswerIs => (withheld(r) === null ? 'said' : typedText(r) === null ? 'unasked' : 'refused');
