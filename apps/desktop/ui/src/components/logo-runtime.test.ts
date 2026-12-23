// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installLogoRuntime } from './logo-runtime';
import type { LogoInternals } from './logo-runtime';

let now = 0, frames: Array<(t: number) => void> = [], drawn = 0;
let timers: Array<{ id: number; at: number; fn: () => void }> = [], id = 0;
const FRAME = 1000 / 60;

beforeAll(async () => {
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => frames.push(f));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined }));
  window.requestAnimationFrame = requestAnimationFrame; window.matchMedia = matchMedia;
  await import('../../vendor/boopis-logo.js');
  expect(installLogoRuntime()).toBe(true);
  expect(installLogoRuntime()).toBe(true);
});
beforeEach(() => {
  now = 1000; frames = []; timers = []; drawn = 0; document.body.replaceChildren();
  let seed = 7; vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(window, 'setTimeout').mockImplementation(((fn: () => void, ms = 0) => { timers.push({ id: ++id, at: now + ms, fn }); return id; }) as unknown as typeof window.setTimeout);
  vi.spyOn(window, 'clearTimeout').mockImplementation(((t: number) => { timers = timers.filter((x) => x.id !== t); }) as typeof window.clearTimeout);
});
function step(): void {
  now += FRAME;
  for (const t of timers.filter((x) => x.at <= now)) { timers = timers.filter((x) => x !== t); t.fn(); }
  const q = frames; frames = [];
  if (q.length) drawn++;
  for (const f of q) f(now);
}
const path = (o: LogoInternals): number[] => ((o._layers[o._layer]?.dl ?? '') + ' ' + (o._layers[o._layer]?.dr ?? '')).match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
function put(attrs: string, em: number): LogoInternals {
  document.body.innerHTML = '<boopis-logo mark ' + attrs + ' style="font-size:' + em + 'px"></boopis-logo>';
  const o = document.body.firstElementChild as LogoInternals; o._em = em;
  return o;
}

describe('a logo at rest', () => {
  for (const [em, most] of [[14, 0.35], [44, 0.6]] as const) {
    it('draws only the frames that move it, at ' + em + ' px, and still glances and blinks', () => {
      const o = put('', em);
      let shown: number[] = [], last = now, blinks = 0, was = o._blinkAt, slowest = 0, reach = 0, glance = o._h.idNext;
      for (let i = 0; i < 60 * 30; i++) {
        const n = drawn; step();
        if (drawn === n) continue;
        const p = path(o), moved = shown.length === p.length ? Math.max(...p.map((v, k) => Math.abs(v - (shown[k] ?? 0)))) * em / 1000 : 0;
        if (now - last > 1.5 * FRAME && o._blinkAt === was && o._h.idNext === glance) slowest = Math.max(slowest, moved);
        glance = o._h.idNext;
        reach = Math.max(reach, Math.abs(o._h.ey));
        if (o._blinkAt !== was) { was = o._blinkAt; blinks++; }
        shown = p; last = now;
      }
      expect(drawn / (60 * 30)).toBeLessThan(most);
      expect(slowest, 'px moved across a rest').toBeLessThan(1 / 12);
      expect(blinks).toBeGreaterThan(5);
      expect(reach).toBeGreaterThan(0.1);
    });
  }
  it('asked to change, it moves on the next frame', () => {
    const o = put('', 14);
    for (let i = 0; i < 600 && frames.length; i++) step();
    expect(frames).toHaveLength(0);
    (o as unknown as { morph(s: string): void }).morph('happy');
    expect(frames).toHaveLength(1);
    step(); expect(o._tp).toBeLessThan(0.1);
    for (let i = 0; i < 6; i++) step();
    expect(o._tp).toBeLessThan(1);
  });
  it('a still logo, or one out of the page, asks for nothing', () => {
    put('still', 14);
    for (let i = 0; i < 30; i++) step();
    expect([frames.length, timers.length]).toEqual([0, 0]);
    const o = put('', 14);
    for (let i = 0; i < 600 && frames.length; i++) step();
    o.remove();
    for (let i = 0; i < 60; i++) step();
    expect([frames.length, timers.length]).toEqual([0, 0]);
  });
});
