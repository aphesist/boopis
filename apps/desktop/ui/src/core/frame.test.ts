// @vitest-environment jsdom
/* The layout scheduler (PLAN R6): a pass is its reads then its writes, a read asked for during writes waits for the engine's layout in
   the same frame, and no read ever runs after a write in one pass. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('./frame');
let rafs: FrameRequestCallback[] = [], observed: Array<() => void> = [];
/* jsdom has neither a frame clock nor ResizeObserver: a frame here is the rAF callbacks, then the layout tick's observers */
class FakeRO {
  constructor(private cb: ResizeObserverCallback) {}
  observe(): void { observed.push(() => { this.cb([], this as unknown as ResizeObserver); }); }
  unobserve(): void { /* the next observe reports afresh */ }
  disconnect(): void { observed = []; }
}
const tick = (log: string[]): void => { log.push('|frame'); const q = rafs; rafs = []; for (const f of q) f(0); };
const layout = (log: string[]): void => { log.push('|layout'); const q = observed; observed = []; for (const f of q) f(); };
const frame = (log: string[]): void => { tick(log); layout(log); };
let f: Mod;
beforeEach(async () => {
  rafs = []; observed = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { rafs.push(cb); return rafs.length; });
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.resetModules();
  f = await import('./frame');
});
afterEach(() => { vi.unstubAllGlobals(); });

/* the passes of a log: what ran between one marker and the next */
const passes = (log: string[]): string[] => log.join(' ').split('|').map((s) => s.replace(/^\S+ ?/, '').trim()).filter(Boolean);

describe('the layout scheduler', () => {
  it('runs nothing at once: reads and writes asked for outside a frame run in the next one, reads first', () => {
    const log: string[] = [];
    f.write(() => log.push('w1')); f.read(() => log.push('r1')); f.write(() => log.push('w2')); f.read(() => log.push('r2'));
    expect(log).toEqual([]);
    frame(log);
    expect(passes(log)).toEqual(['r1 r2 w1 w2']);
  });
  it('a write asked for in a read joins this pass\'s writes; a read asked for in a read runs in this pass, still before every write', () => {
    const log: string[] = [];
    f.read(() => { log.push('r1'); f.write(() => log.push('w-from-r1')); f.read(() => log.push('r-from-r1')); });
    f.write(() => log.push('w1'));
    frame(log);
    expect(passes(log)).toEqual(['r1 r-from-r1 w1 w-from-r1']);
  });
  it('a read asked for in a write waits for the engine\'s layout, in the same frame, then its writes follow', () => {
    const log: string[] = [];
    f.read(() => log.push('first'));
    f.write(() => { log.push('change'); f.read(() => { log.push('last'); f.write(() => log.push('invert')); }); });
    frame(log);
    expect(passes(log)).toEqual(['first change', 'last invert']);
    expect(rafs.length).toBeLessThanOrEqual(1);   /* only the safety net is asked for, and it runs nothing */
    tick(log);
    expect(passes(log)).toEqual(['first change', 'last invert']);
  });
  it('never runs a read after a write within one pass, however the jobs nest', () => {
    const log: string[] = [];
    const r = (n: number): void => { log.push('r'); if (n > 0) { f.write(() => w(n - 1)); f.read(() => r(n - 1)); } };
    const w = (n: number): void => { log.push('w'); if (n > 0) { f.read(() => r(n - 1)); f.write(() => w(n - 1)); } };
    f.read(() => r(4)); f.write(() => w(4));
    for (let i = 0; i < 8; i++) frame(log);
    const ps = passes(log);
    expect(ps.length).toBeGreaterThan(2);
    for (const p of ps) expect(p, p).toMatch(/^(r ?)*(w ?)*$/);
    expect(log.filter((x) => x === 'r').length + log.filter((x) => x === 'w').length).toBeGreaterThan(20);
  });
  it('reads asked for in the layout tick\'s writes wait for the next frame (one layout tick per frame)', () => {
    const log: string[] = [];
    f.write(() => f.read(() => { log.push('second'); f.write(() => f.read(() => log.push('third'))); }));
    frame(log);
    expect(passes(log)).toEqual(['second']);
    frame(log);
    expect(passes(log)).toEqual(['second', 'third']);
  });
  it('says which pass runs', () => {
    const seen: string[] = [];
    f.read(() => seen.push(f.framePhase())); f.write(() => seen.push(f.framePhase()));
    expect(f.framePhase()).toBe('idle');
    frame([]);
    expect(seen).toEqual(['read', 'write']);
    expect(f.framePhase()).toBe('idle');
  });
  it('a job that throws does not stop the others', () => {
    const log: string[] = [];
    f.read(() => { throw new Error('x'); }); f.read(() => log.push('r')); f.write(() => log.push('w'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    frame(log);
    expect(passes(log)).toEqual(['r w']);
    expect(err).toHaveBeenCalled();
  });
  it('with no ResizeObserver, a read asked for in a write runs first in the next frame, before that frame\'s other reads', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    vi.resetModules();
    f = await import('./frame');
    const log: string[] = [];
    f.write(() => { log.push('change'); f.read(() => log.push('last')); });
    frame(log);
    f.read(() => log.push('other'));
    frame(log);
    expect(passes(log)).toEqual(['change', 'last other']);
  });
  it('rests: once the queues are empty no frame is asked for (G4)', () => {
    f.write(() => undefined);
    frame([]);
    tick([]);
    expect(rafs).toEqual([]);
    expect(observed).toEqual([]);
  });
});
