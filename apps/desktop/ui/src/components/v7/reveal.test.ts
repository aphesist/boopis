// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animsOf, boxOf, fakeFrames, frames } from '../../test/fake-frame';
import type { FakeAnim } from '../../test/fake-frame';

const HEAD = 20, BODY = 120, GAP = 8;
let kit: typeof import('./index')['kit'];
beforeEach(async () => {
  fakeFrames();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  Object.defineProperty(document, 'timeline', { value: {}, configurable: true });
  Object.defineProperty(Element.prototype, 'getClientRects', { value: () => [{}], configurable: true });
  vi.resetModules();
  ({ kit } = await import('./index'));
});
afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(document, 'timeline'); Reflect.deleteProperty(Element.prototype, 'getClientRects'); document.body.replaceChildren(); });

const y = (a: FakeAnim | undefined, i: number): number => parseFloat(String(a?.keyframes.at(i)?.['translate'] ?? '0px 0px').split(' ')[1] ?? '0');
function scene(open = false): { d: HTMLElement; sum: HTMLElement; body: HTMLElement; list: HTMLElement; after: HTMLElement } {
  const d = kit.disclosure({ summary: 'Worked for 59s', open, steps: [{ text: 'Read 6 files' }] }), after = document.createElement('p'), sc = document.createElement('div');
  sc.className = 'ui-scroll'; sc.append(d, after); document.body.append(sc);
  const sum = d.querySelector('.k7-disc__sum') as HTMLElement, body = d.querySelector('.k7-disc__body') as HTMLElement, list = body.firstElementChild as HTMLElement;
  const tall = (): number => (d.hasAttribute('data-open') ? HEAD + BODY : HEAD);
  Object.defineProperties(d, { offsetHeight: { get: tall }, offsetTop: { get: () => 0 } });
  Object.defineProperties(body, { offsetHeight: { get: () => (d.hasAttribute('data-open') || body.style.display ? BODY : 0) }, offsetTop: { get: () => HEAD }, offsetWidth: { get: () => 300 } });
  boxOf(d, () => ({ x: 0, y: 0, w: 300, h: tall() }));
  boxOf(after, () => ({ x: 0, y: tall() + GAP, w: 300, h: 20 }));
  return { d, sum, body, list, after };
}

describe('a disclosure opening', () => {
  it('shows its words only in the room that has opened: their lower edge keeps to what is sliding away, and they do not move', async () => {
    const { d, sum, body, list, after } = scene();
    sum.click();
    await frames(1);
    expect(d.hasAttribute('data-open')).toBe(true);
    const [win] = animsOf(body), [words] = animsOf(list), [next] = animsOf(after), n = next?.keyframes.length ?? 0;
    expect(n).toBeGreaterThan(20);
    for (let i = 0; i < n; i++) {
      const edge = HEAD + BODY + y(win, i), top = HEAD + BODY + GAP + y(next, i);
      expect(edge, 'frame ' + String(i)).toBeLessThanOrEqual(top + 0.01);
      expect(y(win, i) + y(words, i)).toBeCloseTo(0, 6);
    }
    expect([y(win, 0), y(win, -1)]).toEqual([-BODY, 0]);
    expect(body.style.overflow).toBe('visible clip');
  });
  it('leaves nothing behind once it is open', async () => {
    const { body, sum, list } = scene();
    sum.click();
    await frames(1);
    for (const a of [...animsOf(body), ...animsOf(list)]) a.finish();
    await frames(1);
    expect([body.getAttribute('style') ?? '', body.inert]).toEqual(['', false]);
  });
});

describe('a disclosure closing', () => {
  it('gives its room up at once and keeps its words in what is left of it, then puts them away', async () => {
    const { d, sum, body, after } = scene(true);
    sum.click();
    await frames(1);
    expect([d.hasAttribute('data-open'), body.style.position, body.style.top, body.style.display, body.hasAttribute('data-leaving'), body.inert]).toEqual([false, 'absolute', String(HEAD) + 'px', 'block', true, true]);
    const [win] = animsOf(body), [next] = animsOf(after), n = win?.keyframes.length ?? 0;
    for (let i = 0; i < n; i++) expect(HEAD + BODY + y(win, i)).toBeLessThanOrEqual(HEAD + GAP + (i < (next?.keyframes.length ?? 0) ? y(next, i) : 0) + 0.01);
    win?.finish();
    await frames(1);
    expect([body.style.position, body.style.display, body.hasAttribute('data-leaving'), d.style.position]).toEqual(['', '', false, '']);
  });
  it('turned back, it opens from where it is, with its velocity', async () => {
    const { d, sum, body } = scene(true);
    sum.click();
    await frames(1);
    const out = animsOf(body)[0];
    if (!out) throw new Error('no motion');
    out.currentTime = 120;
    sum.click();
    await frames(1);
    const back = animsOf(body)[1];
    expect(d.hasAttribute('data-open')).toBe(true);
    expect(body.style.position).toBe('');
    expect(body.style.overflow).toBe('visible clip');
    expect(y(back, 0)).toBeLessThan(-10); expect(y(back, 0)).toBeGreaterThan(-BODY);
    expect(y(back, 1)).toBeLessThan(y(back, 0));
  });
});

describe('a disclosure where the CPU paints', () => {
  it('opens at once and its words and what follows fade in; closing puts them away at once', async () => {
    document.documentElement.dataset['moves'] = 'dip';
    const { sum, body, after, d } = scene();
    sum.click();
    await frames(1);
    expect([animsOf(body)[0]?.keyframes, animsOf(after)[0]?.keyframes]).toEqual([[{ opacity: 0 }, { opacity: 1 }], [{ opacity: 0 }, { opacity: 1 }]]);
    sum.click();
    await frames(1);
    expect([d.hasAttribute('data-open'), body.style.position]).toEqual([false, '']);
  });
});

describe('a screen that moves its own thread', () => {
  it('is given the change to make inside its own motion', async () => {
    const { d, sum, after } = scene();
    let change = (): void => undefined;
    d.addEventListener('ui:toggle', (e) => { (e as CustomEvent<{ by?: (s: (c: () => void) => void) => void }>).detail.by?.((c) => { change = c; }); });
    sum.click();
    await frames(1);
    expect([sum.getAttribute('aria-expanded'), d.hasAttribute('data-open'), animsOf(after).length]).toEqual(['true', false, 0]);
    change();
    expect(d.hasAttribute('data-open')).toBe(true);
  });
});
