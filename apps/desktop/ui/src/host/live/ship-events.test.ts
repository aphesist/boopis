import { describe, expect, it } from 'vitest';
import type { AgentTurn, ConversationEvent } from '../../data/types';
import { onShip } from './ship-events';

function play(...events: Record<string, unknown>[]): { turn: AgentTurn; of: string[]; kept: string[]; lost: number; seen: string[] } {
  const turn: AgentTurn = { id: 'a1', role: 'assistant', model: '', time: '', cost: '', stepCount: 1, steps: [], paragraphs: [], bullets: [], status: 'running' };
  const of: string[] = [], kept: string[] = [], seen: string[] = [];
  let lost = 0;
  for (const p of events) onShip(p, { turn, emit: (e: ConversationEvent) => { seen.push(e.type); }, settle: (o) => { of.push(o.of); }, kept: (id) => { kept.push(id); }, unsaved: () => { lost++; } });
  return { turn, of, kept, lost, seen };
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
  it('a change put back because its worker was stopped is no gate that failed', () => {
    const put = { ship_id: 's1', status: 'restored', files: FILES, gate: null };
    expect(play({ ...put, reason: 'stopped' }).seen).toEqual([]);
    expect(play(put).seen).not.toEqual([]);
  });
  it('a ship that wrote nothing settles the call that made it, and is no change to undo', () => {
    const r = play({ ship_id: null, status: 'aborted_before_write', reason: 'aborted_before_write', files: [{ path: 'src/calc.py' }], failures: [{ path: 'src/calc.py', kind: 'no_match' }] });
    expect(r.of).toEqual(['abandoned']);
    expect([r.turn.kept, r.turn.unsaved, r.seen]).toEqual([undefined, undefined, []]);
  });
});
