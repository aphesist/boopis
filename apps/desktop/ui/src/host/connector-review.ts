import type { FieldSchema, FormSpec } from '../data';
import type { FormReview } from '../data/form-review';
import { keyStoreLine } from './key-store';

type Rows = ReadonlyArray<readonly [string, string?]>;
const PLACED = ['Command', 'Arguments', 'Restart', 'Version', 'Checked', 'Licence'];
const LABELS: Readonly<Record<string, string>> = { Checked: 'Checked by boopis' };

function reviewOfRows(rows: Rows, o: { pinned?: string | null | undefined; diff?: string | undefined }): FormReview {
  const at = (label: string): string => rows.find(([l]) => l === label)?.[1] ?? '';
  const some = (...labels: string[]): Rows => labels.flatMap((l) => (at(l) ? [[LABELS[l] ?? l, at(l)] as const] : []));
  const args = at('Arguments'), command = at('Command');
  return {
    first: some('Restart'),
    allows: rows.filter(([l]) => !PLACED.includes(l)),
    runs: command ? [{ what: 'On this computer, as you', command: command + (args && args !== 'none' ? ' ' + args : '') }] : [],
    checked: some('Version', 'Checked', 'Licence'),
    details: [...(o.pinned && o.pinned !== at('Version') ? [['Pinned to', o.pinned] as const] : []), ...(o.diff ? o.diff.split('\n').filter((l) => /^[+-]/.test(l)).map((l) => [(l.startsWith('+') ? 'Sets ' : 'Removes ') + l.slice(1).trim()] as const) : [])],
    files: []
  };
}
const keysSay = (properties: Readonly<Record<string, FieldSchema>>): Record<string, FieldSchema> =>
  Object.fromEntries(Object.entries(properties).map(([k, p]) => [k, p['x-secret'] ? { ...p, description: keyStoreLine() || 'Kept on this computer.' } : p]));

export function asReview(spec: FormSpec, rows: Rows, pinned: string | null | undefined): FormSpec {
  const { diff, ...rest } = spec;
  return { ...rest, ...(rest.schema?.properties ? { schema: { ...rest.schema, properties: keysSay(rest.schema.properties) } } : {}), review: reviewOfRows(rows, { pinned, diff }) };
}
