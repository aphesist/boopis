import type { FormSpec } from '../../data/types';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function aboutOf(raw: unknown): Pick<FormSpec, 'file' | 'diff' | 'code' | 'about'> {
  const a = obj(raw), files = Array.isArray(a['files']) ? a['files'].map(obj) : [], path = str(files[0]?.['path']), cut = a['cut'] === true;
  if (typeof a['code'] === 'string') return { code: a['code'], about: { more: 0, cut } };
  if (!path) return {};
  const total = (key: string): number | undefined => (files.every((f) => typeof f[key] === 'number') ? files.reduce((n, f) => n + Number(f[key]), 0) : undefined);
  const more = Math.max(0, (typeof a['total'] === 'number' ? a['total'] : files.length) - 1), add = more < files.length ? total('add') : undefined, del = more < files.length ? total('del') : undefined;
  return { file: path, diff: str(a['diff']), about: { more, cut, ...(add === undefined ? {} : { add }), ...(del === undefined ? {} : { del }) } };
}
