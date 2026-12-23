// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animsOf, boxOf, fakeFrames, frames } from '../../test/fake-frame';

let rearrange: typeof import('./rearrange')['rearrange'];
const GAP = 8;
beforeEach(async () => {
  fakeFrames();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  Object.defineProperty(document, 'timeline', { value: {}, configurable: true });
  document.body.style.setProperty('--dur-dip', '160ms');
  vi.resetModules();
  ({ rearrange } = await import('./rearrange'));
});
afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(document, 'timeline'); Reflect.deleteProperty(Element.prototype, 'getClientRects'); document.body.replaceChildren(); });

function stack(...tall: Array<[string, number]>): { host: HTMLElement; el: (id: string, h?: number) => HTMLElement } {
  const host = document.createElement('div'), hs = new Map(tall);
  document.body.append(host);
  const top = (e: HTMLElement): number => {
    if (e.style.position === 'absolute') return parseFloat(e.style.top);
    let y = 0;
    for (let n = e.previousElementSibling as HTMLElement | null; n; n = n.previousElementSibling as HTMLElement | null) if (n.style.position !== 'absolute') y += (hs.get(n.id) ?? 0) + GAP;
    return y;
  };
  Object.defineProperty(Element.prototype, 'getClientRects', { value(this: HTMLElement) { return this.style.display === 'none' ? [] : [{}]; }, configurable: true });
  boxOf(host, () => ({ x: 0, y: 0, w: 300, h: 600 }));
  const make = (id: string, h = hs.get(id) ?? 20): HTMLElement => {
    const e = document.createElement('div');
    hs.set(id, h); e.id = id; e.innerHTML = '<p>' + id + '</p>';
    boxOf(e, () => ({ x: 0, y: top(e), w: 300, h }));
    Object.defineProperties(e, { offsetTop: { get: () => top(e) }, offsetWidth: { get: () => 300 } });
    return e;
  };
  for (const [id] of tall) host.append(make(id));
  return { host, el: (id, h) => host.querySelector<HTMLElement>('#' + id) ?? make(id, h) };
}
const y = (e: HTMLElement, i: number): number => parseFloat(String(animsOf(e)[0]?.keyframes.at(i)?.['translate']).split(' ')[1] ?? '');

describe('rearrange', () => {
  it('runs what comes, what goes and what moves on one spring, for one length of time', async () => {
    const { host, el } = stack(['a', 40], ['card', 90], ['b', 20]), card = el('card'), b = el('b'), next = el('next', 30);
    void rearrange(host, (c) => { c.leave(card); b.before(next); });
    await frames(1);
    const n = [card, next, b].map((e) => animsOf(e)[0]?.keyframes.length);
    expect(new Set(n).size).toBe(1);
    expect([card.style.position, card.inert, card.isConnected]).toEqual(['absolute', true, true]);
    expect([y(b, 0), y(b, -1)]).toEqual([60, 0]);
    expect(animsOf(el('a'))).toEqual([]);
  });
  it('takes a leaver out once it is gone, tells its owner instead when asked, and leaves no style behind', async () => {
    const { host, el } = stack(['a', 40], ['x', 30], ['b', 20]), x = el('x'), b = el('b'), next = el('next', 60), gone = vi.fn(() => { x.remove(); });
    next.style.marginTop = '9px';
    const done = rearrange(host, (c) => { c.leave(x, gone); b.before(next); });
    await frames(1);
    expect([gone.mock.calls.length, next.style.overflowY]).toEqual([0, 'clip']);
    for (const e of [x, next, b]) for (const a of animsOf(e)) a.finish();
    await done;
    expect([gone.mock.calls.length, [...host.children].map((e) => e.id + (e.getAttribute('style') || '')), host.style.position]).toEqual([1, ['a', 'nextmargin-top: 9px;', 'b'], '']);
  });
  it('asked for the dip, the change is there at once and only what came or moved dips, all together', async () => {
    document.documentElement.dataset['moves'] = 'dip';
    const { host, el } = stack(['a', 40], ['x', 30], ['b', 20]), x = el('x'), b = el('b'), next = el('next', 60);
    void rearrange(host, (c) => { c.leave(x); b.before(next); });
    await frames(1);
    expect([...host.children].map((e) => e.id)).toEqual(['a', 'next', 'b']);
    expect([el('a'), next, b].map((e) => animsOf(e).map((a) => a.keyframes))).toEqual([[], [[{ opacity: 0 }, { opacity: 1 }]], [[{ opacity: 0 }, { opacity: 1 }]]]);
  });
  it('where the CPU paints, the whole change is one frame: what goes is gone, and nothing fades', async () => {
    document.documentElement.dataset['moves'] = 'none';
    const { host, el } = stack(['a', 40], ['x', 30], ['b', 20]), x = el('x'), b = el('b'), next = el('next', 60);
    const done = rearrange(host, (c) => { c.leave(x); b.before(next); }, { lift: [x] });
    await frames(1);
    await done;
    expect([...host.children].map((e) => e.id + (e.getAttribute('style') ?? ''))).toEqual(['a', 'next', 'b']);
    expect([next, b].flatMap((e) => animsOf(e))).toEqual([]);
  });
  it('changes at once where nothing can move', async () => {
    Reflect.deleteProperty(document, 'timeline');
    const { host, el } = stack(['a', 40], ['x', 30]);
    await rearrange(host, (c) => { c.leave(el('x')); });
    expect([...host.children].map((e) => e.id)).toEqual(['a']);
  });
});
