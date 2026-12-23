import { describe, expect, it } from 'vitest';
import type { AgentTurn, ConversationEvent, Step } from '../../data/types';
import { onShip } from './ship-events';

function play(...events: Record<string, unknown>[]): { turn: AgentTurn; steps: Step[]; kept: string[]; lost: number; seen: string[] } {
  const turn: AgentTurn = { id: 'a1', role: 'assistant', model: '', time: '', cost: '', stepCount: 1, steps: [], paragraphs: [], bullets: [], status: 'running' };
  const steps: Step[] = [{ title: 'ship', mono: true, meta: ['calc'], time: '' }], kept: string[] = [], seen: string[] = [];
  let lost = 0;
  for (const p of events) onShip(p, { turn, steps, emit: (e: ConversationEvent) => { seen.push(e.type); }, addStep: (s) => { steps.push(s); }, kept: (id) => { kept.push(id); }, unsaved: () => { lost++; } });
  return { turn, steps, kept, lost, seen };
}
const FILES = [{ path: 'calc.py' }, { path: 'NOTES.md' }];

describe('what a ship\'s event makes of its turn', () => {
  it('a change with a checkpoint is one to go back to', () => {
    const r = play({ ship_id: 's1', status: 'shipped', files: FILES, checkpoint: { ref: 'r', commit: 'c' } });
    expect([r.turn.kept, r.turn.unsaved, r.kept, r.seen]).toEqual([['s1'], undefined, ['s1'], ['turn-kept']]);
  });
  it('a change that got no checkpoint is said with its reason, and is no checkpoint and no Undo', () => {
    const r = play({ ship_id: 's1', status: 'shipped', files: FILES, checkpoint: null, unsaved: 'This folder is not a git repository.' });
    expect([r.turn.kept, r.turn.unsaved, r.kept, r.lost, r.seen]).toEqual([undefined, { files: ['calc.py', 'NOTES.md'], why: 'This folder is not a git repository.' }, [], 1, ['turn-unsaved']]);
  });
  it('an event that does not say whether there is a checkpoint claims neither', () => {
    const r = play({ ship_id: 's1', status: 'shipped', files: FILES });
    expect([r.turn.kept, r.turn.unsaved, r.kept, r.lost, r.seen]).toEqual([undefined, undefined, [], 0, []]);
  });
  it('a ship that wrote nothing is a failed step of the same call, with its reason', () => {
    const r = play({ ship_id: null, status: 'aborted_before_write', reason: 'aborted_before_write', files: [{ path: 'src/calc.py' }], failures: [{ path: 'src/calc.py', kind: 'no_match' }] });
    expect(r.steps[1]).toEqual({ title: 'ship', mono: true, meta: ['calc'], time: '', kind: 'fail', why: 'The text to replace is not in calc.py.', word: 'nothing written' });
    expect([r.turn.kept, r.turn.unsaved, r.seen]).toEqual([undefined, undefined, []]);
  });
});
