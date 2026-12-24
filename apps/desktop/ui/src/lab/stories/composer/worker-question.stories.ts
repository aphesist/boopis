import { kit } from '@boopis/ui';
import { fill, stage } from '../../story';
import type { Story } from '../../types';
import { UNBROKEN } from '../../fixtures';
import { aboutOf } from '../../../host/live/form-about';
import { toolRow } from '../../../modules/session/turn';
import type { AskState } from '../../../modules/session/turn';
import type { FormSpec } from '../../../data';
import { asked, reply, sessionThread } from './_thread';

const W = 720, MODEL = 'claude-opus-5-5';
type Row = readonly [sign: string, n: number | null, text: string];
const file = (path: string, state: string, rows: readonly Row[]): Record<string, unknown> => ({ path, state, rows, add: rows.filter((r) => r[0] === '+').length, del: rows.filter((r) => r[0] === '-').length });
const INVOICE = file('src/billing/invoice.ts', 'changed', [
  [' ', 86, 'export function prorate(cents: number, days: number): number {'],
  ['-', 87, '  return Math.round(cents / 30) * days;'],
  ['+', 87, '  return Math.round((cents * days) / 30);'],
  [' ', 88, '}']
]);
const NOTE = file('docs/rounding.md', 'added', [['+', 1, '# Rounding'], ['+', 2, ''], ['+', 3, 'Multiply first, divide last.']]);
const TABLE = file('src/billing/rates.ts', 'added', Array.from({ length: 400 }, (_, i): Row => ['+', i + 1, 'export const RATE_' + String(i).padStart(3, '0') + ' = ' + i * 25 + ';']));

const question = (...files: readonly Record<string, unknown>[]): FormSpec => ({
  id: 'worker-question', kind: 'permission', title: files.length > 1 ? 'Change ' + String(files[0]?.['path']) + ' and ' + (files.length - 1) + ' more files?' : 'Change ' + String(files[0]?.['path']) + '?',
  schema: { type: 'object', properties: { choice: { type: 'string', enum: ['once', 'session'] } }, required: ['choice'] }, ...aboutOf({ files, whole: true })
});
const thread = (f: FormSpec, st?: AskState): HTMLElement => sessionThread(asked('Fix the rounding in the invoices.'), reply('I handed it to a worker. The outcome will arrive here.', 'claude-sonnet-5-5'), kit.toolRow(toolRow(f, MODEL, st)));
const press = (root: HTMLElement, sel: string): void => { root.querySelector<HTMLElement>(sel)?.click(); };
const openChange = async (root: HTMLElement, wait: (ms: number) => Promise<void>): Promise<void> => { press(root, '[data-action="change"] .k7-disc__sum'); press(root, '[data-file] .k7-diff__head'); await wait(400); };
const NO_ANSWER: AskState = { status: 'expired', at: '09:48' }, STOPPED: AskState = { status: 'expired', at: '09:44', stopped: true };

export default [
  {
    id: 'composer/worker-question', title: 'A worker asks before it changes files', area: 'composer', kind: 'component', covers: ['surface:worker-question'],
    states: {
      'one file': stage(['typical'], ({ root }) => { fill(root, thread(question(INVOICE))); }, { width: W }),
      'several files, a long one folded': stage(['many'], ({ root }) => { fill(root, thread(question(INVOICE, NOTE, TABLE))); }, { width: W }),
      'several files, allowed once': stage(['success'], ({ root }) => { fill(root, thread(question(INVOICE, NOTE, TABLE), { status: 'submitted', choice: 'once', at: '09:43' })); }, { width: W }),
      stopped: stage(['expired'], ({ root }) => { fill(root, thread(question(INVOICE), STOPPED)); }, { width: W }),
      'stopped, its change open': stage(['expired', 'open'], async ({ root, wait }) => { fill(root, thread(question(INVOICE), STOPPED)); await openChange(root, wait); }, { width: W }),
      'no answer': stage(['expired'], ({ root }) => { fill(root, thread(question(INVOICE), NO_ANSWER)); }, { width: W }),
      'no answer, its change open': stage(['expired', 'open'], async ({ root, wait }) => { fill(root, thread(question(INVOICE), NO_ANSWER)); await openChange(root, wait); }, { width: W }),
      'after a relaunch, too long to show again': stage(['expired', 'many'], ({ root }) => { fill(root, thread({ ...question(INVOICE), ...aboutOf({ files: [{ ...TABLE, rows: [], hidden: { lines: 400 } }], cut: true }) }, { status: 'submitted', choice: 'once', at: '09:43' })); }, { width: W }),
      long: stage(['long'], ({ root }) => { fill(root, thread(question(file('src/' + UNBROKEN + '.ts', 'changed', [['-', 1, UNBROKEN], ['+', 1, UNBROKEN + UNBROKEN]]), NOTE, INVOICE))); }, { width: 420 })
    }
  }
] satisfies Story[];
