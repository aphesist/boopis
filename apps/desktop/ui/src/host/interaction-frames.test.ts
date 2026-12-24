// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createProbe, interactionOn, lastInteraction, startInteractionProbe, stopInteractionProbe } from './interaction-frames';

function fakeFrames(): { deps: Parameters<typeof createProbe>[0]; frame: (dt: number) => void; queued: () => number; hide: (v: boolean) => void } {
  let now = 1000, nextId = 0, hidden = false;
  const queue = new Map<number, (t: number) => void>();
  return {
    deps: { raf: (cb) => { queue.set(++nextId, cb); return nextId; }, cancel: (id) => { queue.delete(id); }, hidden: () => hidden },
    frame(dt) { now += dt; const run = [...queue.values()]; queue.clear(); for (const cb of run) cb(now); },
    queued: () => queue.size,
    hide: (v) => { hidden = v; }
  };
}

const WINDOW_MS = 1000;

describe('the interaction probe', () => {
  it('queues nothing until an input, and nothing once its window is over', () => {
    const f = fakeFrames(), p = createProbe(f.deps);
    expect(f.queued()).toBe(0);
    expect(p.last()).toBeNull();
    p.input();
    expect(f.queued()).toBe(1);
    for (let t = 0; t < WINDOW_MS; t += 16) f.frame(16);
    f.frame(16);
    expect(f.queued()).toBe(0);
    expect(p.last()).not.toBeNull();
    f.frame(16); f.frame(16);
    expect(f.queued()).toBe(0);
  });
  it('reports p95, the slowest frame and the frames over 20 ms for the window', () => {
    const f = fakeFrames(), p = createProbe(f.deps);
    p.input();
    f.frame(16);
    const deltas = [...Array<number>(38).fill(16), 45, 30, 17, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16];
    for (const d of deltas) f.frame(d);
    const last = p.last();
    expect(last?.max).toBe(45);
    expect(last?.over20).toBe(2);
    expect(last?.p95).toBeGreaterThanOrEqual(16);
    expect(last?.frames).toBeGreaterThan(40);
  });
  it('a newer input starts the window again, and the old frames are not counted', () => {
    const f = fakeFrames(), p = createProbe(f.deps);
    p.input(); f.frame(16); f.frame(100);
    p.input();
    expect(f.queued()).toBe(1);
    f.frame(16);
    for (let t = 0; t < WINDOW_MS + 32; t += 16) f.frame(16);
    expect(p.last()?.max).toBe(16);
    expect(p.last()?.over20).toBe(0);
  });
  it('drops a window in progress when the page is hidden, and ignores input while hidden', () => {
    const f = fakeFrames(), p = createProbe(f.deps);
    p.input(); f.frame(16);
    p.hide();
    expect(f.queued()).toBe(0);
    expect(p.last()).toBeNull();
    f.hide(true);
    p.input();
    expect(f.queued()).toBe(0);
  });
  it('tells a listener when a window ends, and stops when it is removed', () => {
    const f = fakeFrames(), p = createProbe(f.deps);
    let calls = 0;
    const off = p.onDone(() => { calls++; });
    p.input(); for (let t = 0; t < WINDOW_MS + 32; t += 16) f.frame(16);
    expect(calls).toBe(1);
    off();
    p.input(); for (let t = 0; t < WINDOW_MS + 32; t += 16) f.frame(16);
    expect(calls).toBe(1);
  });
});

describe('switching the measuring on and off', () => {
  it('listens to nothing until it is switched on, and switching off detaches it', () => {
    const add = vi.spyOn(window, 'addEventListener'), remove = vi.spyOn(window, 'removeEventListener');
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    window.dispatchEvent(new Event('pointerdown'));
    expect(raf).not.toHaveBeenCalled();
    expect(interactionOn()).toBe(false);
    startInteractionProbe();
    expect(interactionOn()).toBe(true);
    expect(add.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['pointerdown', 'keydown']));
    window.dispatchEvent(new Event('pointerdown'));
    expect(raf).toHaveBeenCalledTimes(1);
    stopInteractionProbe();
    expect(interactionOn()).toBe(false);
    expect(lastInteraction()).toBeNull();
    expect(remove.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['pointerdown', 'keydown']));
    window.dispatchEvent(new Event('pointerdown')); window.dispatchEvent(new KeyboardEvent('keydown'));
    expect(raf).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
  it('never holds an input up, and lets a window go when the page is hidden', () => {
    const add = vi.spyOn(window, 'addEventListener'), cancel = vi.spyOn(window, 'cancelAnimationFrame').mockReturnValue(undefined);
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(7);
    startInteractionProbe();
    for (const [type, , o] of add.mock.calls) if (type === 'pointerdown' || type === 'keydown') expect(o).toMatchObject({ passive: true });
    window.dispatchEvent(new Event('pointerdown'));
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(cancel).toHaveBeenCalledWith(7);
    vi.restoreAllMocks();
    stopInteractionProbe();
  });
});
