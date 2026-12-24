import { beforeEach, describe, expect, it } from 'vitest';
import { CAREFUL_STEPS } from '../../data/session-s0';
import type { CarefulStep } from '../../data/session-s0';
import type { AgentTurn } from '../../data';
import type { LiveProvider } from '../live-provider';
import { EngineDouble, META, live, tick } from './engine-double';

let engine: EngineDouble;
let p: LiveProvider;
const params = (method: string): Record<string, unknown>[] => engine.sent.filter((s) => s.frame['method'] === method).map((s) => s.frame['params'] as Record<string, unknown>);
const answer = (method: string, how: (id: unknown) => void): void => { const was = engine.autoReply; engine.autoReply = (f) => { if (f['method'] === method) how(f['id']); else was?.(f); }; };
const begin = async (step?: CarefulStep): Promise<string> => {
  const { id } = p.sessions.create(null);
  p.details.follow(id);
  await tick(); await p.settled();
  if (step) expect(p.sessionControls?.setLaunch({ careful: step })).toBeNull();
  return id;
};
beforeEach(async () => { localStorage.clear(); engine = new EngineDouble(); p = await live(engine); });

describe('Full access is the one ungoverned step', () => {
  it.each([...CAREFUL_STEPS])('%s: what the plugin is told, and what the composer goes by', async (step) => {
    const id = await begin(step), governed = step !== 'full';
    expect(p.details.governance.get().governed, 'before the first message').toBe(governed);
    p.sessions.send(id, 'hello', META);
    await tick();
    expect(params('plugin.boopis.mode.set').map((x) => [x['mode'], x['careful']])).toEqual([[governed ? 'governed' : 'ungoverned', step]]);
    expect(params('prompt.submit')).toHaveLength(1);
  });
  it('a session nobody chose a step for is made governed, also while the plugin\'s default mode is not known', async () => {
    answer('plugin.boopis.describe', (id) => { engine.result(id, {}); });
    p = await live(engine);
    const id = await begin();
    p.sessions.send(id, 'hello', META);
    await tick();
    expect(params('plugin.boopis.mode.set').map((x) => x['mode'])).toEqual(['governed']);
  });
});

describe('a permission change the plugin refused', () => {
  it('says why, and nothing in the thread or the row claims it', async () => {
    const id = await begin('supervised');
    p.sessions.send(id, 'hello', META);
    await tick(); await p.settled();
    answer('plugin.boopis.careful.set', (f) => { engine.error(f, -32000, 'the turn is being checked', { code: 'hx.mode.locked' }); });
    const lines = (): number => p.sessions.conversation(id).snapshot().lines?.length ?? 0, was = lines();
    expect(await p.sessionControls?.setCareful('auto')).toContain('the turn is being checked');
    expect(params('plugin.boopis.careful.set')).toHaveLength(1);
    expect(lines()).toBe(was);
    expect(p.sessionControls?.launch.get().careful).toBe('supervised');
  });
});

describe('a fork', () => {
  it('names no model on the turns it copied: nobody recorded who answered them there', async () => {
    answer('session.branch', (id) => { engine.result(id, { session_id: 'fork-1', messages: [{ role: 'user', text: 'fix it' }, { role: 'assistant', text: 'fixed' }], info: { model: 'claude-opus-5-6' } }); });
    engine.add('old', 'a thread', 1);
    p = await live(engine);
    const made = p.sessions.fork('old');
    await tick();
    const copied = p.sessions.conversation(made?.id ?? '').snapshot().turns.filter((t): t is AgentTurn => t.role === 'assistant');
    expect(copied.map((t) => [t.paragraphs, t.model])).toEqual([[['fixed'], '']]);
  });
});
