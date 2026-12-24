import { beforeEach, expect, it } from 'vitest';
import type { LiveProvider } from '../live-provider';
import { transcriptToTurns } from '../map';
import { EngineDouble, failures, live, META, texts, tick } from './engine-double';
import { refusedLine } from './refused';

const FRONTIER = 'Governed mode runs only on frontier models (Claude Opus 5.5 or later), and this session runs anthropic/claude-sonnet-5-5, which is not one: it is not in a family on that list.';
const UNTOLD = 'Governed mode runs only on frontier models (Claude Opus 5.5 or later), and boopis could not tell where this session runs opus, so it was not allowed.';
const CAP = 'The cost cap is $1.00 and this session has spent it.';
let engine: EngineDouble;
let p: LiveProvider;
beforeEach(async () => { localStorage.clear(); engine = new EngineDouble(); p = await live(engine); });

it('a turn the plugin refused is the app\'s line, not the agent\'s words', async () => {
  const { id } = p.sessions.create(null);
  p.details.follow(id);
  p.sessions.send(id, 'what do you think', META);
  await tick();
  const gw = [...engine.rows.keys()].at(-1) as string;
  engine.event('message.start', gw);
  engine.event('plugin.boopis.turn.refused', gw, { turn_id: 't', message: FRONTIER });
  engine.event('message.complete', gw, { text: FRONTIER, status: 'complete' });
  await tick();
  expect(texts(p, id)).toEqual(['what do you think', '']);
  expect(failures(p, id)).toMatchObject([{ text: 'This session\'s model works only with Full access.', action: 'careful' }]);
});

it('the same turn read back after a relaunch is the same line', async () => {
  const row = engine.add('local-old', 'old', 1);
  row.messages = [
    { role: 'user', text: '[Message withheld: a pre_llm_call policy hook blocked it.]', row_id: 1, display_metadata: { withheld_prompt: 'one' } }, { role: 'assistant', text: UNTOLD, row_id: 2 },
    { role: 'user', text: 'two', row_id: 3 }, { role: 'assistant', text: 'the answer', row_id: 4 },
    { role: 'user', text: 'three', row_id: 5, display_metadata: { withheld_prompt: 'three' } }, { role: 'assistant', text: FRONTIER, row_id: 6 }
  ] as typeof row.messages;
  p = await live(engine);
  p.sessions.conversation('local-old').snapshot();
  await tick(20);
  expect(texts(p, 'local-old')).toEqual(['one', '', 'two', 'the answer', 'three', '']);
  const lines = failures(p, 'local-old');
  expect(lines.map((l) => [l.text, l.action])).toEqual([['boopis could not tell which model this session runs.', undefined], ['This session\'s model works only with Full access.', 'careful']]);
  expect(lines[0]?.afterTurn).toBe(p.sessions.conversation('local-old').snapshot().turns[1]?.id);
});

it('a refusal from before the provider was known does not blame the model', () => {
  expect(refusedLine('Governed mode runs only on frontier models (x), and this session runs opus, which is not one: it is not in a family on that list.').text).toBe('boopis could not tell which model this session runs.');
});

it('any other refusal keeps the plugin\'s own sentence, and an answered turn is never read as refused', () => {
  expect(refusedLine(CAP)).toEqual({ kind: 'failed', text: CAP });
  const [, a] = transcriptToTurns([{ role: 'user', text: 'x' }, { role: 'assistant', text: FRONTIER }], '');
  expect(a).toMatchObject({ paragraphs: [FRONTIER], status: 'done' });
});

it('with no model set up a message says so and offers to add one', async () => {
  const was = engine.autoReply;
  engine.autoReply = (f) => { if (f['method'] === 'model.options') engine.result(f['id'], { providers: [{ slug: 'bedrock', authenticated: true, models: ['us.anthropic.claude-sonnet-5'] }], model: '', provider: '' }); else was?.(f); };
  p = await live(engine);
  const { id } = p.sessions.create(null);
  p.details.follow(id);
  p.sessions.send(id, 'what do you think', META);
  await tick();
  expect(failures(p, id)).toMatchObject([{ text: 'Not sent, as there is no model yet.', action: 'signin' }]);
  expect([...engine.rows.keys()]).toEqual([]);
});

it('a message written before yesterday\'s thread could be read stays in it', async () => {
  engine.add('local-old', 'old', 1, [['user', 'one'], ['assistant', 'the answer']]);
  const send = engine.send.bind(engine);
  p = await live(engine);
  engine.send = (...a) => (JSON.stringify(a).includes('session.resume') ? Promise.reject(Object.assign(new Error('starting'), { code: 'hx.engine.unavailable' })) : send(...a));
  p.details.follow('local-old');
  p.sessions.conversation('local-old').snapshot();
  await tick();
  engine.send = send;
  p.sessions.send('local-old', 'what do you think now', META);
  await tick(20);
  expect(texts(p, 'local-old')).toEqual(['one', 'the answer', 'what do you think now']);
});

it('nothing is shown of a turn nobody asked for, and the next one is', async () => {
  const { id } = p.sessions.create(null);
  p.details.follow(id);
  p.sessions.send(id, 'fix add', META);
  await tick();
  const gw = [...engine.rows.keys()].at(-1) as string, said = 'This is still being worked on.';
  engine.event('message.start', gw);
  engine.event('message.complete', gw, { text: 'Handed over.', status: 'complete' });
  engine.event('message.start', gw);
  engine.event('plugin.boopis.turn.refused', gw, { turn_id: 't', message: said, interim: true });
  engine.event('message.delta', gw, { text: said });
  engine.event('message.complete', gw, { text: said, status: 'complete' });
  await tick();
  expect(texts(p, id)).toEqual(['fix add', 'Handed over.']);
  expect(failures(p, id)).toEqual([]);
  engine.event('message.start', gw);
  engine.event('message.complete', gw, { text: 'Done.', status: 'complete' });
  await tick();
  expect(texts(p, id)).toEqual(['fix add', 'Handed over.', 'Done.']);
});
