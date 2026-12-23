// @vitest-environment jsdom
/* SelectedMark: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup. Scene: its filter, the blur
   model against what Chromium and WebKitGTK draw, and the filters written once per page. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { kit } from '../index';
import { contract } from './selected-mark';
import { contourFilter, edgeBlur } from './behaviour';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
beforeEach(() => { document.body.replaceChildren(); document.head.replaceChildren(); });

describe('story: SelectedMark', () => {
  it('draws the component its contract names (data-kit="SelectedMark") round the face it is given', () => {
    const el = put(kit.selectedMark({ variant: 'contour', face: '<b class="face"></b>' }));
    expect(el.matches('[data-kit~="SelectedMark"]')).toBe(true);
    expect(contract.name).toBe('SelectedMark');
    expect(el.dataset['variant']).toBe('contour');
    expect(el.querySelector('.face')).not.toBeNull();
    expect(el.hasAttribute('data-on') || el.hasAttribute('data-round')).toBe(false);
  });
  it('marks itself on its own (data-on), and a circle is drawn round (data-round)', () => {
    const el = put(kit.selectedMark({ variant: 'contour', on: true, round: true }));
    expect([el.hasAttribute('data-on'), el.hasAttribute('data-round')]).toEqual([true, true]);
  });
  it('its look: the ring is the ground one step lighter, 1.5 px, 2 px out, no accent; focus stays apart from it', () => {
    const css = readFileSync(join(__dirname, 'selected-mark.css'), 'utf8');
    expect(css).toContain('oklch(from var(--sel-ground) calc(l + var(--sel-step)) c h)');
    expect(css).not.toMatch(/--accent|--focus\)/);
    expect(css).toMatch(/:focus-visible:has\(\.k7-selmark\[data-variant="contour"\]\) \{ outline-offset: calc\(var\(--sel-gap\) \+ var\(--sel-w\) \+ var\(--focus-off\)\)/);
    const tokens = readFileSync(join(__dirname, '..', '..', '..', 'styles', 'tokens.v7.css'), 'utf8');
    for (const t of ['--sel-w: 1.5px', '--sel-gap: 2px', '--sel-step: .12', '--sel-step: -.12', '--sel-ground: var(--bg-3)']) expect(tokens).toContain(t);
  });
});

describe('scene: SelectedMark', () => {
  it('models the blur both engines draw: a straight edge under feGaussianBlur 1.842 at 2x (read from Chromium 158 and WebKitGTK 2.52)', () => {
    expect(edgeBlur(3.684).slice(0, 9).map((x) => Math.round(x * 255))).toEqual([114, 87, 62, 42, 26, 15, 7, 3, 1]);
  });
  it.each([1, 2, 3])('covers exactly the pixels 2 to 3.5 px out of a straight edge at %ix, and nothing else', (dpr) => {
    const t = /type="table" tableValues="([^"]+)"/.exec(contourFilter('f', 2, 1.5, dpr))?.[1]?.split(' ').map(Number) ?? [];
    expect(t).toHaveLength(256);
    const want = (j: number): number => Math.max(0, Math.min(j + 1, 3.5 * dpr) - Math.max(j, 2 * dpr));
    edgeBlur(2 * dpr).forEach((b, j) => { if (b * 255 >= 0.5) expect(t[Math.round(b * 255)], 'pixel ' + String(j)).toBeCloseTo(want(j), 3); });
    expect(t.slice(128).every((v) => v === 0)).toBe(true);
  });
  it('writes its two filters (dark, light) into the page once, wherever the mark was drawn', () => {
    document.head.innerHTML = '<style>.k7-selmark__defs { --sel-gap: 2px; --sel-w: 1.5px; }</style>';
    put(kit.selectedMark({ variant: 'contour', face: '<b></b>' }));
    kit.selectedMark({ variant: 'contour', face: '<b></b>' });
    kit.selectedMark({ variant: 'contour', round: true });
    expect([...document.querySelectorAll('.k7-selmark__defs')].map((s) => s.getAttribute('data-theme'))).toEqual(['dark', 'light']);
    expect(document.getElementById('k7-selmark-light')?.querySelector('feGaussianBlur')?.getAttribute('stdDeviation')).toBe('2');
  });
  /* jsdom lays nothing out: each piece reports a box from its chosen item's index, so a move has somewhere to go */
  function tileGroup(value: string | undefined, measure = false): { g: HTMLElement; tile: () => HTMLElement; items: HTMLElement[]; calls: Array<[Element, Keyframe[]]> } {
    document.body.style.setProperty('--ease-motion', 'linear(0, 0.9 40%, 1)');
    document.body.style.setProperty('--dur-motion', '592ms');
    const calls: Array<[Element, Keyframe[]]> = [];
    Object.assign(HTMLElement.prototype, { animate(this: Element, k: Keyframe[]) { calls.push([this, k]); return { pause: () => undefined }; }, getAnimations: () => [] });
    const t = document.createElement('template');
    t.innerHTML = kit.html.swatches({ label: 'Colour', choose: true, value, items: ['a', 'b', 'c'].map((v) => ({ label: v, hex: '#123456', value: v })) });
    t.content.firstElementChild?.insertAdjacentHTML('afterbegin', kit.html.selectedMark({ variant: 'tile' }));
    if (measure) t.content.firstElementChild?.setAttribute('data-sel-measure', '');
    const g = put(kit.wire(t.content.firstElementChild as HTMLElement));
    const items = [...g.querySelectorAll<HTMLElement>('[role="radio"]')];
    const tile = (): HTMLElement => g.querySelector<HTMLElement>(':scope > [data-variant="tile"]') as HTMLElement;
    g.getBoundingClientRect = () => new DOMRect(100, 50, 200, 40);
    items.forEach((x, i) => { x.getBoundingClientRect = () => new DOMRect(110 + i * 40, 55, 28 + i * 4, 28); });
    for (const [i, p] of [...tile().children].entries()) {
      (p as HTMLElement).getBoundingClientRect = () => { const at = items.findIndex((x) => x.hasAttribute('data-sel-at')); return new DOMRect(at * 40 + i * 10, 0, i === 1 ? 10 + at * 5 : 12, 38); };
    }
    return { g, tile, items, calls };
  }
  beforeEach(() => { Object.assign(globalThis, { CSS: { supports: (p: string) => p === 'anchor-name' } }); });
  it('a tile is the group\'s, after its items, anchored to the chosen item; a choice slides its caps and stretches its middle on the standard motion', async () => {
    const { g, tile, items, calls } = tileGroup('b');
    expect(tile().getAttribute('aria-hidden')).toBe('true');
    expect(g.lastElementChild).toBe(tile());
    expect(tile().querySelectorAll('.k7-selmark__piece')).toHaveLength(3);
    expect(g.style.getPropertyValue('--sel-anchor')).toMatch(/^--k7-sel-\d+$/);
    expect([items[1]?.hasAttribute('data-sel-at'), tile().hasAttribute('data-at')]).toEqual([true, true]);
    items[2]?.click();
    await Promise.resolve();
    expect(items.map((x) => x.hasAttribute('data-sel-at'))).toEqual([false, false, true]);
    expect(calls.map(([, k]) => k[0]?.transform)).toEqual(['translate(-40px, 0px)', 'translate(-40px, 0px) scaleX(0.75)', 'translate(-40px, 0px)']);
    expect(calls.every(([, k]) => Object.keys(k[0] ?? {}).join() === 'transform' && k[1]?.transform === 'none')).toBe(true);
    g.addEventListener('ui:change', (e) => { e.preventDefault(); });
    items[0]?.click();
    await Promise.resolve();
    expect([items[2]?.hasAttribute('data-sel-at'), calls.length]).toEqual([true, 3]);
  });
  it('follows a choice made from code (placed at once, or slid with kit.syncSelectedMark), and hides when nothing is chosen', async () => {
    const { g, tile, items, calls } = tileGroup(undefined);
    expect(tile().hasAttribute('data-at')).toBe(false);
    items[0]?.setAttribute('aria-checked', 'true');
    await Promise.resolve();
    expect([items[0]?.hasAttribute('data-sel-at'), tile().hasAttribute('data-at'), calls.length]).toEqual([true, true, 0]);
    items[0]?.setAttribute('aria-checked', 'false'); items[2]?.setAttribute('aria-checked', 'true');
    kit.syncSelectedMark(g);
    expect(items[2]?.hasAttribute('data-sel-at')).toBe(true);
    expect(calls[0]?.[1][0]?.transform).toBe('translate(-80px, 0px)');
    items[2]?.setAttribute('aria-checked', 'false');
    await Promise.resolve();
    expect([items.some((x) => x.hasAttribute('data-sel-at')), tile().hasAttribute('data-at')]).toEqual([false, false]);
  });
  it('where anchor positioning is missing it is measured: placed after the first layout, slid by the same caps and middle on a choice', async () => {
    const { g, tile, items, calls } = tileGroup('b', true);
    expect([tile().hasAttribute('data-measured'), tile().hasAttribute('data-at')]).toEqual([true, false]);
    await new Promise((r) => requestAnimationFrame(r));
    expect([tile().hasAttribute('data-at'), tile().style.transform, tile().style.width]).toEqual([true, 'translate(50px, 5px)', 'calc(32px + 2 * var(--sel-pad))']);
    items[2]?.click();
    await Promise.resolve();
    expect([tile().style.transform, tile().style.width]).toEqual(['translate(90px, 5px)', 'calc(36px + 2 * var(--sel-pad))']);
    expect(calls.map(([, k]) => k[0]?.transform)).toEqual(['translate(-40px, 0px)', 'translate(-40px, 0px) scaleX(0.75)', 'translate(-40px, 0px)']);
    /* a choice made from code is never measured in the observer: the tile hides until kit.syncSelectedMark */
    items[2]?.setAttribute('aria-checked', 'false'); items[0]?.setAttribute('aria-checked', 'true');
    await Promise.resolve();
    expect(tile().hasAttribute('data-at')).toBe(false);
    kit.syncSelectedMark(g);
    expect([tile().hasAttribute('data-at'), tile().style.transform]).toEqual([true, 'translate(10px, 5px)']);
  });
  it('wires a group once, whatever tile it holds after a redraw; under reduced motion a placement from code dips (CSS)', async () => {
    const { g, tile, items, calls } = tileGroup('a');
    tile().remove();
    g.insertAdjacentHTML('afterbegin', kit.html.selectedMark({ variant: 'tile' }));
    kit.wire(g);
    expect([g.querySelectorAll('[data-variant="tile"]').length, g.lastElementChild?.matches('[data-variant="tile"]'), tile().hasAttribute('data-at')]).toEqual([1, true, true]);
    for (const [i, p] of [...tile().children].entries()) (p as HTMLElement).getBoundingClientRect = () => { const at = items.findIndex((x) => x.hasAttribute('data-sel-at')); return new DOMRect(at * 40 + i * 10, 0, 12, 38); };
    items[1]?.click();
    await Promise.resolve();
    expect(calls).toHaveLength(3);
    const dip = tile().dataset['dip'];
    items[1]?.setAttribute('aria-checked', 'false'); items[2]?.setAttribute('aria-checked', 'true');
    await Promise.resolve();
    expect(tile().dataset['dip']).not.toBe(dip);
    expect(readFileSync(join(__dirname, 'selected-mark.css'), 'utf8')).toMatch(/prefers-reduced-motion: reduce\) \{\n  \.k7-selmark\[data-variant="tile"\]\[data-dip="a"\] > \.k7-selmark__piece \{ animation: k7-selmark-dip-a var\(--dur-dip\) linear; \}/);
  });
});
