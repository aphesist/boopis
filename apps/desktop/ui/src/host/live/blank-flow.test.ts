/* The provider's blanks: drawn inline in the running turn where its text stands, lapsed in place, and a late answer's one correction
   sent once (held while the turn that guessed still runs). */
import { describe, expect, it } from 'vitest';
import type { AgentTurn, ConversationEvent, Turn } from '../../data/types';
import { createBlankFlow } from './blank-flow';
import type { BlankConvo } from './blank-flow';
import type { BlankState } from './session-model';

const waiting = (o: Partial<BlankState> = {}): BlankState => ({ id: 'b1', question: 'Which environment?', options: ['staging', 'production'], blocks: [], answer: null, lapsed: false, guess: 'staging', deadline: '2099-01-01T00:00:00.000Z', ...o });
function setup(reply: unknown = { delivered: 'result' }) {
  const turn: AgentTurn = { id: 'a1', role: 'assistant', model: 'm', time: '', cost: '', stepCount: 0, steps: [], paragraphs: ['Looking at the config.'], bullets: [], status: 'running' };
  const events: ConversationEvent[] = [], sent: string[] = [], asked: Array<[string, Record<string, unknown>]> = [], waits: string[] = [];
  const turns: Turn[] = [turn];
  const c: BlankConvo = { uiId: 's1', gwId: 'gw1', turns, running: { turn, text: 'Looking at the config.' }, events: { emit: (e) => { events.push(e); } } };
  let blanks: BlankState[] = [];
  const flow = createBlankFlow({
    blanksOf: () => blanks, convo: () => c, request: (m, p) => { asked.push([m, p]); return Promise.resolve(reply); },
    addWait: (w) => { waits.push(w.id); }, settle: (id) => { waits.splice(waits.indexOf(id), 1); }, send: (_, t) => { sent.push(t); }, warn: () => undefined
  });
  return { flow, c, turn, events, sent, asked, waits, set: (b: BlankState[]) => { blanks = b; } };
}
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('the blank flow', () => {
  it('opens a blank inside the running reply, where its text stands, and Send answers the one that waits', () => {
    const s = setup();
    s.set([waiting()]);
    s.flow.sync('s1');
    expect(s.turn.blank).toMatchObject({ id: 'b1', at: 'Looking at the config.'.length, deadline: '2099-01-01T00:00:00.000Z' });
    expect(s.c.running?.text).toBe('Looking at the config.\n\n');   /* what it says next is a paragraph of its own, after the blank */
    expect(s.waits).toEqual(['b1']);
    expect(s.flow.sendAnswers('s1')).toBe('b1');
    s.set([waiting(), waiting({ id: 'b2' })]);
    s.flow.sync('s1');
    expect(s.flow.sendAnswers('s1')).toBeNull();   /* several wait: Send does not choose */
  });
  it('a lapse puts the guess in place; an answer fills it and settles the wait', () => {
    const s = setup();
    s.set([waiting()]);
    s.flow.sync('s1');
    s.set([waiting({ lapsed: true })]);
    s.flow.sync('s1');
    expect(s.turn.blank).toMatchObject({ guess: 'staging', at: 22 });
    expect(s.turn.blank?.deadline).toBeUndefined();
    s.set([waiting({ lapsed: true, answer: 'staging' })]);
    s.flow.sync('s1');
    expect(s.turn.blank?.answer).toBe('staging');
    expect(s.waits).toEqual([]);
    expect(s.events.map((e) => e.type)).toEqual(['blank-opened', 'blank-opened', 'blank-answered']);
  });
  it('a second blank in the same turn is drawn in place as the newest, the earlier kept before it, and each is answered by its own id', async () => {
    const s = setup();
    s.set([waiting({ lapsed: true })]);
    s.flow.sync('s1');
    s.set([waiting({ lapsed: true }), waiting({ id: 'b2', question: 'Which region?' })]);
    s.flow.sync('s1');
    expect(s.turn.blank).toMatchObject({ id: 'b2', question: 'Which region?', deadline: '2099-01-01T00:00:00.000Z', before: [{ id: 'b1', guess: 'staging' }] });
    expect(s.flow.sendAnswers('s1')).toBe('b2');
    s.flow.answer('s1', 'production', 'b1');   /* the earlier card's click: its own blank, never the one that waits */
    s.flow.answer('s1', 'eu');                  /* Send: the one that waits */
    await flush();
    expect(s.asked.map(([, p]) => [p['blank_id'], p['answer']])).toEqual([['b1', 'production'], ['b2', 'eu']]);
    s.set([waiting({ lapsed: true, answer: 'production' }), waiting({ id: 'b2', question: 'Which region?' })]);
    s.flow.sync('s1');
    expect(s.turn.blank).toMatchObject({ id: 'b2', before: [{ id: 'b1', answer: 'production' }] });
    expect(s.turn.blank?.answer).toBeFalsy();
    expect(s.events.at(-1)).toMatchObject({ type: 'blank-opened', blank: { id: 'b2' } });
  });
  it('with no id and no single waiting blank, nothing is answered', async () => {
    const s = setup();
    s.set([waiting({ lapsed: true })]);
    s.flow.sync('s1');
    s.flow.answer('s1', 'production');
    s.flow.answer('s1', 'production', 'nope');
    await flush();
    expect(s.asked).toEqual([]);
  });
  it('an answer in time sends nothing more than the fill', async () => {
    const s = setup();
    s.set([waiting()]);
    s.flow.answer('s1', 'production', 'b1');
    await flush();
    expect(s.asked).toEqual([['plugin.boopis.blank.fill', { session_id: 'gw1', blank_id: 'b1', answer: 'production' }]]);
    expect(s.sent).toEqual([]);
  });
  it('a late correction waits for the end of the turn that guessed, then goes once', async () => {
    const s = setup({ delivered: 'message', message: '[Correction to your guess]\n...', held: true });
    s.set([waiting({ lapsed: true })]);
    s.flow.answer('s1', 'production', 'b1');
    await flush();
    expect(s.sent).toEqual([]);
    s.c.running = null;
    s.flow.turnEnded('s1');
    s.flow.turnEnded('s1');
    expect(s.sent).toEqual(['[Correction to your guess]\n...']);
  });
  it('a late correction while nothing runs goes at once; an answer equal to the guess sends nothing', async () => {
    const s = setup({ delivered: 'message', message: 'fix' });
    s.c.running = null;
    s.set([waiting({ lapsed: true })]);
    s.flow.answer('s1', 'production', 'b1');
    await flush();
    expect(s.sent).toEqual(['fix']);
    const same = setup({ delivered: 'none', matches_guess: true });
    same.set([waiting({ lapsed: true })]);
    same.flow.answer('s1', 'staging', 'b1');
    await flush();
    expect(same.sent).toEqual([]);
  });
});
