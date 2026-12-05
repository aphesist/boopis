import { afterEach, describe, expect, it, vi } from 'vitest';
import { squircle } from './squircle';

/* jsdom has no layout: a ResizeObserver that reports the sizes a test gives it, and the radii the element declares */
type Entry = { target: Element; borderBoxSize: { inlineSize: number; blockSize: number }[] };
let cb: ((e: Entry[]) => void) | null = null;
class FakeRO { constructor(fn: (e: Entry[]) => void) { cb = fn; } observe(): void { /* sized by the test */ } unobserve(): void { /* */ } disconnect(): void { /* */ } }
const size = (el: Element, w: number, h: number): void => { cb?.([{ target: el, borderBoxSize: [{ inlineSize: w, blockSize: h }] }]); };

afterEach(() => { document.body.replaceChildren(); });

describe('binding', () => {
  it('writes the path of a bound button and clips only leaf controls', () => {
    vi.stubGlobal('ResizeObserver', FakeRO);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ borderTopLeftRadius: '12px', borderTopRightRadius: '12px', borderBottomRightRadius: '12px', borderBottomLeftRadius: '12px', getPropertyValue: () => '0.6' }) as unknown as CSSStyleDeclaration);
    squircle.start();
    const btn = document.createElement('button'); btn.className = 'ui-btn';
    const card = document.createElement('div'); card.setAttribute('data-sq', '');
    const asked = document.createElement('div'); asked.setAttribute('data-sq', ''); asked.setAttribute('data-sq-mode', 'clip');
    document.body.append(btn, card, asked);
    squircle.bind(btn); squircle.bind(card); squircle.bind(asked);
    expect(btn.dataset['sqMode']).toBe('clip');
    expect(card.dataset['sqMode']).toBe('frame');
    expect(asked.dataset['sqMode']).toBe('frame');   /* clip is for leaf controls only, whoever asks */
    size(btn, 100, 40);
    expect(btn.hasAttribute('data-sq-on')).toBe(true);
    expect(btn.style.getPropertyValue('--sq-clip')).toMatch(/^path\("M/);
    expect(btn.style.getPropertyValue('--sq-edge')).toMatch(/^path\(evenodd/);
    const first = btn.style.getPropertyValue('--sq-clip');
    size(btn, 100, 40);
    expect(btn.style.getPropertyValue('--sq-clip')).toBe(first);
    size(btn, 120, 40);
    expect(btn.style.getPropertyValue('--sq-clip')).not.toBe(first);
    expect(squircle.stats().bound).toBe(3);
    expect(squircle.stats().cached).toBeGreaterThan(1);
  });
  it('leaves a capsule to the browser', () => {
    const pill = document.createElement('button'); pill.className = 'ui-btn';
    document.body.append(pill);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ borderTopLeftRadius: '999px', borderTopRightRadius: '999px', borderBottomRightRadius: '999px', borderBottomLeftRadius: '999px', getPropertyValue: () => '0.6' }) as unknown as CSSStyleDeclaration);
    squircle.bind(pill);
    size(pill, 80, 24);
    expect(pill.hasAttribute('data-sq-on')).toBe(false);
  });
  it('draws a left and a right concave flare of one size each its own way', () => {
    /* once drawn, a flare's own radii read 0 (it is clipped instead), so its side must be in the path's cache key, or the
       right flare takes the left one's path (the owner's report: Typewriter's right corner curved the wrong way) */
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ borderTopLeftRadius: '0px', borderTopRightRadius: '0px', borderBottomRightRadius: '0px', borderBottomLeftRadius: '0px', getPropertyValue: () => '', transitionProperty: 'none', transitionDuration: '0s' }) as unknown as CSSStyleDeclaration);
    const left = document.createElement('div'); left.className = 'ui-concave'; left.setAttribute('data-at', 'tl');
    const right = document.createElement('div'); right.className = 'ui-concave'; right.setAttribute('data-at', 'tr');
    document.body.append(left, right);
    squircle.bind(left); squircle.bind(right);
    size(left, 36, 36); size(right, 36, 36);
    const l = left.style.getPropertyValue('--sq-clip'), r = right.style.getPropertyValue('--sq-clip');
    expect(l).toMatch(/^path\("M0 0L36 0/);
    expect(r).toMatch(/^path\("M36 0L0 0/);
  });
  it('lets go of an element that is unbound', () => {
    const el = document.createElement('div'); el.setAttribute('data-sq', '');
    document.body.append(el);
    squircle.bind(el);
    squircle.unbind(el);
    expect(el.hasAttribute('data-sq-mode')).toBe(false);
    expect(squircle.stats().bound).toBeLessThan(3);
  });
});

describe('re-snapping after a scroll (L-scroll-5)', () => {
  /* WebKitGTK and Chromium have `scrollend`; an engine without it falls back to 120 ms after the last scroll. Fresh module each time, since the branch is taken at start */
  const run = async (withScrollend: boolean): Promise<() => number> => {
    vi.resetModules(); vi.useFakeTimers();
    vi.stubGlobal('ResizeObserver', FakeRO);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ borderTopLeftRadius: '12px', borderTopRightRadius: '12px', borderBottomRightRadius: '12px', borderBottomLeftRadius: '12px', getPropertyValue: () => '0.6' }) as unknown as CSSStyleDeclaration);
    const w = window as unknown as Record<string, unknown>;
    if (withScrollend) w['onscrollend'] = null; else delete w['onscrollend'];
    const { squircle: sq } = await import('./squircle');
    sq.start();
    const card = document.createElement('div'); card.setAttribute('data-sq', ''); document.body.append(card);
    sq.bind(card); size(card, 200, 80);
    let top = 10; vi.spyOn(card, 'getBoundingClientRect').mockImplementation(() => ({ left: 0, top, width: 200, height: 80, right: 200, bottom: top + 80, x: 0, y: top, toJSON: () => ({}) }) as DOMRect);
    await vi.advanceTimersByTimeAsync(600);
    const base = sq.stats().snaps;
    top = 33.3;
    for (let i = 0; i < 5; i++) { document.dispatchEvent(new Event('scroll')); await vi.advanceTimersByTimeAsync(30); }
    if (withScrollend) document.dispatchEvent(new Event('scrollend'));
    return () => sq.stats().snaps - base;
  };
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('without scrollend: none while it scrolls, one re-snap 120 ms after the last of five scrolls', async () => {
    const snaps = await run(false);
    await vi.advanceTimersByTimeAsync(80);
    expect(snaps()).toBe(0);
    await vi.advanceTimersByTimeAsync(60);
    expect(snaps()).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(snaps()).toBe(1);
  });
  it('with scrollend: the scrolls re-snap nothing, the scroll end once', async () => {
    const snaps = await run(true);
    await vi.advanceTimersByTimeAsync(60);
    expect(snaps()).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(snaps()).toBe(1);
  });
});
