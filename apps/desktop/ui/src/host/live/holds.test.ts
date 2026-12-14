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

describe('a window that starts after one died', () => {
  const rig = (prompts: unknown[]) => {
    const sent: Array<[string, Record<string, unknown>]> = [];
    const link = { requestRaw: (m: string, p: Record<string, unknown>) => {
      sent.push([m, p]);
      if (m === 'session.list') return Promise.resolve({ sessions: [{ session_id: 's1', running: true }, { session_id: 's2', running: false }] });
      if (m === 'session.resume') return Promise.resolve({ prompts });
      return Promise.resolve({});
    } } as unknown as GatewayClient;
    const request = (): Promise<unknown> => Promise.resolve({ bots: [{ name: 'iris' }, { name: 'kai' }, { name: 'old', archived: { at: 'x' } }] });
    return { sent, run: () => sweepHeld(request, () => Promise.resolve(link)) };
  };
  it('lets go a held card no take over is waiting on, and no other', async () => {
    const r = rig([{ kind: 'approval', prompt_id: 'p1', execution_generation: 4, description: words('iris') }, { kind: 'approval', prompt_id: 'p2', execution_generation: 4, description: 'run rm' }, { kind: 'clarify', prompt_id: 'p3', execution_generation: 4 }]);
    await r.run();
    const answers = r.sent.filter(([m]) => m === 'approval.respond');
    expect(answers).toEqual([['approval.respond', { session_id: 's1', execution_generation: 4, prompt_id: 'p1', choice: 'once' }]]);   /* only iris's card carries iris's words; the other bots hold none; the stopped session is not resumed */
    expect(r.sent.filter(([m]) => m === 'session.resume').every(([, p]) => p['session_id'] === 's1')).toBe(true);
  });
  it('leaves a bot whose screen the person has now', async () => {
    const r = rig([{ kind: 'approval', prompt_id: 'p1', execution_generation: 4, description: words('iris') }]);
    holds.begin('iris');
    await r.run();
    holds.end('iris');
    expect(r.sent.filter(([m]) => m === 'approval.respond')).toEqual([]);
  });
});
