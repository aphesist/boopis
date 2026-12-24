import { kit } from '@boopis/ui';
import type { FormAbout, Masked, ShownFile } from '../../data/worker';

const OPEN_LINES = 24;
const n = (count: number, one: string): string => count.toLocaleString('en-US') + ' ' + one + (count === 1 ? '' : 's');
const said = (text: string): string => kit.html.systemLine({ text });
const maskedLine = (m: Masked | undefined): string => (m ? said(n(m.chars, 'character') + ' in ' + n(m.lines, 'line') + (m.chars === 1 ? ' is' : ' are') + ' masked as a secret') : '');
const STATE: Readonly<Record<ShownFile['state'], string>> = { added: ', new file', changed: '', deleted: ', deleted' };

export function totals(a: FormAbout): { more: number; add?: number; del?: number } {
  const sum = (key: 'add' | 'del'): number | undefined => (a.files.every((f) => f[key] !== undefined) ? a.files.reduce((t, f) => t + (f[key] ?? 0), 0) : undefined);
  const add = sum('add'), del = sum('del');
  return { more: Math.max(0, a.files.length - 1), ...(add === undefined || del === undefined ? {} : { add, del }) };
}

function oneFile(f: ShownFile, open: boolean): string {
  const lines = f.rows.map(([sign, at, text]) => ({ sign, text, ...(at === null ? {} : { n: at }) }));
  const view = kit.html.diffView({ path: f.path + STATE[f.state], lines, add: f.add, del: f.del, body: 'group', fold: lines.length > 0, open: open && lines.length <= OPEN_LINES, attrs: { 'data-file': f.path } });
  const hidden = f.hidden ? said((f.hidden.lines !== undefined ? n(f.hidden.lines, 'line') : f.hidden.bytes !== undefined ? n(f.hidden.bytes, 'byte') : 'What it holds') + ' not shown') : '';
  return view + hidden + maskedLine(f.masked);
}

export function whatChanges(a: FormAbout | undefined, waiting: boolean): string {
  if (!a) return '';
  if (!a.files.length) return maskedLine(a.masked);
  return kit.html.disclosure({ summary: 'What changes', open: waiting, after: a.files.map((f) => oneFile(f, waiting)).join(''), attrs: { 'data-action': 'change' } });
}
