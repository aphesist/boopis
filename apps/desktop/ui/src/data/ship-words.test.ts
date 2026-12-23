import { describe, expect, it } from 'vitest';
import { unsavedWords } from './ship-words';
import { diffNote, shipLine } from '../host/live/map-details';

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

describe('the console\'s line for a ship', () => {
  it('says what became of it in words, never the state\'s name', () => {
    expect(shipLine({ ship_id: null, status: 'aborted_before_write', reason: 'aborted_before_write', files: [{ path: 'src/calc.py' }], failures: [{ path: 'src/calc.py', kind: 'ambiguous' }] })).toEqual(['$ ship src/calc.py', ' nothing written. The text to replace is in calc.py more than once.']);
    expect(shipLine({ ship_id: null, status: 'refused', reason: 'gate_missing', files: [] })).toEqual(['$ ship', ' refused. This project has no gate command.']);
  });
});
