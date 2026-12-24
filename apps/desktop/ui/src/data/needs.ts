import type { FormSpec, SessionSummary, Wait } from './types';

export const choiceNames = (f: FormSpec): readonly string[] | null => {
  const props = Object.entries(f.schema.properties ?? {});
  const only = props.length === 1 ? props[0] : undefined;
  const list = only?.[1].enum;
  return only && only[0] === 'choice' && list?.length ? list.map(String) : null;
};
export function formShape(f: FormSpec): 'tool' | 'approval' | 'card' {
  if (f.kind === 'permission' && choiceNames(f)) return 'tool';
  if (f.kind === 'approval' && !Object.keys(f.schema.properties ?? {}).length) return 'approval';
  return 'card';
}
export function needsFrom(waits: readonly Pick<Wait, 'kind' | 'data'>[]): 'approval' | 'question' | null {
  const blocks = (w: Pick<Wait, 'kind' | 'data'>): boolean => w.kind === 'approval' || (w.kind === 'form' && formShape(w.data as FormSpec) !== 'card');
  return waits.some(blocks) ? 'approval' : waits.length ? 'question' : null;
}
export function withNeeds(s: SessionSummary, waits: readonly Wait[], owner: ReadonlyMap<string, string>): SessionSummary {
  const needs = needsFrom(waits.filter((w) => owner.get(w.id) === s.id)), { needs: _was, ...rest } = s;
  return needs ? { ...rest, needs } : rest;
}
