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
});
