import { expect, it, vi } from 'vitest';
import { EngineDouble, live, tick } from './engine-double';

const notices = vi.hoisted(() => [] as string[]);
vi.mock('../../modules/shell/notices', () => ({ notifyWhenReady: (text: string) => { notices.push(text); } }));

it('a settled session is still settled after a relaunch, and a restored one is back', async () => {
  const engine = new EngineDouble();
  engine.add('local-a', 'fix the parser', 1000, [['user', 'go'], ['assistant', 'done']]);
  engine.add('local-b', 'other', 2000);
  let p = await live(engine);
  p.sessions.archive('local-a'); await tick();
  p = await live(engine);
  expect(p.sessions.list.get().map((s) => s.title)).toEqual(['other']);
  expect(p.sessions.archived.get().map((s) => s.title)).toEqual(['fix the parser']);
  p.sessions.restore('local-a'); await tick();
  p = await live(engine);
  expect(p.sessions.list.get().map((s) => s.title)).toContain('fix the parser');
  expect(p.sessions.archived.get()).toEqual([]);
});

it('one the engine did not settle is back in the list, and that is said', async () => {
  const engine = new EngineDouble();
  engine.add('local-a', 'fix the parser', 1000);
  const p = await live(engine);
  const answer = engine.autoReply;
  engine.autoReply = (f) => { if (f['method'] === 'session.mutate') engine.error(f['id'], 4001, 'storage_unavailable', { reason: 'storage_unavailable' }); else answer?.(f); };
  p.sessions.archive('local-a'); await tick();
  expect(p.sessions.list.get().map((s) => s.title)).toEqual(['fix the parser']);
  expect(notices).toEqual(['Not settled: “fix the parser”']);
});
