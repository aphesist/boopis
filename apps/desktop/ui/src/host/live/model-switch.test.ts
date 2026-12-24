import { describe, expect, it } from 'vitest';
import { mutate } from './model-switch';
import { applyEvent, newModel } from './session-model';

const stale = (revision: number): Error => Object.assign(new Error('stale'), { data: { reason: 'revision_conflict', revision, execution_generation: 4 } });
type Sent = Record<string, unknown>;

describe('a change to a session the engine has moved on from', () => {
  it('is sent once more, for the state the engine says it has now, as the same request', async () => {
    const sent: Sent[] = [];
    const client = { requestRaw: (_m: string, p: Sent) => { sent.push(p); return sent.length === 1 ? Promise.reject(stale(9)) : Promise.resolve({ status: 'applied', revision: 10, execution_generation: 4 }); } };
    const fences = { revision: 1, generation: 0 };
    await mutate(client as never, 'gw', fences, 'model', { model: 'm' });
    expect(sent.map((p) => [p['expected_revision'], p['expected_generation']])).toEqual([[1, 0], [9, 4]]);
    expect(new Set(sent.map((p) => p['request_id'])).size).toBe(1);
    expect(fences).toEqual({ revision: 10, generation: 4 });
  });
  it('and never a third time: a session that keeps moving says so', async () => {
    let n = 0;
    const client = { requestRaw: () => Promise.reject(stale(++n + 1)) };
    await expect(mutate(client as never, 'gw', { revision: 1, generation: 0 }, 'model', {})).rejects.toThrow('stale');
    expect(n).toBe(2);
  });
  it('and never at all after another refusal', async () => {
    let n = 0;
    const client = { requestRaw: () => { n++; return Promise.reject(new Error('no')); } };
    await expect(mutate(client as never, 'gw', { revision: 1, generation: 0 }, 'model', {})).rejects.toThrow('no');
    expect(n).toBe(1);
  });
});

describe('the plan of a session', () => {
  it('is the newest one: an older one that arrives late changes nothing', () => {
    const m = newModel(), tell = (revision: number, content: string): void => { applyEvent(m, { type: 'todo.updated', payload: { revision, todos: [{ id: '1', content, status: 'pending' }] } } as never, 0); };
    tell(5, 'new');
    const now = [...m.todos];
    tell(3, 'old');
    expect(m.todos).toEqual(now);
    expect(now).toHaveLength(1);
  });
});
