// @vitest-environment jsdom
/* A still orb made in a closed <dialog>: WebKitGTK answers a stale colour for an element that is not drawn, so its colours are resolved
   again once it is drawn (the New bot popup's shapes lost their eyes in 0.1.10 QA). */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ToWorker } from './protocol';

const sent: ToWorker[] = [];
let resized: ((es: Array<{ target: Element; contentRect: { width: number } }>) => void) | null = null;
beforeAll(async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g['Worker'] = class { onmessage: ((e: { data: unknown }) => void) | null = null; onerror = null;
    postMessage(m: ToWorker[]): void { if (m[0]?.t === 'init') queueMicrotask(() => this.onmessage?.({ data: { t: 'ready', ok: true } })); else sent.push(...m); }
    terminate(): void { /* nothing to stop */ } };
  g['OffscreenCanvas'] = class {};
  g['matchMedia'] = (): object => ({ matches: false, addEventListener(): void { /* still */ }, addListener(): void { /* still */ } });
  (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)['transferControlToOffscreen'] = (): object => ({});
  g['ResizeObserver'] = class { constructor(fn: typeof resized) { resized = fn; } observe(): void { /* driven by hand */ } unobserve(): void { /* nothing */ } };
  g['IntersectionObserver'] = class { observe(): void { /* nothing */ } unobserve(): void { /* nothing */ } };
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
