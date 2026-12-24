// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import type { ToWorker } from './protocol';

const sent: ToWorker[] = [];
let resized: ((es: Array<{ target: Element; contentRect: { width: number } }>) => void) | null = null;
let fromWorker: ((e: { data: unknown }) => void) | null = null;
beforeAll(async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g['Worker'] = class { onmessage: ((e: { data: unknown }) => void) | null = null; onerror = null;
    postMessage(m: ToWorker[]): void { fromWorker = (e): void => { this.onmessage?.(e); }; if (m[0]?.t === 'init') queueMicrotask(() => this.onmessage?.({ data: { t: 'ready', ok: true, statics: { observedAttributes: ['color', 'eye-color', 'static', 'size'], bodyShapes: [], eyeShapes: [], reactions: [], emotes: [] } } })); else sent.push(...m); }
    terminate(): void { } };
  g['OffscreenCanvas'] = class {};
  g['matchMedia'] = (): object => ({ matches: false, addEventListener(): void { }, addListener(): void { } });
  (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)['transferControlToOffscreen'] = (): object => ({});
  g['ResizeObserver'] = class { constructor(fn: typeof resized) { resized = fn; } observe(): void { } unobserve(): void { } };
  g['IntersectionObserver'] = class { observe(): void { } unobserve(): void { } };
  const { setupOrbs } = await import('./host');
  expect(await setupOrbs()).toBe('worker');
});

describe('colours of an orb made where it is not drawn', () => {
  it('are resolved again once it is drawn, and not before', async () => {
    const o = document.createElement('orb-avatar');
    o.setAttribute('color', '#42424d'); o.setAttribute('eye-color', 'var(--bg-2)'); o.setAttribute('static', '');
    let drawn = false;
    o.getClientRects = (): DOMRectList => (drawn ? [{}] : []) as unknown as DOMRectList;
    document.body.append(o);
    await Promise.resolve();
    const colours = (): string[] => sent.filter((m) => m.t === 'attr' && (m as { name?: string }).name === 'eye-color').map((m) => String((m as { value?: unknown }).value));
    resized?.([{ target: o, contentRect: { width: 0 } }]);
    await Promise.resolve();
    expect(colours()).toEqual([]);
    drawn = true;
    resized?.([{ target: o, contentRect: { width: 28 } }]);
    await Promise.resolve();
    expect(colours()).toHaveLength(1);
    resized?.([{ target: o, contentRect: { width: 28 } }]);
    await Promise.resolve();
    expect(colours()).toHaveLength(1);
  });
});

describe('orbs connected in one task', () => {
  it('read no style while the page writes, and send their colours resolved', async () => {
    const real = window.getComputedStyle.bind(window);
    let reads = 0;
    window.getComputedStyle = ((e: Element, p?: string | null) => { reads++; return real(e, p); }) as typeof window.getComputedStyle;
    try {
      sent.length = 0;
      for (let i = 0; i < 3; i++) { const o = document.createElement('orb-avatar'); o.setAttribute('color', 'red'); o.setAttribute('eye-color', 'blue'); document.body.append(o); }
      expect(reads).toBe(0);
      await Promise.resolve();
      const makes = sent.filter((m) => m.t === 'make') as Array<Extract<ToWorker, { t: 'make' }>>;
      expect(makes).toHaveLength(3);
      for (const m of makes) { expect(m.attrs['color']).toBe('rgb(255, 0, 0)'); expect(m.attrs['eye-color']).toBe('rgb(0, 0, 255)'); expect(typeof m.style.color).toBe('string'); }
    } finally { window.getComputedStyle = real; }
  });
  it('write every probe of a round before they read one: a read between two writes restyles the page for each orb', async () => {
    const orbs = [0, 1, 2].map(() => { const o = document.createElement('orb-avatar'); o.setAttribute('color', 'red'); return o as unknown as HTMLElement & { probe(v: string): void; probed(): string }; });
    const log: string[] = [];
    for (const o of orbs) {
      const p = o.probe.bind(o), r = o.probed.bind(o);
      o.probe = (v) => { log.push('write'); p(v); }; o.probed = () => { log.push('read'); return r(); };
      document.body.append(o);
    }
    await Promise.resolve();
    expect(log).toEqual(['write', 'write', 'write', 'read', 'read', 'read']);
  });
});

describe('the page\'s canvas of an orb', () => {
  it('stands on whole device pixels wherever the orb is, as wide as its backing store', async () => {
    const o = document.createElement('orb-avatar') as unknown as HTMLElement & { snap(): void };
    document.body.append(o); await Promise.resolve();
    o.getBoundingClientRect = () => ({ left: 10.3, top: 20.7, width: 28, height: 28 }) as DOMRect;
    resized?.([{ target: o, contentRect: { width: 28 } }]);
    const c = o.shadowRoot?.querySelector('canvas') as HTMLCanvasElement, px = (v: string): number => parseFloat(v);
    expect([px(c.style.left) + 10.3, px(c.style.top) + 20.7, px(c.style.width)].map((v) => Math.abs(v - Math.round(v)) < 1e-6)).toEqual([true, true, true]);
    expect(px(c.style.width)).toBeGreaterThan(28);
  });
});

describe('orbsDrawn', () => {
  const frame = (): Promise<void> => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); });
  it('settles once each sized orb under the scope has its first frame from the worker, a frame later', async () => {
    const { orbsDrawn } = await import('./host');
    const box = document.createElement('div'); document.body.append(box);
    const a = document.createElement('orb-avatar'), b = document.createElement('orb-avatar');
    box.append(a, b);
    await Promise.resolve();
    resized?.([{ target: a, contentRect: { width: 40 } }, { target: b, contentRect: { width: 40 } }]);
    let got: boolean | null = null;
    void orbsDrawn(box, 5000).then((v) => { got = v; });
    await frame();
    const id = (o: Element): number => (o as unknown as { _id: number })._id;
    fromWorker?.({ data: { t: 'drawn', id: id(a) } });
    await frame(); await frame();
    expect(got).toBe(null);
    fromWorker?.({ data: { t: 'drawn', id: id(b) } });
    await frame(); await frame(); await frame();
    expect(got).toBe(true);
  });
  it('gives up after its wait when the worker never draws', async () => {
    const { orbsDrawn } = await import('./host');
    const box = document.createElement('div'); document.body.append(box);
    const a = document.createElement('orb-avatar'); box.append(a);
    await Promise.resolve();
    resized?.([{ target: a, contentRect: { width: 40 } }]);
    expect(await orbsDrawn(box, 30)).toBe(false);
  });
});
