// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animsOf, fakeFrames, frames } from '../../test/fake-frame';
import type { FakeAnim } from '../../test/fake-frame';

type Spring = typeof import('./spring');
type Motion = typeof import('./motion');
let spring: Spring, motion: Motion;
const F = 1000 / 60;
beforeEach(async () => {
  fakeFrames();
  vi.resetModules();
  spring = await import('./spring'); motion = await import('./motion');
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const paint = (p: 'gpu' | 'cpu'): void => { document.documentElement.dataset['paint'] = p; };
function slide(composite: CompositeOperation = 'replace'): FakeAnim {
  const el = document.createElement('i'); document.body.append(el);
  spring.drive(el, 'k', { from: [120], to: [0], rest: [0.5], spring: spring.springNamed('smooth'), duration: 592, composite, frame: ([x]) => ({ translate: String(x) + 'px' }) });
  return animsOf(el)[0] as FakeAnim;
}

describe('the motion clock', () => {
  it('a motion is one frame in when it is first painted, whatever started it', () => {
    const el = document.createElement('i'), s = slide();
    motion.dipFade(el, 160);
    expect(s.currentTime).toBeCloseTo(F); expect(animsOf(el)[0]?.currentTime).toBeCloseTo(F);
    expect(spring.trackNow(document.body.firstElementChild as Element, 'k')?.value[0]).toBeLessThan(119);
  });
  it('the frame that did the work is not taken from the motion, nor is the one after it', async () => {
    paint('cpu');
    const a = slide();
    await frames(1, 240);
    expect(a.currentTime).toBeCloseTo(2 * F);
    await frames(1, 180);
    expect(a.currentTime).toBeCloseTo(3 * F);
  });
  it('a slow frame later takes at most 56 ms of a slide and 32 of a fade, and a quick one its own time', async () => {
    paint('cpu');
    const a = slide(), el = document.createElement('i');
    motion.dipFade(el, 160);
    await frames(2);
    await frames(1, 100);
    expect([a.currentTime, animsOf(el)[0]?.currentTime]).toEqual([expect.closeTo(3 * F + 56), expect.closeTo(3 * F + 32)]);
    await frames(1, 8);
    expect(a.currentTime).toBeCloseTo(3 * F + 64);
  });
  it('at 150 ms a frame a slide still shows many places, and is over within two seconds', async () => {
    paint('cpu');
    const a = slide(), seen = new Set<number>();
    for (let i = 0; i < 60 && a.playState === 'paused'; i++) { seen.add(a.currentTime); await frames(1, 150); }
    expect(a.playState).toBe('finished');
    expect(seen.size).toBeGreaterThanOrEqual(10);
    expect(seen.size * 150).toBeLessThan(2000);
  });
  it('the compositor takes over once the heavy frames are painted; a motion added to the element\'s own stays here', async () => {
    const a = slide(), added = slide('add');
    await frames(1, 240);
    expect(a.playState).toBe('paused');
    await frames(1);
    expect([a.playState, added.playState]).toEqual(['running', 'paused']);
    await frames(1);
    expect(added.currentTime).toBeCloseTo(4 * F);
  });
  it('motions started together keep step', async () => {
    paint('cpu');
    const a = slide(), b = slide();
    await frames(3, 70);
    expect(a.currentTime).toBe(b.currentTime);
  });
  it('ends a motion whose delay was set after it started at its own end', async () => {
    paint('cpu');
    const el = document.createElement('i');
    motion.dipFade(el, 100).effect?.updateTiming({ delay: 100 });
    const a = animsOf(el)[0] as FakeAnim;
    await frames(8);
    expect(a.playState).toBe('paused');
    await frames(6);
    expect(a.playState).toBe('finished');
  });
  it('arrives at once when nobody can see it', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    expect(slide().playState).toBe('finished');
  });
  it('arrives when the window is hidden under it', () => {
    const a = slide();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(a.playState).toBe('finished');
  });
  it('leaves alone what someone else stopped or took over', async () => {
    const a = slide(), b = slide();
    a.cancel(); b.reverse();
    await frames(2);
    expect([a.playState, b.playState, b.currentTime]).toEqual(['idle', 'running', F]);
    const c = slide();
    c.pause(); c.currentTime = 190;
    await frames(2);
    expect([c.playState, c.currentTime]).toEqual(['paused', 190]);
  });
});
