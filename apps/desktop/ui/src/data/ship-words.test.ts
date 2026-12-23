import { describe, expect, it } from 'vitest';
import { notWritten, notWrittenStep, shipAnswer, unsavedWords } from './ship-words';
import { workSummary } from './tool-words';
import { stepRows } from '../modules/session/turn';
import { transcriptToTurns } from '../host/map';
import { diffNote, shipLine } from '../host/live/map-details';

const ABORTED = { ship_id: null, status: 'aborted_before_write', reason: 'aborted_before_write', files: [{ path: 'src/calc.py' }], failures: [{ path: 'src/calc.py', kind: 'ambiguous' }] };

describe('a ship that wrote nothing', () => {
  it('says why in words, never the state\'s name', () => {
    expect(notWritten(ABORTED)).toEqual({ why: 'The text to replace is in calc.py more than once.', word: 'nothing written' });
    expect(notWritten({ status: 'aborted_before_write', reason: 'hx.txn.protected_path', files: [{ path: 'tests/test_a.py' }] })?.why).toBe('test_a.py is protected.');
    expect(notWritten({ status: 'aborted_before_write', reason: 'something_new' })?.why).toBe('boopis could not write it.');
    expect(shipLine(ABORTED)).toEqual(['$ ship src/calc.py', ' nothing written. The text to replace is in calc.py more than once.']);
  });
  it('an outcome nobody knows is said as not known; a kept or restored ship is neither', () => {
    expect(notWritten({ status: 'unknown', reason: 'hx.process.timeout' })?.word).toBe('not known');
    expect(notWritten({ status: 'shipped' })).toBeNull();
    expect(notWritten({ status: 'restored' })).toBeNull();
  });
  it('is one row with its reason, and the work line counts it apart', () => {
    const not = notWritten(ABORTED);
    if (!not) throw new Error('it wrote nothing');
    const steps = [{ title: 'pack', mono: true, time: '' }, { title: 'ship', mono: true, time: '' }, notWrittenStep(not)];
    expect(stepRows({ steps, status: 'done' }).map((r) => [r.text, r.word])).toEqual([['Using pack', undefined], ['Shipping its change. The text to replace is in calc.py more than once.', 'nothing written']]);
    expect(workSummary(steps)).toBe('1 step, 1 change not written');
    expect(workSummary(steps.slice(1))).toBe('1 change not written');
  });
  it('is read back from the stored answer after a relaunch', () => {
    const content = JSON.stringify({ status: 'aborted_before_write', wrote_nothing: true, failures: [{ edit: 0, path: 'calc.py', kind: 'not_found' }] });
    const turns = transcriptToTurns([{ role: 'user', text: 'go' }, { role: 'tool', name: 'ship', content }, { role: 'assistant', text: 'done' }], 'x');
    const turn = turns[1];
    expect(turn?.role === 'assistant' && turn.steps.map((s) => s.why)).toEqual([undefined, 'calc.py does not exist.']);
    expect(shipAnswer(JSON.stringify({ status: 'shipped' }))).toBeNull();
    expect(shipAnswer('{broken')).toBeNull();
  });
});

describe('a change without a checkpoint', () => {
  it('names the file or counts them, with the reason where it is known', () => {
    expect(unsavedWords({ files: ['src/calc.py'], why: 'This folder is not a git repository.' })).toBe('calc.py cannot be undone: this folder is not a git repository.');
    expect(unsavedWords({ files: ['a', 'b'] })).toBe('2 files cannot be undone: no checkpoint was made.');
  });
  it('the diff says what changed without one, and that everything was undone', () => {
    expect(diffNote({ files: [], unsaved: ['a', 'b'] })).toBe('2 files changed without a checkpoint.');
    expect(diffNote({ files: [], head: 'c' })).toBe('The files are as they were before this session.');
    expect(diffNote({ files: [] })).toBe('');
  });
});
