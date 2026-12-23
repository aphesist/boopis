import { describe, expect, it } from 'vitest';
import { HostError } from './bridge';
import { reach } from './reach';

const lost = (): HostError => new HostError('hx.engine.unavailable', 'lost');

describe('reach', () => {
  it('asks again when the link to the engine was lost while the app opened', async () => {
    const waits: number[] = [];
    let n = 0;
    const got = await reach(() => (++n < 3 ? Promise.reject(lost()) : Promise.resolve('up')), (ms) => { waits.push(ms); return Promise.resolve(); });
    expect([got, waits]).toEqual(['up', [1000, 2000]]);
  });
  it('gives up after three tries, and at once for any other failure', async () => {
    let n = 0;
    await expect(reach(() => { n += 1; return Promise.reject(lost()); }, () => Promise.resolve())).rejects.toMatchObject({ code: 'hx.engine.unavailable' });
    expect(n).toBe(3);
    n = 0;
    await expect(reach(() => { n += 1; return Promise.reject(new HostError('hx.engine.missing', 'none')); }, () => Promise.resolve())).rejects.toMatchObject({ code: 'hx.engine.missing' });
    expect(n).toBe(1);
  });
});
