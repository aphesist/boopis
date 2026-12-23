// @vitest-environment jsdom
/* Drawer: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its markup and its closed look. Scene: it slides by translate
   and never changes width, its body is built on the first open, its partner moves in lockstep, and it is hidden only once closed. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animsOf, fakeFrames, frames, reduce } from '../../../test/fake-frame';
import type { FakeAnim } from '../../../test/fake-frame';

type Kit = typeof import('../index')['kit'];
let kit: Kit;
const CSS = readFileSync(join(__dirname, 'drawer.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const W = 356;
beforeEach(async () => {
  fakeFrames(); reduce(false);
  document.body.style.setProperty('--dur-motion', '592ms'); document.body.style.setProperty('--dur-dip', '160ms');
  vi.resetModules();
  ({ kit } = await import('../index'));
});
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

/* a drawer of the details pane's width beside a column, in one container */
function scene(o: { body?: string } = {}): { d: HTMLElement; col: HTMLElement } {
  const box = document.createElement('div'), col = document.createElement('div');
  const d = kit.drawer({ label: 'Details', ...o });
  Object.defineProperty(d, 'offsetWidth', { get: () => W });
  box.append(col, d); document.body.append(box);
  return { d, col };
}
const tr = (a: FakeAnim | undefined, i: number): string => String(a?.keyframes.at(i)?.['translate'] ?? '');

describe('story: Drawer', () => {
  it('draws the component its contract names, closed at rest with its body, an aside named by its label', () => {
    const d = kit.drawer({ label: 'Details', body: '<p>kai</p>' });
    expect(d.matches('aside[data-kit~="Drawer"][data-drawer="closed"][data-side="end"][data-built][inert]')).toBe(true);
    expect(d.getAttribute('aria-label')).toBe('Details');
    expect(d.querySelector('[data-kit-part="Body"]')?.innerHTML).toBe('<p>kai</p>');
    expect(kit.drawer({ label: 'x', open: true, side: 'start' }).matches('[data-drawer="open"][data-side="start"]:not([data-built])')).toBe(true);
  });
  it('is one width whatever its state, waits outside its edge when closed, hidden by visibility and never display: none (L-shell-3, R4)', () => {
    expect(CSS).toMatch(/width: var\(--drawer-w, var\(--right-w\)\)/);
    expect(CSS.match(/width:/g)?.length).toBe(2);   /* its own, and the run-past's */
    expect(CSS).toMatch(/\.k7-drawer::after \{[^}]*inset-inline-start: 100%; width: var\(--drawer-run\); background: inherit; pointer-events: none; \}/);
    expect(CSS).toContain('.k7-drawer:dir(rtl) { --drawer-out: -100%; }');
    expect(CSS).toContain('.k7-drawer[data-drawer="closed"] { visibility: hidden; }');
    expect(CSS).not.toMatch(/display:\s*none/);
    expect(CSS).not.toMatch(/transition|animation/);
  });
});

describe('scene: Drawer', () => {
  it('opens by translate on the spring, builds its body once on the first open, and its column moves in lockstep by half its width', async () => {
    const { d, col } = scene();
    const build = vi.fn(() => '<p>kai</p><p>atlas</p>');
    const open = kit.setDrawer(d, true, { push: [col], build });
    await frames(1);
    expect(build).toHaveBeenCalledTimes(1);
    expect(d.querySelectorAll('p').length).toBe(2);
    expect(d.dataset['drawer']).toBe('opening');
    expect([col.style.translate, d.hasAttribute('inert')]).toEqual([String(-W / 2) + 'px', false]);   /* its rest is the end */
    const [a] = animsOf(d), [b] = animsOf(col);
    /* both are added on top of their rests (the panel's own is 0 while opening; the column's its end): what shows is rest + motion */
    expect([a?.options.composite, b?.options.composite]).toEqual(['add', 'add']);
    expect([tr(a, 0), tr(a, -1)]).toEqual(['100%', '0%']);
    expect([tr(b, 0), tr(b, -1)]).toEqual([String(W / 2) + 'px', '0px']);
    expect(a?.keyframes.length).toBe(b?.keyframes.length);
    for (let i = 0; i < (a?.keyframes.length ?? 0); i++) {
      const k = 1 - parseFloat(tr(a, i)) / 100;
      expect(-W / 2 + parseFloat(tr(b, i))).toBeCloseTo(-W / 2 * k, 6);
    }
    expect(a?.keyframes.every((f) => Object.keys(f).join() === 'translate')).toBe(true);
    a?.finish(); b?.finish();
    await expect(open).resolves.toBe(true);
    expect(d.dataset['drawer']).toBe('open');
    const shut = kit.setDrawer(d, false);
    await frames(1);
    for (const x of [...animsOf(d), ...animsOf(col)]) x.finish();
    await shut;
    void kit.setDrawer(d, true, { build });
    await frames(1);
    expect(build).toHaveBeenCalledTimes(1);
  });
  it('closes the same way, remembering its column, and is hidden only once it has left', async () => {
    const { d, col } = scene({ body: '<p>kai</p>' });
    const open = kit.setDrawer(d, true, { push: [{ el: col, by: 1 }] });
    await frames(1);
    for (const a of [...animsOf(d), ...animsOf(col)]) a.finish();
    await open;
    expect(col.style.translate).toBe(String(-W) + 'px');
    const shut = kit.setDrawer(d, false);
    await frames(1);
    expect([d.dataset['drawer'], col.style.translate, d.hasAttribute('inert')]).toEqual(['closing', '', true]);
    const a = animsOf(d)[1], b = animsOf(col)[1];
    /* the panel's rest is now outside its edge (100%): it shows from 0 to there; the column's rest is its own place */
    expect([tr(a, 0), tr(a, -1), tr(b, 0), tr(b, -1)]).toEqual(['-100%', '0%', String(-W) + 'px', '0px']);
    a?.finish(); b?.finish();
    await expect(shut).resolves.toBe(true);
    expect(d.dataset['drawer']).toBe('closed');
  });
  it('turned back mid-way, it goes on from where it is with its velocity, and so does its column', async () => {
    const { d, col } = scene({ body: '<p>kai</p>' });
    const open = kit.setDrawer(d, true, { push: [col] });
    await frames(1);
    const [a] = animsOf(d);
    if (!a) throw new Error('no motion');
    a.currentTime = 100;
    const shut = kit.setDrawer(d, false);
    await expect(open).resolves.toBe(false);
    await frames(1);
    const b = animsOf(d)[1], c = animsOf(col)[1];
    const p0 = 100 + parseFloat(tr(b, 0)), p1 = 100 + parseFloat(tr(b, 1));   /* seen: its closing rest (100%) plus the motion */
    expect(p0).toBeGreaterThan(0); expect(p0).toBeLessThan(100);
    expect(p1).toBeLessThan(p0);   /* still coming in for a moment: its velocity was handed on */
    expect(parseFloat(tr(c, 0))).toBeCloseTo(-W / 2 * (1 - p0 / 100), 6);
    b?.finish(); c?.finish();
    await expect(shut).resolves.toBe(true);
  });
  it('under reduced motion it fades where it stands and its column dips at its new place, never a snap (R10)', async () => {
    reduce(true);
    const { d, col } = scene({ body: '<p>kai</p>' });
    const open = kit.setDrawer(d, true, { push: [col] });
    await frames(1);
    expect(animsOf(d)[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(animsOf(col)[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    animsOf(d)[0]?.finish(); await open;
    const shut = kit.setDrawer(d, false);
    await frames(1);
    expect(d.matches('[data-drawer="closing"][data-dip]')).toBe(true);
    expect(animsOf(d)[1]?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    animsOf(d)[1]?.finish(); await shut;
    expect(d.matches('[data-drawer="closed"]:not([data-dip])')).toBe(true);
  });
  it('asked for the dip, it fades in the same way', async () => {
    document.documentElement.dataset['moves'] = 'dip';
    const { d, col } = scene({ body: '<p>kai</p>' });
    void kit.setDrawer(d, true, { push: [col] });
    await frames(1);
    expect([animsOf(d)[0]?.keyframes, animsOf(col)[0]?.keyframes]).toEqual([[{ opacity: 0 }, { opacity: 1 }], [{ opacity: 0 }, { opacity: 1 }]]);
  });
  it('where the CPU paints, it and its column are there in one frame, and gone in one', async () => {
    document.documentElement.dataset['moves'] = 'none';
    const { d, col } = scene({ body: '<p>kai</p>' });
    const open = kit.setDrawer(d, true, { push: [col] });
    await frames(1);
    await expect(open).resolves.toBe(true);
    expect([d.dataset['drawer'], col.style.translate, animsOf(d).length, animsOf(col).length]).toEqual(['open', String(-W / 2) + 'px', 0, 0]);
    const shut = kit.setDrawer(d, false);
    await frames(1);
    await expect(shut).resolves.toBe(true);
    expect([d.dataset['drawer'], col.style.translate, d.hasAttribute('inert')]).toEqual(['closed', '', true]);
  });
  it('turned back while it fades, it goes on from what is seen', async () => {
    document.documentElement.dataset['moves'] = 'dip';
    const { d, col } = scene({ body: '<p>kai</p>' });
    void kit.setDrawer(d, true, { push: [col] });
    await frames(1);
    const a = animsOf(d)[0];
    if (a) a.currentTime = 80;
    void kit.setDrawer(d, false);
    await frames(1);
    expect(animsOf(d)[1]?.keyframes).toEqual([{ opacity: 0.5 }, { opacity: 0 }]);
  });
  it('gives focus back to its opener when it closes with focus inside, and holds a column\'s own translate', async () => {
    const { d, col } = scene({ body: '<button id="in">x</button>' });
    col.style.translate = '0px -50%';
    const opener = document.createElement('button'); document.body.append(opener); opener.focus();
    const open = kit.setDrawer(d, true, { push: [col] });
    await frames(1);
    for (const a of [...animsOf(d), ...animsOf(col)]) a.finish();
    await open;
    expect(col.style.translate).toMatch(new RegExp('^calc\\((0px \\+ )?' + String(-W / 2) + 'px\\) -50%$'));
    (d.querySelector('#in') as HTMLElement).focus();
    void kit.setDrawer(d, false);
    await frames(1);
    expect([document.activeElement, d.hasAttribute('inert'), col.style.translate]).toEqual([opener, true, '0px -50%']);
  });
  it('a live patch of its region leaves it as it is: open stays open, a close keeps going, a built body stays (R7)', async () => {
    const { patch } = await import('../../../core/morph');
    const { d, col } = scene();
    const box = d.parentElement as HTMLElement;
    const again = (): void => { patch(box, '<div><div></div>' + kit.html.drawer({ label: 'Details' }) + '</div>'); };
    const open = kit.setDrawer(d, true, { push: [col], build: () => '<p>kai</p>' });
    await frames(1);
    for (const a of [...animsOf(d), ...animsOf(col)]) a.finish();
    await open;
    again();
    expect([d.dataset['drawer'], d.hasAttribute('data-built'), d.querySelector('p')?.textContent]).toEqual(['open', true, 'kai']);
    const shut = kit.setDrawer(d, false);
    await frames(1);
    again();
    expect([d.dataset['drawer'], d.hasAttribute('inert')]).toEqual(['closing', true]);
    for (const a of [...animsOf(d), ...animsOf(col)]) a.finish();
    await expect(shut).resolves.toBe(true);
    expect(d.dataset['drawer']).toBe('closed');
    expect(d.querySelector('p')?.textContent).toBe('kai');
  });
});
