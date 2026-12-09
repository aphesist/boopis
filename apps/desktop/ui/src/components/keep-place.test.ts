// @vitest-environment jsdom
/* keepPlace on a scroller with a laid-out size: the reader's end and the element at the view's top hold through a resize, a scroll the
   engine makes with the new size never moves the place, and a scroller that is not rendered drops it: shown again, the view places itself (L-scroll-16) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepPlace } from './keep-place';

let observers: Array<(e: Array<{ target: Element }>) => void> = [];
const frames = (): void => { vi.advanceTimersByTime(50); };
const resize = (): void => { for (const f of observers) f([{ target: sc }]); frames(); };
/* the scroller's box and content height, and an item whose top in the content is `at`: what layout would give at this size */
const g = { w: 1140, h: 800, content: 2000, at: 900 };
let sc: HTMLElement, item: HTMLElement, top = 0;
const scrolled = (to: number): void => { sc.scrollTop = to; sc.dispatchEvent(new Event('scroll')); frames(); };

beforeEach(() => {
  observers = [];
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
  vi.stubGlobal('ResizeObserver', class { constructor(f: (e: Array<{ target: Element }>) => void) { observers.push(f); } observe(): void { /* driven by resize() */ } unobserve(): void { /* none */ } disconnect(): void { observers = observers.filter(() => false); } });
  Object.assign(g, { w: 1140, h: 800, content: 2000, at: 900 }); top = 0;
  sc = document.createElement('div'); item = document.createElement('p');
  const col = document.createElement('div'); col.append(document.createElement('p'), item); sc.append(col); document.body.append(sc);
  const def = (k: string, get: () => number): void => { Object.defineProperty(sc, k, { get, configurable: true }); };
  def('clientWidth', () => g.w); def('clientHeight', () => g.h); def('scrollHeight', () => g.content);
  Object.defineProperty(sc, 'scrollTop', { get: () => (top = Math.max(0, Math.min(top, g.content - g.h))), set: (v: number) => { top = Math.max(0, Math.min(v, g.content - g.h)); }, configurable: true });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this === sc) return new DOMRect(0, 0, g.w, g.h);
    if (this === item) return new DOMRect(0, g.at - sc.scrollTop, g.w, 60);
    if (this === col.firstElementChild) return new DOMRect(0, -sc.scrollTop, g.w, g.at);
    return new DOMRect(0, -sc.scrollTop, g.w, g.content);
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('keepPlace', () => {
  it('keeps a conversation read to its end at its end when the window narrows and widens, whatever the engine scrolled to', () => {
    keepPlace(sc, { end: true }); frames();
    scrolled(1200);
    Object.assign(g, { w: 390, h: 788, content: 3100 }); scrolled(262); resize();   /* the engine's own scroll comes with the new box */
    expect(sc.scrollTop).toBe(3100 - 788);
    Object.assign(g, { w: 1140, h: 800, content: 2000 }); resize();
    expect(sc.scrollTop).toBe(1200);
  });
  it('keeps the element at the view\'s top where it stood when the content reflows above it', () => {
    keepPlace(sc, { end: true, anchor: () => item }); frames();
    scrolled(850);   /* the item stands 50 below the view's top */
    Object.assign(g, { w: 390, content: 3100, at: 1500 }); resize();
    expect(sc.scrollTop).toBe(1450);
    Object.assign(g, { w: 1140, content: 2000, at: 900 }); resize();
    expect(sc.scrollTop).toBe(850);
  });
  it('follows the reader\'s own scrolls, so a reader who left the end is not taken back to it', () => {
    keepPlace(sc, { end: true, anchor: () => item }); frames();
    scrolled(1200); scrolled(850);
    g.content = 2600; resize();
    expect(sc.scrollTop).toBe(850);
  });
  it('drops the place of a scroller that is hidden: shown again with other content, the view places itself and the first report moves nothing', () => {
    keepPlace(sc, { end: true }); frames();
    scrolled(1200);   /* group A read to its end */
    Object.assign(g, { w: 0, h: 0 }); resize();   /* the bot chat shown: the group pane hidden */
    Object.assign(g, { w: 1140, h: 800, content: 3000 });   /* group B opened: its log drawn */
    scrolled(1000);   /* the view puts B's unread divider in view */
    resize();   /* the pane's first report at its size */
    expect(sc.scrollTop).toBe(1000);
    Object.assign(g, { w: 390, at: 1500 }); resize();   /* and B's place is the one kept from there */
    expect(sc.scrollTop).toBe(1000);
  });
  it('without `end`, a scroller at its end keeps its top element instead (a sheet is not a conversation)', () => {
    keepPlace(sc, { anchor: () => item }); frames();
    scrolled(850);
    g.content = 2600; resize();
    expect(sc.scrollTop).toBe(850);
  });
  it('a downward scroll the view makes keeps a conversation at its end; the reader\'s wheel takes it off', () => {
    keepPlace(sc, { end: true, anchor: () => item }); frames();
    scrolled(1200);
    g.content = 2600; scrolled(1400);   /* a reply grew; the view's own smooth scroll to the new end passing by, no wheel, key or press */
    g.w = 390; resize();
    expect(sc.scrollTop).toBe(1800);
    g.w = 1140; g.content = 2000; resize();
    sc.dispatchEvent(new Event('wheel')); scrolled(850);
    g.w = 390; g.content = 2600; resize();
    expect(sc.scrollTop).toBe(850);
  });
  it('a scroll up and away that the engine makes (a focus bringing a mention into view) is the new place: a resize keeps it, not the end', () => {
    keepPlace(sc, { end: true, anchor: () => item }); frames();
    scrolled(1200);
    scrolled(0);   /* no wheel, key or press */
    g.w = 390; g.content = 3100; resize();
    expect(sc.scrollTop).toBe(0);
    g.w = 1140; g.content = 2000; resize();
    expect(sc.scrollTop).toBe(0);
  });
  it('the named section is the place only until the reader\'s first own scroll', () => {
    keepPlace(sc, { anchor: () => item }); frames();
    scrolled(300);   /* the view brought the section in, no reader input: the section stays the place */
    Object.assign(g, { w: 390, at: 1500 }); resize();
    expect(sc.scrollTop).toBe(900);
    Object.assign(g, { w: 1140, at: 900 }); resize();
    expect(sc.scrollTop).toBe(300);
    sc.dispatchEvent(new Event('wheel')); scrolled(300);   /* the reader's own scroll: what is at the top is the place from now on */
    Object.assign(g, { w: 390, at: 1500 }); resize();
    expect(sc.scrollTop).toBe(300);
  });
  it('a reader\'s scroll in the middle of a width change beats the stored place and drops it', () => {
    keepPlace(sc, { anchor: () => item }); frames();
    scrolled(850);
    Object.assign(g, { w: 390, at: 1500 });
    for (const f of observers) f([{ target: sc }]);   /* the restore is read, its write not yet made */
    sc.dispatchEvent(new Event('keydown')); sc.scrollTop = 200; sc.dispatchEvent(new Event('scroll')); frames();
    expect(sc.scrollTop).toBe(200);
    Object.assign(g, { w: 1140, at: 900 }); resize();
    expect(sc.scrollTop).toBe(200);
  });
});
