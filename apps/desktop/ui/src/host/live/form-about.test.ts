import { expect, it } from 'vitest';
import type { AgentTurn } from '../../data/types';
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
