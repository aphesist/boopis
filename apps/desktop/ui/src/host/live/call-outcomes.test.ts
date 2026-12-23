import { beforeEach, describe, expect, it } from 'vitest';
import { workLine, stepRows } from '../../modules/session/turn';
import type { AgentTurn, Step } from '../../data/types';
import { transcriptToTurns } from '../map';
import { EngineDouble, live, META, tick } from './engine-double';

interface Case { tool: string; event?: Record<string, unknown>; answer: Record<string, unknown>; error?: boolean; step: Partial<Step>; line: string; row: readonly [string, string]; gate?: readonly string[] }
const NONE = { ship_id: null, failures: [] };
const CASES: Readonly<Record<string, Case>> = {
  'a ship refused for want of a gate': {
    tool: 'ship', event: { ...NONE, status: 'refused', reason: 'gate_missing', files: [{ path: 'calc.py' }] }, answer: { status: 'refused', wrote_nothing: true, reason: 'governed mode needs the gate', code: 'gate_missing' },
    step: { kind: 'refused', why: 'This project has no gate command.' }, line: '1 call refused', row: ['Shipping its change. This project has no gate command.', 'refused']
  },
  'a ship a rule stopped': {
    tool: 'ship', event: { ...NONE, status: 'refused', reason: 'hx.txn.protected_path', files: [{ path: 'tests/test_a.py' }] }, answer: { status: 'blocked', wrote_nothing: true, code: 'hx.txn.protected_path', paths: ['tests/test_a.py'], message: 'Nothing was written.' },
    step: { kind: 'refused', why: 'test_a.py is protected.' }, line: '1 call refused', row: ['Shipping its change. test_a.py is protected.', 'refused']
  },
  'a ship abandoned before it wrote': {
    tool: 'ship', event: { ship_id: null, status: 'aborted_before_write', reason: 'aborted_before_write', files: [{ path: 'src/calc.py' }], failures: [{ path: 'src/calc.py', kind: 'no_match' }] },
    answer: { status: 'aborted_before_write', wrote_nothing: true, failures: [{ edit: 0, path: 'src/calc.py', kind: 'no_match', message: 'not found' }] },
    step: { kind: 'fail', word: 'nothing written', why: 'The text to replace is not in calc.py.' }, line: '1 change not written', row: ['Shipping its change. The text to replace is not in calc.py.', 'nothing written']
  },
  'a failed gate': {
    tool: 'ship', event: { ship_id: 's1', status: 'restored', files: [{ path: 'calc.py' }], gate: { verdict: 'block', gates: ['T0.visible_tests'] } },
    answer: { status: 'restored', ship_id: 's1', restored: ['calc.py'], removed: [], reason: 'the tests failed', gate: { verdict: 'block', gates: ['T0.visible_tests'] }, output: 'FAIL test_add\n' },
    step: { kind: 'fail', word: 'gate failed', why: 'Every file was put back.' }, line: '1 step', row: ['Shipping its change. Every file was put back.', 'gate failed'], gate: ['FAIL test_add']
  },
  'a dispatch refused for want of a gate': {
    tool: 'dispatch', answer: { status: 'refused', launched: false, reason: 'governed mode needs the gate', code: 'gate_missing' },
    step: { kind: 'refused', why: 'This project has no gate command.' }, line: '1 call refused', row: ['Using dispatch. This project has no gate command.', 'refused']
  },
  'a ship the engine stopped before it ran': {
    tool: 'ship', error: true, answer: { error: 'BLOCKED: no approval channel is available to ask the user, so this action did not run' },
    step: { kind: 'refused', why: 'Refused.' }, line: '1 call refused', row: ['Shipping its change. Refused.', 'refused']
  },
  'a ship nobody knows the outcome of': {
    tool: 'ship', error: true, event: { ...NONE, status: 'unknown', reason: 'hx.process.timeout', files: [] }, answer: { error: 'hx did not answer', code: 'hx.process.timeout' },
    step: { kind: 'fail', word: 'not known', why: 'boopis could not tell whether it was written.' }, line: '1 step', row: ['Shipping its change. boopis could not tell whether it was written.', 'not known']
  }
};

beforeEach(() => { localStorage.clear(); });
function reads(turn: AgentTurn | undefined, c: Case): void {
  expect(turn?.steps).toHaveLength(1);
  expect(turn?.steps[0]).toMatchObject({ title: c.tool, ...c.step });
  if (!turn) return;
  expect(workLine(turn).toLowerCase()).toMatch(new RegExp('(^|: )' + c.line + '$'));
  expect(stepRows(turn).map((r) => [r.text, r.word])).toEqual([c.row]);
  expect(turn.gate?.output).toEqual(c.gate);
}

describe.each(Object.entries(CASES))('%s', (_name, c) => {
  it('reads as what it is in the live thread, once', async () => {
    const engine = new EngineDouble(), p = await live(engine), { id } = p.sessions.create(null);
    p.details.follow(id); p.sessions.send(id, 'go', META); await tick();
    const gw = [...engine.rows.keys()].at(-1) as string;
    engine.event('message.start', gw);
    engine.event('tool.start', gw, { name: c.tool });
    if (c.event) engine.event('plugin.boopis.ship.completed', gw, c.event);
    engine.event('tool.complete', gw, { name: c.tool, is_error: !!c.error, result: JSON.stringify(c.answer) });
    engine.event('message.complete', gw, { text: 'Done.', outcome: 'completed' }); await tick();
    reads(p.sessions.conversation(id).snapshot().turns.filter((t): t is AgentTurn => t.role === 'assistant').at(-1), c);
  });
  it('and reads the same after a relaunch', () => {
    const rows = [{ role: 'user', content: 'go' }, { role: 'tool', tool_name: c.tool, content: JSON.stringify(c.answer) }, { role: 'assistant', content: 'Done.' }];
    reads(transcriptToTurns(rows as never, 'x:')[1] as AgentTurn, c);
  });
});

it('a ship that wrote nothing after one that did leaves the first as it was', () => {
  const rows = [{ role: 'user', content: 'go' }, { role: 'tool', tool_name: 'ship', content: JSON.stringify({ status: 'shipped' }) }, { role: 'tool', tool_name: 'ship', content: JSON.stringify(CASES['a ship abandoned before it wrote']?.answer) }];
  const turn = transcriptToTurns(rows as never, 'x:')[1] as AgentTurn;
  expect(stepRows(turn).map((r) => r.word)).toEqual([undefined, 'nothing written']);
  expect(workLine(turn)).toBe('1 step, 1 change not written');
});
