import { NOTHING_WRITTEN, refusalWords } from './tool-words';
import type { Step } from './types';

type OutcomeKind = 'refused' | 'abandoned' | 'gate' | 'undone' | 'unknown';
export interface CallOutcome { of: OutcomeKind; code: string; why: string }
type Said = Readonly<Record<string, unknown>>;

const WORD: Readonly<Record<Exclude<OutcomeKind, 'refused'>, string>> = { abandoned: NOTHING_WRITTEN, gate: 'gate failed', undone: 'not kept', unknown: 'not known' };
const KIND: Readonly<Record<string, (file: string) => string>> = {
  no_match: (f) => 'The text to replace is not in ' + f + '.',
  ambiguous: (f) => 'The text to replace is in ' + f + ' more than once.',
  not_found: (f) => f + ' does not exist.',
  already_exists: (f) => f + ' already exists.',
  not_utf8: (f) => f + ' is not a text file.',
  invalid_diff: () => 'Its edits could not be read.',
  unsupported: () => 'Its edits could not be read.',
  path_unsafe: (f) => f + ' is outside the project.',
  is_directory: (f) => f + ' is a folder.',
  not_regular: (f) => f + ' is not a regular file.',
  unreadable: (f) => f + ' could not be read.',
  too_large: (f) => f + ' is too large.'
};
const CODE: Readonly<Record<string, (file: string) => string>> = {
  invalid: () => 'Its edits could not be read.',
  gate_unusable: () => 'The gate command cannot be used.',
  gate_unavailable: () => 'The gate cannot run here.',
  'hx.txn.protected_path': (f) => f + ' is protected.',
  'hx.txn.scope_violation': (f) => f + ' is outside what it may change.',
  'hx.txn.workspace_busy': () => 'Another change was being written.',
  'hx.txn.conflict': (f) => f + ' changed in the meantime.',
  'hx.txn.changed_since': (f) => f + ' changed in the meantime.',
  'hx.txn.limit_exceeded': () => 'The change is too large.'
};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : undefined);
const pathOf = (v: unknown): string => str(v) || str((v as { path?: unknown } | null | undefined)?.path);
const called = (path: string): string => path.split(/[\\/]/).pop() || 'A file';

export function saidBy(answer: unknown): Said | null {
  if (answer && typeof answer === 'object') return answer as Said;
  if (typeof answer !== 'string' || !answer.trimStart().startsWith('{')) return null;
  try { return JSON.parse(answer) as Said; } catch { return null; }
}

export function callOutcome(tool: string, answer: unknown): CallOutcome | null {
  const p = saidBy(answer);
  if (!p) return null;
  const status = str(p['status']), code = str(p['code']) || (/^[\w.]+$/.test(str(p['reason'])) ? str(p['reason']) : status);
  const file = called(pathOf(first(p['failures'])) || pathOf(first(p['files'])) || pathOf(first(p['paths'])));
  const known = CODE[code]?.(file);
  if (status === 'refused') return { of: 'refused', code, why: known ?? refusalWords(code, str(p['reason'])) };
  if (tool !== 'ship') return null;
  if (status === 'blocked') return { of: 'refused', code, why: known ?? refusalWords(code) };
  if (status === 'restored') return { of: p['gate'] ? 'gate' : 'undone', code, why: 'Every file was put back.' };
  if (p['wrote_nothing'] === true || status === 'aborted_before_write') {
    return { of: 'abandoned', code, why: KIND[str((first(p['failures']) as Said | undefined)?.['kind'])]?.(file) ?? known ?? 'boopis could not write it.' };
  }
  if (typeof p['error'] === 'string' && !p['code']) return { of: 'refused', code: '', why: refusalWords('', p['error']) };
  return status === 'unknown' || typeof p['error'] === 'string' ? { of: 'unknown', code, why: 'boopis could not tell whether it was written.' } : null;
}

export const outcomeWord = (o: CallOutcome): string => (o.of === 'refused' ? 'refused' : WORD[o.of]);
export const settled = (step: Step, o: CallOutcome): Step => ({ ...step, time: '', why: o.why, ...(o.of === 'refused' ? { kind: 'refused' as const } : { kind: 'fail' as const, word: WORD[o.of] }) });
