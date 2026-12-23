// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animsOf, boxOf, fakeFrames, frames, reduce } from '../../test/fake-frame';
import { springAt, springNamed } from './spring';

type Mod = typeof import('./flip');
type Frame = typeof import('../../core/frame');
let flip: Mod['flip'], phase: Frame['framePhase'];
const tx = (k: Keyframe | undefined): number => parseFloat(String(k?.['translate'] ?? '0'));
beforeEach(async () => {
  fakeFrames(); reduce(false);
  document.body.style.setProperty('--dur-motion', '592ms'); document.body.style.setProperty('--dur-dip', '160ms');
  vi.resetModules();
  ({ flip } = await import('./flip')); ({ framePhase: phase } = await import('../../core/frame'));
});
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

function row(at: { x: number }, reads: string[]): HTMLElement {
  const el = document.createElement('div'); document.body.append(el);
  boxOf(el, () => ({ x: at.x, y: 0, w: 100, h: 20 }), () => reads.push(phase()));
  return el;
}

describe('flip', () => {
  it('reads before the change and after the layout, both in read passes, and springs from the old box to the new one', async () => {
    const reads: string[] = [], at = { x: 0 };
    const el = row(at, reads);
    const done = flip(el, () => { at.x = 120; });
    expect(at.x).toBe(0);
    await frames(1);
    expect(at.x).toBe(120);
    expect(reads).toEqual(['read', 'read']);
    const [a] = animsOf(el);
    expect(tx(a?.keyframes[0])).toBe(-120);
    expect(a?.keyframes.at(-1)).toEqual({ translate: '0px 0px' });
    expect(a?.options).toMatchObject({ easing: 'linear', composite: 'add' });
    a?.finish();
    await expect(done).resolves.toBeUndefined();
  });
  it('a reversal mid-way goes on from where the row is, with its velocity (L-motion-4)', async () => {
    const at = { x: 0 };
    const el = row(at, []);
    void flip(el, () => { at.x = 200; });
    await frames(1);
    const [first] = animsOf(el);
    if (!first) throw new Error('no first motion');
    first.currentTime = 120;
    const [x, v] = springAt(springNamed('smooth'), -200, 0, 0.12);
    boxOf(el, () => ({ x: (first.playState === 'running' ? 200 + x : at.x), y: 0, w: 100, h: 20 }));
    void flip(el, () => { at.x = 0; });
    await frames(1);
    const second = animsOf(el)[1];
    expect(first.playState).toBe('idle');
    expect(tx(second?.keyframes[0])).toBeCloseTo(200 + x, 3);
    expect(v).toBeGreaterThan(0);
    expect(tx(second?.keyframes[1])).toBeGreaterThan(tx(second?.keyframes[0]));
    expect(tx(second?.keyframes[1]) - tx(second?.keyframes[0])).toBeCloseTo(springAt(springNamed('smooth'), 200 + x, v, 1 / 120)[0] - (200 + x), 3);
  });
  it('springs a size change by scale when asked, and leaves a row that did not move alone', async () => {
    const at = { x: 0 }, w = { v: 100 };
    const grown = document.createElement('div'), calm = row({ x: 50 }, []);
    document.body.append(grown);
    boxOf(grown, () => ({ x: at.x, y: 0, w: w.v, h: 20 }));
    void flip([grown, calm], () => { w.v = 200; at.x = -50; }, { scale: true });
    await frames(1);
    expect(animsOf(calm)).toEqual([]);
    expect(animsOf(grown)[0]?.keyframes[0]).toEqual({ translate: '0px 0px', scale: '0.5 1' });
  });
  it('under reduced motion a moved row dips in opacity instead of travelling (R10), never snaps', async () => {
    reduce(true);
    const at = { x: 0 };
    const el = row(at, []);
    void flip(el, () => { at.x = 80; });
    await frames(1);
    const [a] = animsOf(el);
    expect(a?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(a?.options).toMatchObject({ duration: 160 });
  });
  it('a row taken out by the change is let go', async () => {
    const el = row({ x: 0 }, []);
    const done = flip(el, () => { el.remove(); });
    await frames(1);
    expect(animsOf(el)).toEqual([]);
    await expect(done).resolves.toBeUndefined();
  });
});
