// @vitest-environment jsdom
/* ScrollFrame at the kit's two unit levels: props to markup, then the mirrored flags, the look check and a sticky header's height.
   Placement is the lab's to see, in a browser. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '../index';
import { update } from '../../scroll-edges';
import { contract } from './scroll-frame';
import { applyEdgeLook, detectEdgeLook, edgeLook, forgetEdgeLook } from './look';
import type { LookEnv } from './look';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
beforeEach(() => { document.body.replaceChildren(); document.documentElement.removeAttribute('data-edge-look'); forgetEdgeLook(); });
afterEach(() => { vi.unstubAllGlobals(); forgetEdgeLook(); });

describe('story: ScrollFrame', () => {
  it('draws the component its contract names, a scroller and two edges beside it', () => {
    const f = put(kit.scrollFrame({ body: '<p>hi</p>' }));
    expect(f.matches('[data-kit="ScrollFrame"]')).toBe(true);
    expect(contract.name).toBe('ScrollFrame');
    expect([...f.children].map((c) => c.getAttribute('data-kit-part'))).toEqual(['Scroller', 'Edges']);
    expect([...f.querySelectorAll('[data-edge]')].map((e) => e.getAttribute('data-edge'))).toEqual(['top', 'bottom']);
    expect(kit.frameScroller(f)?.innerHTML).toBe('<p>hi</p>');
  });
  it('the scroller is a kit scroll area that draws no fade of its own (no mask on it, R5)', () => {
    const sc = kit.frameScroller(put(kit.scrollFrame({ stable: true, inset: 'end' })));
    expect(sc?.className.split(' ')).toEqual(['k7-sframe__scroller', 'ui-scroll', 'ui-scroll--stable', 'ui-scroll--inset-end']);
  });
  it('each edge holds three blur bands and a tint; the edges are hidden from the reader', () => {
    const f = put(kit.scrollFrame({}));
    for (const e of f.querySelectorAll('[data-edge]')) {
      expect(e.querySelectorAll('.k7-sframe__band')).toHaveLength(3);
      expect(e.querySelectorAll('.k7-sframe__tint')).toHaveLength(1);
    }
    expect(f.querySelector('.k7-sframe__edges')?.getAttribute('aria-hidden')).toBe('true');
  });
  it('the ground, a forced look, the composer zone and a sticky header are attributes', () => {
    const f = put(kit.scrollFrame({ ground: 'pane', look: 'blur', foot: 'calc(68px + var(--sp-5))', sticky: '.head' }));
    expect([f.dataset['frameGround'], f.dataset['look'], f.dataset['sticky']]).toEqual(['pane', 'blur', '.head']);
    expect(f.hasAttribute('data-foot')).toBe(true);
    expect((f.querySelector('.k7-sframe__edges') as HTMLElement).style.getPropertyValue('--sframe-foot')).toBe('calc(68px + var(--sp-5))');
    const d = put(kit.scrollFrame({ look: 'auto' }));
    expect([d.dataset['frameGround'], d.hasAttribute('data-look'), d.hasAttribute('data-foot')]).toEqual(['room', false, false]);
  });
  it('a surface that is the frame keeps its handles on it, the scroller\'s class is added to, and a bar-less scroller says so', () => {
    const f = put(kit.scrollFrame({ class: 'k7-dock__panel', frameAttrs: { 'data-open': 'card' }, attrs: { class: 'k7-dock__scroll', id: 'x' }, bare: true, ground: 'side' }));
    expect([f.dataset['open'], f.dataset['bare'], f.dataset['frameGround']]).toEqual(['card', '', 'side']);
    const sc = kit.frameScroller(f);
    expect([sc?.id, sc?.className.split(' ')]).toEqual(['x', ['k7-sframe__scroller', 'ui-scroll', 'ui-scroll--bare', 'k7-dock__scroll']]);
  });
  it('a scroller of text alone gets a name and a tab stop', () => {
    const sc = kit.frameScroller(put(kit.scrollFrame({ label: 'Shortcuts' })));
    expect([sc?.getAttribute('role'), sc?.getAttribute('aria-label'), sc?.getAttribute('tabindex')]).toEqual(['region', 'Shortcuts', '0']);
  });
});

/* the scroller's geometry by hand: jsdom has no layout */
function geo(el: HTMLElement, g: { scrollTop: number; scrollHeight: number; clientHeight: number }): void {
  for (const [k, v] of Object.entries(g)) Object.defineProperty(el, k, { configurable: true, value: v });
}

/* a ResizeObserver that records what it watches and lets a test report a size */
function fakeRO(): { seen: Element[]; gone: Element[]; size(t: Element, h: number): void } {
  const out = { seen: [] as Element[], gone: [] as Element[], cb: null as ResizeObserverCallback | null, size(t: Element, h: number): void {
    out.cb?.([{ target: t, borderBoxSize: [{ blockSize: h, inlineSize: 300 }], contentRect: { height: h } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
  } };
  vi.stubGlobal('ResizeObserver', class { constructor(c: ResizeObserverCallback) { out.cb = c; } observe(t: Element): void { out.seen.push(t); } unobserve(t: Element): void { out.gone.push(t); } disconnect(): void { /* none */ } });
  return out;
}
const settle = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

describe('scene: ScrollFrame', () => {
  it('an edge shows only while content lies beyond it: the scroll area\'s flags are mirrored on the frame', () => {
    const f = put(kit.scrollFrame({ body: '<p>x</p>' }));
    const sc = kit.frameScroller(f) as HTMLElement;
    const flags = (): string[] => ['top', 'bottom'].filter((k) => f.hasAttribute('data-more-' + k));
    geo(sc, { scrollTop: 0, scrollHeight: 600, clientHeight: 200 }); update(sc);
    expect(flags()).toEqual(['bottom']);
    geo(sc, { scrollTop: 200, scrollHeight: 600, clientHeight: 200 }); update(sc);
    expect(flags()).toEqual(['top', 'bottom']);
    geo(sc, { scrollTop: 400, scrollHeight: 600, clientHeight: 200 }); update(sc);
    expect(flags()).toEqual(['top']);
    geo(sc, { scrollTop: 0, scrollHeight: 200, clientHeight: 200 }); update(sc);
    expect(flags()).toEqual([]);
  });
  it('a scroller outside a frame keeps its flags to itself', () => {
    const box = document.createElement('div'), sc = document.createElement('div');
    sc.className = 'ui-scroll'; box.append(sc); put(box);
    geo(sc, { scrollTop: 10, scrollHeight: 600, clientHeight: 200 }); update(sc);
    expect([sc.hasAttribute('data-more-top'), box.hasAttribute('data-more-top')]).toEqual([true, false]);
  });
  it('the top edge sits under a sticky header: its height from the observer\'s own sizes', () => {
    const seen: Array<[Element, ResizeObserverOptions | undefined]> = [];
    let cb: ResizeObserverCallback = () => undefined;
    vi.stubGlobal('ResizeObserver', class { constructor(c: ResizeObserverCallback) { cb = c; } observe(t: Element, o?: ResizeObserverOptions): void { seen.push([t, o]); } unobserve(): void { /* none */ } disconnect(): void { /* none */ } });
    const f = put(kit.scrollFrame({ sticky: '.head', body: '<div class="head">Shortcuts</div><p>x</p>' }));
    const head = f.querySelector('.head') as Element;
    expect(seen).toEqual([[head, { box: 'border-box' }]]);
    cb([{ target: head, borderBoxSize: [{ blockSize: 41.5, inlineSize: 300 }], contentRect: { height: 20 } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
    expect(f.style.getPropertyValue('--sframe-top')).toBe('41.5px');
  });
  it('a header that arrives with its content after the frame is drawn is found and watched', async () => {
    const ro = fakeRO();
    const f = put(kit.scrollFrame({ sticky: '.head' }));
    expect(ro.seen).toEqual([]);
    const sc = kit.frameScroller(f) as HTMLElement;
    const head = document.createElement('div'); head.className = 'head';
    const p = document.createElement('p'); p.textContent = 'x';
    sc.append(head, p); await settle();
    expect(ro.seen).toEqual([head]);
    ro.size(head, 36);
    expect(f.style.getPropertyValue('--sframe-top')).toBe('36px');
  });
  it('a replaced header: the old one is let go, the new one watched; with none the top edge goes back to the scroller\'s edge', async () => {
    const ro = fakeRO();
    const f = put(kit.scrollFrame({ sticky: '.head', body: '<div class="head">A</div><p>x</p>' }));
    const sc = kit.frameScroller(f) as HTMLElement, old = sc.querySelector('.head') as HTMLElement;
    ro.size(old, 40);
    const next = document.createElement('div'); next.className = 'head';
    old.replaceWith(next); await settle();
    expect([ro.seen, ro.gone]).toEqual([[old, next], [old]]);
    ro.size(old, 99);   /* a late size of the old header changes nothing */
    expect(f.style.getPropertyValue('--sframe-top')).toBe('40px');
    ro.size(next, 52);
    expect(f.style.getPropertyValue('--sframe-top')).toBe('52px');
    next.remove(); await settle();
    expect([ro.gone, f.style.getPropertyValue('--sframe-top')]).toEqual([[old, next], '']);
  });
  it('the header\'s inset (the scroller\'s top padding, as the dock panel has) is added to the top edge\'s offset', () => {
    const f = put(kit.scrollFrame({ sticky: '.head', stickyInset: 'var(--sp-2)', foot: '40px' }));
    expect([f.style.getPropertyValue('--sframe-inset'), (f.querySelector('.k7-sframe__edges') as HTMLElement).style.getPropertyValue('--sframe-foot')]).toEqual(['var(--sp-2)', '40px']);
    expect(put(kit.scrollFrame({ stickyInset: '8px' })).hasAttribute('style')).toBe(false);   /* no header, no inset */
  });
});

/* an engine described by what the check reads */
const env = (accepts: boolean, composites: boolean | null): LookEnv => ({
  CSS: { supports: (p: string) => accepts && /backdrop-filter$/.test(p) },
  matchMedia: composites === null ? undefined : (q: string) => ({ matches: q === '(-webkit-transform-3d)' && composites })
});

describe('scene: the edge look check', () => {
  it('blur only where the engine accepts backdrop-filter and composites (WebKitGTK GL, Chromium)', () => {
    expect(detectEdgeLook(env(true, true))).toBe('blur');
  });
  it('strip where it accepts the property but cannot composite (WebKitGTK with the DMABUF renderer off draws nothing)', () => {
    expect(detectEdgeLook(env(true, false))).toBe('strip');
  });
  it('strip where it does not accept backdrop-filter, or the check cannot run', () => {
    expect(detectEdgeLook(env(false, true))).toBe('strip');
    expect(detectEdgeLook(env(true, null))).toBe('strip');
    expect(detectEdgeLook({})).toBe('strip');
    expect(detectEdgeLook({ CSS: { supports: () => { throw new Error('no'); } } })).toBe('strip');
  });
  it('never reads the user agent', () => {
    const src = readFileSync(join(__dirname, 'look.ts'), 'utf8');
    expect(src).not.toMatch(/userAgent|navigator/);
  });
  it('is checked once a session and said on the root, which every frame without a forced look follows', () => {
    const mm = vi.fn((q: string) => ({ matches: q === '(-webkit-transform-3d)' }));
    vi.stubGlobal('matchMedia', mm);
    vi.stubGlobal('CSS', { supports: () => true });
    expect([edgeLook(), edgeLook()]).toEqual(['blur', 'blur']);
    expect(mm).toHaveBeenCalledTimes(1);
    put(kit.scrollFrame({}));
    expect(document.documentElement.getAttribute('data-edge-look')).toBe('blur');
    expect(applyEdgeLook()).toBe('blur');
    expect(mm).toHaveBeenCalledTimes(1);
  });
});

describe('scene: the look\'s CSS keeps R1 and R5', () => {
  const css = readFileSync(join(__dirname, 'scroll-frame.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('masks only the bands, never the scroller or the frame', () => {
    const masked = [...css.matchAll(/([^{}]+)\{[^}]*mask-image/g)].map((m) => (m[1] as string).trim());
    expect(masked).toEqual(['.k7-sframe__band']);
  });
  it('the one blur is lighter C: three bands of 1, 2 and 4 units, with no other construction or switch', () => {
    expect([...css.matchAll(/\.k7-sframe__band:nth-child\((\d)\) \{ --b: (\d);/g)].map((m) => [m[1], m[2]])).toEqual([['1', '1'], ['2', '2'], ['3', '4']]);
    expect(css).not.toMatch(/data-blur|--k:/);
    expect(put(kit.scrollFrame({ look: 'blur' })).hasAttribute('data-blur')).toBe(false);
  });
  it('animates nothing (an edge shows and goes with its flag; a fading parent would cut the blur off)', () => {
    expect(css).not.toMatch(/transition|animation|opacity/);
  });
});
