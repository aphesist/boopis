/* A row's Needs you (`SessionSummary.needs`): 'approval' for what blocks the turn (gateway approval, hold-to-approve, "Hold to allow once"),
   Needs you even while running (sections.ts); 'question' for the rest (blank, mod ask, clarify, credential), Working while running (types.ts). */
import type { FormSpec, SessionSummary, Wait } from './types';

/** the choices of a form that is one `choice` field (a permission's grants), else null */
export const choiceNames = (f: FormSpec): readonly string[] | null => {
  const props = Object.entries(f.schema.properties ?? {});
  const only = props.length === 1 ? props[0] : undefined;
  const list = only?.[1].enum;
  return only && only[0] === 'choice' && list?.length ? list.map(String) : null;
};
/** how a form is drawn: on a tool row (a change or a command asking to run), as an approval (an AskCard with its hold), or as a form card */
export function formShape(f: FormSpec): 'tool' | 'approval' | 'card' {
  if (f.kind === 'permission' && choiceNames(f)) return 'tool';
  if (f.kind === 'approval' && !Object.keys(f.schema.properties ?? {}).length) return 'approval';
  return 'card';
}
/** the one function the live provider and the mock make a row's Needs you with */
export function needsFrom(waits: readonly Pick<Wait, 'kind' | 'data'>[]): 'approval' | 'question' | null {
  const blocks = (w: Pick<Wait, 'kind' | 'data'>): boolean => w.kind === 'approval' || (w.kind === 'form' && formShape(w.data as FormSpec) !== 'card');
  return waits.some(blocks) ? 'approval' : waits.length ? 'question' : null;
}
/** a row with its Needs you as its owned waits make it (the mock's list; the live provider keeps its own rows) */
export function withNeeds(s: SessionSummary, waits: readonly Wait[], owner: ReadonlyMap<string, string>): SessionSummary {
  const needs = needsFrom(waits.filter((w) => owner.get(w.id) === s.id)), { needs: _was, ...rest } = s;
  return needs ? { ...rest, needs } : rest;
}
