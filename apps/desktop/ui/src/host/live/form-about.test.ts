import { expect, it } from 'vitest';
import type { AgentTurn } from '../../data/types';
import { CUT_SHORT, toolRow } from '../../modules/session/turn';
import { transcriptToTurns } from '../map';
import { bookFrom } from './attribution';

const FILE = { path: 'a.py', state: 'changed', rows: [['+', 1, 'new line']], add: 1, del: 0 };
const asked = (ended: string, n: number): unknown => ({ form_id: 'f' + n, title: 'Change a.py?', about: { files: [FILE], whole: true }, ended, at: 1_700_000_000 });

it('a resumed turn shows what its workers asked, how each question ended and what it was about', () => {
  const ends = ['once', 'session', 'ask_declined', 'ask_withdrawn', 'ask_unanswered', 'something new'];
  const book = bookFrom({ turns: [{ model: 'p/m', row_ids: [1, 2], children: [{ model: 'm', goal: 'g', status: 'done', child_session_id: 'c', asked: ends.map(asked) }] }] });
  const turn = transcriptToTurns([{ role: 'user', row_id: 1, text: 'fix it' }, { role: 'assistant', row_id: 2, text: 'Handed over.' }] as never, 's:', book)[1] as AgentTurn;
  expect(turn.forms?.map((f) => [f.id, f.resolved, f.ended?.choice, f.ended?.stopped])).toEqual([
    ['f0', 'submitted', 'once', undefined], ['f1', 'submitted', 'session', undefined], ['f2', 'cancelled', undefined, undefined], ['f3', 'expired', undefined, true], ['f4', 'expired', undefined, undefined]
  ]);
  expect(turn.forms?.[0]).toMatchObject({ file: 'a.py', about: { files: [{ path: 'a.py', rows: [['+', 1, 'new line']] }] }, ended: { when: 1_700_000_000_000 } });
});

it('a question that came back without its lines says so in one sentence, a change and code alike', () => {
  const back = (about: unknown): ReturnType<typeof toolRow> => {
    const book = bookFrom({ turns: [{ model: 'p/m', row_ids: [1, 2], children: [{ model: 'm', goal: 'g', status: 'done', child_session_id: 'c', asked: [{ form_id: 'f', title: 'Run this code?', about, ended: 'once', at: 1_700_000_000 }] }] }] });
    const turn = transcriptToTurns([{ role: 'user', row_id: 1, text: 'fix it' }, { role: 'assistant', row_id: 2, text: 'Handed over.' }] as never, 's:', book)[1] as AgentTurn;
    return toolRow(turn.forms?.[0] as never, '');
  };
  const change = back({ files: [{ path: 'a.py', state: 'added', rows: [], add: 500, del: 0, hidden: { lines: 500 } }], cut: true });
  expect([change.tool, change.why]).toEqual(['a.py', CUT_SHORT]);
  expect(change.after).toContain('500 lines not shown');
  const code = back({ files: [], cut: true, masked: { lines: 1, chars: 40 } });
  expect([code.tool, code.why]).toEqual(['Run this code?', CUT_SHORT]);
  expect(code.after).toContain('40 characters in 1 line are masked');
  expect(back({ files: [FILE], whole: true }).why).toBeUndefined();
});
