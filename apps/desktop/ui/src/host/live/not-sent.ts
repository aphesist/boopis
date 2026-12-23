import { reasonOf } from '../../core/reason';
import { ENGINE_REFUSED, sentenceFor } from '../errors';

interface Refusal { reason?: unknown; field?: unknown }
export interface NotSent { text: string; action: 'folder' | 'retry' | 'signin' }

function chain(e: unknown): unknown[] {
  const out: unknown[] = [];
  for (let at = e; at && out.length < 8; at = (at as { cause?: unknown }).cause) out.push(at);
  return out;
}
const refusals = (e: unknown): Refusal[] => chain(e).map((x) => (x as { data?: unknown }).data).filter((d): d is Refusal => !!d && typeof d === 'object');

const NOT_ATTACHED: ReadonlySet<unknown> = new Set(['permission_denied', 'not_found']);
export const notAttached = (e: unknown): boolean => refusals(e).some((d) => NOT_ATTACHED.has(d.reason));

const REASONS: Readonly<Record<string, string>> = {
  session_busy: 'This session is still busy.',
  runtime_draining: 'boopis\'s engine is restarting.',
  storage_unavailable: 'boopis could not save the message.',
  permission_denied: 'boopis could not open this session again.',
  not_found: 'boopis could not open this session again.'
};
const FIELDS: Readonly<Record<string, string>> = { model: 'That model can\'t be used here.', provider: 'That model can\'t be used here.' };
const UNSAID = 'What went wrong is in Settings, General, Diagnostics.';

export function notSent(e: unknown): NotSent {
  const said = refusals(e);
  if (said.some((d) => d.field === 'cwd')) return { text: 'Not sent, as that folder could not be opened.', action: 'folder' };
  const known = said.map((d) => FIELDS[String(d.field)] ?? REASONS[String(d.reason)]).find((w) => w);
  if (known) return { text: 'Not sent. ' + known, action: 'retry' };
  const why = reasonOf(e, 'hx.session.send');
  if (/choose a folder|add a folder/i.test(why)) return { text: 'Choose a folder first.', action: 'folder' };
  if (/^add a model/i.test(why)) return { text: 'Not sent, as there is no model yet.', action: 'signin' };
  return { text: 'Not sent. ' + (why === sentenceFor(ENGINE_REFUSED) ? UNSAID : why), action: 'retry' };
}
