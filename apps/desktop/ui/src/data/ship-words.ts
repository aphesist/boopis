import type { Step } from './types';

interface ShipFailure { path?: unknown; kind?: unknown }
interface ShipSaid { status?: unknown; reason?: unknown; code?: unknown; wrote_nothing?: unknown; error?: unknown; files?: unknown; paths?: unknown; failures?: unknown }
interface NotWritten { why: string; word: string }

export const NOTHING_WRITTEN = 'nothing written';
const NOT_KNOWN = 'not known';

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
const REASON: Readonly<Record<string, (file: string) => string>> = {
  invalid: () => 'Its edits could not be read.',
  gate_missing: () => 'The project has no gate command.',
  gate_unusable: () => 'The gate command cannot be used.',
  gate_unavailable: () => 'The gate cannot run here.',
  'hx.txn.protected_path': (f) => f + ' is protected.',
  'hx.txn.scope_violation': (f) => f + ' is outside what it may change.',
  'hx.txn.workspace_busy': () => 'Another change was being written.',
  'hx.txn.conflict': (f) => f + ' changed in the meantime.',
  'hx.txn.changed_since': (f) => f + ' changed in the meantime.',
  'hx.txn.limit_exceeded': () => 'The change is too large.'
};
const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);
const pathOf = (v: unknown): string => (typeof v === 'string' ? v : typeof (v as { path?: unknown } | null)?.path === 'string' ? (v as { path: string }).path : '');
const called = (path: string): string => path.split(/[\\/]/).pop() || 'A file';

export function notWritten(p: ShipSaid): NotWritten | null {
  const nothing = p.wrote_nothing === true || p.status === 'aborted_before_write';
  if (!nothing) return p.status === 'unknown' || typeof p.error === 'string' ? { why: 'boopis could not tell whether it was written.', word: NOT_KNOWN } : null;
  const failure = list(p.failures)[0] as ShipFailure | undefined;
  const file = called(pathOf(failure) || pathOf(list(p.files)[0]) || pathOf(list(p.paths)[0]));
  const reason = [p.code, p.reason, p.status].find((x): x is string => typeof x === 'string' && x in REASON);
  const said = (typeof failure?.kind === 'string' ? KIND[failure.kind] : undefined) ?? (reason ? REASON[reason] : undefined);
  return { why: said ? said(file) : 'boopis could not write it.', word: NOTHING_WRITTEN };
}

export const notWrittenStep = (n: NotWritten, meta?: readonly string[]): Step => ({ title: 'ship', mono: true, ...(meta?.length ? { meta } : {}), time: '', kind: 'fail', why: n.why, word: n.word });

export function shipAnswer(text: unknown): NotWritten | null {
  if (typeof text !== 'string' || !text.trimStart().startsWith('{')) return null;
  try { return notWritten(JSON.parse(text) as ShipSaid); } catch { return null; }
}

export interface Unsaved { files: readonly string[]; why?: string | undefined }
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
export function unsavedWords(u: Unsaved): string {
  const n = u.files.length;
  const what = n === 1 ? called(u.files[0] as string) : n ? n + ' files' : 'This change';
  return what + ' cannot be undone: ' + (u.why ? lower(u.why) : 'no checkpoint was made.');
}
