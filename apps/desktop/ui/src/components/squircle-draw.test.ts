import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { squircle } from './squircle';

type Entry = { target: Element; borderBoxSize: { inlineSize: number; blockSize: number }[] };
let report: ((e: Entry[]) => void) | null = null;
let sq: typeof squircle, radius = '12px', declared = '';
const entry = (el: Element, w: number, h: number): Entry => ({ target: el, borderBoxSize: [{ inlineSize: w, blockSize: h }] });
const bound = (tag: string, cls = ''): HTMLElement => {
  const el = document.createElement(tag); if (cls) el.className = cls; else el.setAttribute('data-sq', '');
  document.body.append(el); sq.bind(el); return el;
};
const startAt = (el: Element, x: number, y: number): void => { el.getBoundingClientRect = () => ({ left: x, top: y }) as DOMRect; };
const from = (path: string): [number, number] => { const m = /^path\((?:evenodd, )?"M([-\d.]+) ([-\d.]+)/.exec(path); return [Number(m?.[1]), Number(m?.[2])]; };

beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers();
  radius = '12px'; declared = '';
  vi.stubGlobal('ResizeObserver', class { constructor(fn: (e: Entry[]) => void) { report = fn; } observe(): void { } unobserve(): void { } disconnect(): void { } });
  vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ borderTopLeftRadius: radius, borderTopRightRadius: radius, borderBottomRightRadius: radius, borderBottomLeftRadius: radius, getPropertyValue: (p: string) => (p === '--r-outer' ? declared : '0.6') }) as unknown as CSSStyleDeclaration);
  ({ squircle: sq } = await import('./squircle')); sq.start();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('drawing a corner', () => {
  it('reads every element of a frame before it writes one', () => {
    const log: string[] = [], els = [bound('div'), bound('div')];
    els.forEach((el, i) => {
      el.getBoundingClientRect = () => { log.push('read ' + i); return { left: 0, top: 0 } as DOMRect; };
      const set = el.style.setProperty.bind(el.style);
      el.style.setProperty = (k: string, v: string) => { if (k === '--sq-clip') log.push('write ' + i); set(k, v); };
    });
    report?.(els.map((el) => entry(el, 100, 40)));
    expect(log).toEqual(['read 0', 'read 1', 'write 0', 'write 1']);
  });
  it('an element that becomes a capsule loses its path with the mark: a stale one would still read as its outline', () => {
    const el = bound('div');
    report?.([entry(el, 100, 40)]);
    expect([el.hasAttribute('data-sq-on'), el.style.getPropertyValue('--sq-clip') !== '']).toEqual([true, true]);
    report?.([entry(el, 100, 20)]);
    expect([el.hasAttribute('data-sq-on'), el.style.getPropertyValue('--sq-clip'), el.style.getPropertyValue('--sq-edge')]).toEqual([false, '', '']);
  });
  it('a container hands down the radius it draws when it declares another, and nothing when it declares that one', () => {
    const el = bound('div');
    report?.([entry(el, 100, 40)]);
    expect(el.style.getPropertyValue('--r-outer')).toBe('12px');
    declared = '12px';
    const same = bound('div');
    report?.([entry(same, 100, 40)]);
    expect(same.style.getPropertyValue('--r-outer')).toBe('');
    declared = '';
    const pill = bound('div'); radius = '999px';
    report?.([entry(pill, 100, 40)]);
    expect(pill.style.getPropertyValue('--r-outer'), 'a pill\'s is half its height').toBe('20px');
  });
  it('a radius on its way to another is neither drawn nor handed down: what was read before stays until it has arrived', async () => {
    const el = bound('div');
    report?.([entry(el, 100, 60)]);
    const drawn = el.style.getPropertyValue('--sq-clip');
    let arrive = (): void => undefined;
    const running = [{ transitionProperty: 'border-top-left-radius', finished: new Promise<void>((r) => { arrive = r; }) }];
    el.getAnimations = () => running.splice(0) as unknown as Animation[];
    radius = '17px';
    sq.refresh(); await vi.advanceTimersByTimeAsync(20);
    expect([el.style.getPropertyValue('--sq-clip'), el.style.getPropertyValue('--r-outer')]).toEqual([drawn, '12px']);
    radius = '20px'; arrive(); await vi.advanceTimersByTimeAsync(20);
    expect(el.style.getPropertyValue('--r-outer')).toBe('20px');
    expect(el.style.getPropertyValue('--sq-clip')).not.toBe(drawn);
  });
  it('the path\'s edges stand on device pixels inside the box, and its line is one device pixel thick', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const el = bound('div'); startAt(el, 10.3, 20.6);
    report?.([entry(el, 100, 60)]);
    const [x, y] = from(el.style.getPropertyValue('--sq-clip'));
    const edge = el.style.getPropertyValue('--sq-edge').split('Z').filter((p) => p.includes('M')).map((p) => Number(/M[-\d.]+ ([-\d.]+)/.exec(p)?.[1]));
    expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0);
    expect(((20.6 + y) * 2) % 1).toBeCloseTo(0, 5);
    expect((edge[1] ?? 0) - (edge[0] ?? 0)).toBeCloseTo(0.5, 5);
  });
  it('the focus ring\'s band is built when the element takes the focus, not before', () => {
    const b = bound('button', 'ui-btn');
    report?.([entry(b, 100, 40)]);
    expect(b.style.getPropertyValue('--sq-ring')).toBe('');
    b.focus();
    expect(b.style.getPropertyValue('--sq-ring')).toMatch(/^path\(evenodd/);
  });
  it('a shape that moved by CSS is snapped again as it rests; a fade, a colour or the scrollbar\'s is no move', async () => {
    const el = bound('div'); startAt(el, 0, 0);
    report?.([entry(el, 100, 40)]);
    await vi.advanceTimersByTimeAsync(600);
    const base = sq.stats().snaps, end = async (prop: string): Promise<number> => {
      el.dispatchEvent(Object.assign(new Event('transitionend', { bubbles: true }), { propertyName: prop }));
      await vi.advanceTimersByTimeAsync(50); return sq.stats().snaps - base;
    };
    for (const p of ['opacity', 'background-color', '--sb-a']) expect(await end(p), p).toBe(0);
    expect(await end('transform')).toBe(1);
  });
});
