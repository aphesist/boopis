import type { FormSpec } from '../../data/types';
import type { Masked, ShownFile, ShownRow } from '../../data/worker';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const masks = (v: unknown): { masked?: Masked } => { const m = obj(v), lines = count(m['lines']), chars = count(m['chars']); return lines ? { masked: { lines, chars: chars ?? 0 } } : {}; };

function rowOf(v: unknown): ShownRow {
  const [sign, n, text] = list(v);
  return [sign === '+' || sign === '-' ? sign : ' ', count(n) ?? null, typeof text === 'string' ? text : ''];
}

function fileOf(v: unknown): ShownFile {
  const f = obj(v), add = count(f['add']), del = count(f['del']), lines = count(obj(f['hidden'])['lines']), bytes = count(obj(f['hidden'])['bytes']);
  return {
    path: typeof f['path'] === 'string' ? f['path'] : '?', state: f['state'] === 'added' || f['state'] === 'deleted' ? f['state'] : 'changed', rows: list(f['rows']).map(rowOf),
    ...(add === undefined ? {} : { add }), ...(del === undefined ? {} : { del }), ...(f['hidden'] ? { hidden: { ...(lines === undefined ? {} : { lines }), ...(bytes === undefined ? {} : { bytes }) } } : {}), ...masks(f['masked'])
  };
}

const ENDED: Readonly<Record<string, Pick<FormSpec, 'resolved' | 'ended'>>> = {
  once: { resolved: 'submitted', ended: { choice: 'once' } }, session: { resolved: 'submitted', ended: { choice: 'session' } },
  ask_declined: { resolved: 'cancelled' }, ask_withdrawn: { resolved: 'expired', ended: { stopped: true } }, ask_unanswered: { resolved: 'expired' }
};
export function askedFrom(raw: unknown): FormSpec[] {
  return list(raw).map(obj).flatMap((q) => {
    const how = ENDED[String(q['ended'])], at = count(q['at']);
    if (!how || typeof q['form_id'] !== 'string') return [];
    return [{ id: q['form_id'], kind: 'permission', title: typeof q['title'] === 'string' ? q['title'] : '', schema: { properties: { choice: { type: 'string', enum: ['once'] } } }, about: { files: [] }, ...aboutOf(q['about']), ...how, ended: { ...how.ended, ...(at ? { when: at * 1000 } : {}) } }];
  });
}

export function aboutOf(raw: unknown): Pick<FormSpec, 'file' | 'code' | 'about'> {
  const a = obj(raw), files = list(a['files']).map(fileOf), first = files[0], cut = a['cut'] === true ? { cut: true } : {};
  if (typeof a['code'] === 'string') return { code: a['code'], about: { files: [], ...masks(a['masked']) } };
  if (!first) return a['cut'] === true ? { about: { files, ...cut, ...masks(a['masked']) } } : {};
  return { file: first.path, about: { files, ...cut } };
}
