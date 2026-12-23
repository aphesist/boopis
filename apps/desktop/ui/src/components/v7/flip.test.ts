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
    expect(a?.options).toMatchObject({ easing: 'linear', composite: 'replace' });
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
    boxOf(el, () => ({ x: (first.playState !== 'idle' ? 200 + x : at.x), y: 0, w: 100, h: 20 }));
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
  const boxed = (at: { x: number; y: number; w: number; h: number }): HTMLElement => { const el = document.createElement('div'); document.body.append(el); boxOf(el, () => ({ ...at })); return el; };
  const xy = (k: Keyframe | undefined): [number, number] => { const [x = 0, y = 0] = String(k?.['translate'] ?? '0px 0px').split(' ').map(parseFloat); return [x, y]; };
  const by = (k: Keyframe | undefined): [number, number] => { const [x = 1, y = 1] = String(k?.['scale'] ?? '1 1').split(' ').map(parseFloat); return [x, y]; };
  it('a thing that grows as it moves keeps its top edge where it was seen, and its middle across', async () => {
    const at = { x: 0, y: 300, w: 100, h: 20 }, el = boxed(at);
    void flip(el, () => { Object.assign(at, { x: -50, y: 260, w: 200, h: 108 }); });
    await frames(1);
    expect(xy(animsOf(el)[0]?.keyframes[0])).toEqual([0, 40]);
  });
  it.each([['bottom right', [-50, -48]], ['centre', [0, -4]], ['left', [50, -4]], ['top left', [50, 40]]] as const)('keeps the edge it is asked to: %s', async (anchor, want) => {
    const at = { x: 0, y: 300, w: 100, h: 20 }, el = boxed(at);
    void flip(el, () => { Object.assign(at, { x: -50, y: 260, w: 200, h: 108 }); }, { anchor });
    await frames(1);
    expect(xy(animsOf(el)[0]?.keyframes[0])).toEqual(want);
  });
  it('a box that only grew does not move at all: its top edge held still', async () => {
    const at = { x: 0, y: 300, w: 100, h: 20 }, el = boxed(at);
    void flip(el, () => { at.h = 264; });
    await frames(1);
    expect(animsOf(el)).toEqual([]);
  });
  it('a box changes size with what it holds at its own size: each held part goes from its old place to its new one, unstretched', async () => {
    const at = { x: 100, y: 0, w: 720, h: 60 }, a = { x: 120, y: 20, w: 400, h: 20 }, b = { x: 780, y: 14, w: 30, h: 30 };
    const el = boxed(at), words = boxed(a), send = boxed(b);
    words.className = 'held'; send.className = 'held'; el.append(words, send);
    void flip(el, () => { Object.assign(at, { x: 40, w: 600 }); Object.assign(a, { x: 60, w: 280 }); b.x = 600; }, { scale: true, hold: '.held' });
    await frames(1);
    const [run] = animsOf(el), n = run?.keyframes.length ?? 0;
    expect(n).toBeGreaterThan(20);
    const shown = (kid: HTMLElement, k: { x: number; y: number; w: number; h: number }, i: number): { left: number; wide: number } => {
      const [tx] = xy(run?.keyframes[i]), [sx] = by(run?.keyframes[i]), f = animsOf(kid)[0]?.keyframes[i], [kx] = xy(f), [ks] = by(f), mid = at.x + at.w / 2;
      const left = k.x + k.w / 2 + kx - k.w / 2 * ks;
      return { left: mid + tx + sx * (left - mid), wide: k.w * ks * sx };
    };
    expect([shown(words, a, 0).left, shown(send, b, 0).left]).toEqual([expect.closeTo(120, 6), expect.closeTo(780, 6)]);
    expect([shown(words, a, n - 1).left, shown(send, b, n - 1).left]).toEqual([expect.closeTo(60, 6), expect.closeTo(600, 6)]);
    for (let i = 0; i < n; i++) expect([shown(words, a, i).wide, shown(send, b, i).wide]).toEqual([expect.closeTo(280, 6), expect.closeTo(30, 6)]);
    expect(animsOf(words)[0]?.keyframes.length).toBe(n);
  });
  it('a size change turned back mid-way goes on from the size it is seen at, with its velocity', async () => {
    const at = { x: 0, y: 0, w: 100, h: 20 }, el = boxed(at);
    void flip(el, () => { at.w = 200; }, { scale: true, anchor: 'left' });
    await frames(1);
    const first = animsOf(el)[0];
    if (!first) throw new Error('no first motion');
    first.currentTime = 120;
    const [gap, v] = springAt(springNamed('smooth'), -100, 0, 0.12);
    boxOf(el, () => ({ x: 0, y: 0, w: first.playState === 'idle' ? at.w : 200 + gap, h: 20 }));
    void flip(el, () => { at.w = 100; }, { scale: true });
    await frames(1);
    const second = animsOf(el)[1];
    expect(by(second?.keyframes[0])[0] * 100).toBeCloseTo(200 + gap, 3);
    expect(by(second?.keyframes[1])[0] * 100).toBeCloseTo(100 + springAt(springNamed('smooth'), 100 + gap, v, 1 / 120)[0], 3);
  });
  it('leaves the motion to the compositor, unless one of them has a translate of its own to add to: then all keep step here', async () => {
    const at = { x: 0 }, free = row(at, []), other = row(at, []), placed = row(at, []);
    placed.style.translate = '-50% 0px';
    void flip(free, () => { at.x = 80; });
    await frames(1);
    void flip([other, placed], () => { at.x = 160; });
    await frames(1);
    expect([free, other, placed].map((el) => animsOf(el)[0]?.options.composite)).toEqual(['replace', 'add', 'add']);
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
  it('asked for the dip, a moved row dips too; one that stayed is left alone', async () => {
    document.documentElement.dataset['moves'] = 'dip';
    const at = { x: 0 }, el = row(at, []), calm = row({ x: 5 }, []);
    void flip([el, calm], () => { at.x = 80; });
    await frames(1);
    expect(animsOf(el).map((a) => a.keyframes)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
    expect(animsOf(calm)).toEqual([]);
  });
  it('where the CPU paints, a row is in its new place in the frame of the change, and a motion under way is over', async () => {
    const at = { x: 0 }, el = row(at, []);
    void flip(el, () => { at.x = 80; });
    await frames(1);
    document.documentElement.dataset['moves'] = 'none';
    const done = flip(el, () => { at.x = 160; });
    await frames(1);
    await done;
    expect([at.x, animsOf(el).map((a) => a.playState)]).toEqual([160, ['idle']]);
  });
  it('a row that moves again while it dips goes on with the dip it has, and does not blink again', async () => {
    document.documentElement.dataset['moves'] = 'dip';
    const at = { x: 0 }, el = row(at, []);
    void flip(el, () => { at.x = 80; });
    await frames(3);
    void flip(el, () => { at.x = 160; });
    await frames(1);
    expect(animsOf(el).length).toBe(1);
  });
  it('one that was not shown before does not come flying in, nor one that is put away', async () => {
    const at = { x: 0, y: 0, w: 0, h: 0 }, el = boxed(at), gone = { x: 40, y: 40, w: 50, h: 50 }, other = boxed(gone);
    void flip([el, other], () => { Object.assign(at, { x: 400, y: 300, w: 80, h: 20 }); Object.assign(gone, { x: 0, y: 0, w: 0, h: 0 }); }, { scale: true });
    await frames(1);
    expect([animsOf(el), animsOf(other)]).toEqual([[], []]);
  });
  it('a row taken out by the change is let go', async () => {
    const el = row({ x: 0 }, []);
    const done = flip(el, () => { el.remove(); });
    await frames(1);
    expect(animsOf(el)).toEqual([]);
    await expect(done).resolves.toBeUndefined();
  });
});
