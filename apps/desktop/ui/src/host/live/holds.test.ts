import { describe, expect, it } from 'vitest';
import type { GatewayClient } from '../gateway';
import { heldCall, holds, keepWaiting } from './holds';
import { sweepHeld } from './holds-sweep';

/* the sentence plugins/boopis/control/__init__.py `message` writes for a bot: tests/test_control.py pins the same text */
const words = (bot: string): string => bot + ' is paused: a person is in control of its screen. This step waits and goes ahead when they hand control back. Do not try another tool and do not end the task; wait.';

describe('the calls the plugin holds', () => {
  it('are known by the plugin\'s own words for that bot, and nothing else', () => {
    expect(heldCall('iris', { description: words('iris') })).toBe(true);
    expect(heldCall('iris', { description: words('kai') })).toBe(false);
    expect(heldCall('iris', { description: 'iris is paused: a person is in control of its screen.' })).toBe(false);
    expect(heldCall('iris', { command: words('iris') })).toBe(false);
  });
  it('are answered once when the take over ends, now if no take over is live', async () => {
    const sent: Array<Record<string, unknown>> = [];
    let fn: (e: { type: string; session_id?: string; execution_generation?: number; payload?: unknown }) => void = () => undefined;
    const link = { onEvent: (f: typeof fn) => { fn = f; return () => undefined; }, requestRaw: (_m: string, p: Record<string, unknown>) => { sent.push(p); return Promise.resolve({}); } };
    keepWaiting('iris', link, () => undefined);
    holds.begin('iris');
    fn({ type: 'approval.request', session_id: 's', payload: { prompt_id: 'p1', execution_generation: 3, description: words('iris') } });
    fn({ type: 'approval.request', session_id: 's', payload: { prompt_id: 'p2', execution_generation: 3, description: 'rm -rf' } });
    expect(sent).toEqual([]);
    holds.end('iris');
    expect(sent).toEqual([{ session_id: 's', execution_generation: 3, prompt_id: 'p1', choice: 'once' }]);
    fn({ type: 'approval.request', session_id: 's', payload: { prompt_id: 'p3', execution_generation: 3, description: words('iris') } });
    expect(sent).toHaveLength(2);
  });
});

describe('a window that starts after a take over ended with the last one', () => {
  const ev = (type: string, p: Record<string, unknown>) => ({ type, session_id: 's1', payload: p });
  const rig = (events: unknown[], left = ['iris']) => {
    const sent: Array<[string, Record<string, unknown>]> = [];
    const swept: string[][] = [];
    const link = { requestRaw: (m: string, p: Record<string, unknown>) => {
      sent.push([m, p]);
      if (m === 'session.list') return Promise.resolve({ sessions: [{ session_id: 's1', running: true }, { session_id: 's2', running: false }] });
      if (m === 'session.events.since') return Promise.resolve({ events });
      return Promise.resolve({});
    } } as unknown as GatewayClient;
    return { sent, swept, run: () => sweepHeld(() => Promise.resolve(left), (b) => { swept.push(b); return Promise.resolve(); }, () => Promise.resolve(link)) };
  };
  it('lets go a held card still open, and no other, reading only', async () => {
    const r = rig([
      ev('approval.request', { prompt_id: 'p1', execution_generation: 4, description: words('iris') }),
      ev('approval.request', { prompt_id: 'p2', execution_generation: 4, description: 'run rm' }),
      ev('approval.request', { prompt_id: 'p3', execution_generation: 4, description: words('iris') }),
      ev('approval.settled', { prompt_id: 'p3', execution_generation: 4 })
    ]);
    await r.run();
    expect(r.sent.filter(([m]) => m === 'approval.respond')).toEqual([['approval.respond', { session_id: 's1', execution_generation: 4, prompt_id: 'p1', choice: 'once' }]]);
    expect(r.sent.map(([m]) => m).filter((m) => m !== 'approval.respond').every((m) => m === 'session.list' || m === 'session.events.since')).toBe(true);   /* no session.resume: nothing is joined */
    expect(r.swept).toEqual([['iris']]);
  });
  it('looks at no bot the host did not name, and at none a person has again', async () => {
    const card = [ev('approval.request', { prompt_id: 'p1', execution_generation: 4, description: words('iris') })];
    const none = rig(card, []);
    await none.run();
    expect(none.sent).toEqual([]);
    expect(none.swept).toEqual([]);
    const held = rig(card);
    holds.begin('iris');
    await held.run();
    holds.end('iris');
    expect(held.sent.filter(([m]) => m === 'approval.respond')).toEqual([]);
  });
  it('keeps a bot it could not look at for the next window', async () => {
    const r = rig([]);
    const failing = { requestRaw: () => Promise.reject(new Error('no link')) } as unknown as GatewayClient;
    await sweepHeld(() => Promise.resolve(['iris']), (b) => { r.swept.push(b); return Promise.resolve(); }, () => Promise.resolve(failing));
    expect(r.swept).toEqual([]);
  });
});
