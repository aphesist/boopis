// @vitest-environment jsdom
/* Each Bots view keeps the reader's place through a resize (L-scroll-16): a bot's chat and a room read to their end stay at their end,
   and the bot sheet keeps the section it opened at where it stood. The window narrows to a phone's width and widens back. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import '../cards';
import { emit } from '../../core/bus';
import { setState } from '../../core/state';
import { registered } from '../../core/registry';
import { S } from './model';
import { openSettings } from './settings';
import './index';

const q = <T extends HTMLElement>(sel: string): T => { const n = document.querySelector<T>(sel); if (!n) throw new Error('missing ' + sel); return n; };
const flush = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(40); for (let i = 0; i < 8; i++) await Promise.resolve(); };
/* the resize observers of the element under test, called as the engine would after a layout at a new size */
let watching: Array<{ targets: Element[]; f: (e: Array<{ target: Element }>) => void }> = [];
const resize = (el: Element): void => { for (const o of watching) if (o.targets.includes(el)) o.f([{ target: el }]); vi.advanceTimersByTime(50); };
/* a scroller laid out at a size: its box, its content's height, and where the element `at` stands in that content */
function layOut(sc: HTMLElement, g: { w: number; h: number; content: number; at?: number }, at?: Element): (to: number) => void {
  let top = 0;
  const clamp = (v: number): number => Math.max(0, Math.min(v, g.content - g.h));
  Object.defineProperty(sc, 'clientWidth', { get: () => g.w, configurable: true });
  Object.defineProperty(sc, 'clientHeight', { get: () => g.h, configurable: true });
  Object.defineProperty(sc, 'scrollHeight', { get: () => g.content, configurable: true });
  Object.defineProperty(sc, 'scrollTop', { get: () => (top = clamp(top)), set: (v: number) => { top = clamp(v); }, configurable: true });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this === sc) return new DOMRect(0, 0, g.w, g.h);
    if (at && this === at) return new DOMRect(0, (g.at ?? 0) - sc.scrollTop, g.w, 120);
    return new DOMRect(0, -sc.scrollTop, g.w, 10);
  });
  return (to) => { sc.scrollTop = to; sc.dispatchEvent(new Event('scroll')); vi.advanceTimersByTime(50); };
}
function mount(): void {
  setProvider(createMockProvider({ simulate: false, fixtures: ['groups'] }));
  S.bots = []; S.rows.clear(); S.groupRows.clear(); S.view = 'bot'; S.sel = null; S.groupSel = null; S.groups = []; S.groupThreads = {}; S.sheetOpen = false; S.sheetFor = null;
  document.body.replaceChildren();
  const list = document.createElement('div'), root = document.createElement('div'), shell = document.createElement('aside');
  shell.id = 'hx-right-shell';
  document.body.append(list, root, shell);
  Element.prototype.scrollIntoView = (): void => undefined;
  (Element.prototype as unknown as { animate: () => void }).animate = (): void => undefined;
  Element.prototype.scrollTo = (): void => undefined;
  registered('bots-list')?.mount(list); registered('bots')?.mount(root);
  setState({ tab: 'bots', right: 'open' });
}

beforeEach(() => {
  watching = [];
  vi.stubGlobal('ResizeObserver', class {
    o: { targets: Element[]; f: (e: Array<{ target: Element }>) => void };
    constructor(f: (e: Array<{ target: Element }>) => void) { this.o = { targets: [], f }; watching.push(this.o); }
    observe(t: Element): void { this.o.targets.push(t); }
    unobserve(t: Element): void { this.o.targets = this.o.targets.filter((x) => x !== t); }
    disconnect(): void { this.o.targets = []; }
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/* read to the end at 1440, the engine's own scroll at 390 (it comes with the new box), then 1200 and 1440 */
async function endThroughResize(sc: HTMLElement): Promise<number[]> {
  const g = { w: 1140, h: 844, content: 1986 };
  const scrolled = layOut(sc, g); resize(sc);   /* its first layout */
  scrolled(1142);
  const tops: number[] = [];
  for (const [w, h, content, engine] of [[390, 788, 2865, 262], [900, 844, 1986, 262], [1140, 844, 1986, -1]] as const) {
    Object.assign(g, { w, h, content });
    if (engine >= 0) scrolled(engine);
    resize(sc); tops.push(sc.scrollTop);
  }
  return tops;
}

describe('keeping the reader\'s place through a resize', () => {
  it('a bot\'s chat read to its end stays at its end at every width', async () => {
    mount(); emit('hx:bot-select', { id: 'atlas', from: 'test' }); await flush();
    expect(await endThroughResize(S.scroll as HTMLElement)).toEqual([2865 - 788, 1986 - 844, 1986 - 844]);
  });
  it('a room read to its end stays at its end at every width', async () => {
    mount(); q('.bt-group-rows [data-kit~="ListRow"]').click(); await flush();
    expect(await endThroughResize(q('.bt-group .bt-scroll'))).toEqual([2865 - 788, 1986 - 844, 1986 - 844]);
  });
  it('the bot sheet keeps the section it opened at where it stood while the sections above it reflow', async () => {
    mount(); emit('hx:bot-select', { id: 'atlas', from: 'test' }); await flush();
    openSettings('atlas', 'approvals'); await flush();
    const body = q('.k7-pane__body'), sec = q('.bt-sec[data-name="approvals"]');
    const g = { w: 356, h: 692, content: 1792, at: 928 };
    const scrolled = layOut(body, g, sec); resize(body);
    scrolled(928);   /* the section at the view's top, as the sheet opened it */
    Object.assign(g, { w: 390, h: 636, content: 2400, at: 1300 }); scrolled(700); resize(body);
    expect(body.scrollTop).toBe(1300);
    Object.assign(g, { w: 356, h: 692, content: 1792, at: 928 }); resize(body);
    expect(body.scrollTop).toBe(928);
  });
  it('a reader who scrolls up while the dock or Details changes width is not taken back to the end', async () => {
    mount(); emit('hx:bot-select', { id: 'atlas', from: 'test' }); await flush();
    const sc = S.scroll as HTMLElement, g = { w: 1140, h: 844, content: 1986 };
    const scrolled = layOut(sc, g); resize(sc);
    scrolled(1142);   /* read to its end */
    let mid = false;
    for (const w of [1100, 1040, 980, 920, 860]) {   /* the column narrowing frame by frame as the panel beside it opens */
      Object.assign(g, { w, content: 1986 + (1140 - w) * 2 });
      for (const o of watching) if (o.targets.includes(sc)) o.f([{ target: sc }]);
      if (!mid && w === 980) { mid = true; sc.dispatchEvent(new Event('wheel')); sc.scrollTop = 600; sc.dispatchEvent(new Event('scroll')); }
      vi.advanceTimersByTime(50);
    }
    expect(sc.scrollTop).toBe(600);
  });
  it('a reader\'s own scroll after the sheet opens beats the section it opened at', async () => {
    mount(); emit('hx:bot-select', { id: 'atlas', from: 'test' }); await flush();
    openSettings('atlas', 'approvals'); await flush();
    const body = q('.k7-pane__body'), sec = q('.bt-sec[data-name="approvals"]');
    const g = { w: 356, h: 692, content: 1792, at: 928 };
    const scrolled = layOut(body, g, sec); resize(body);
    scrolled(928);
    body.dispatchEvent(new Event('wheel')); scrolled(400);   /* the reader goes up a little: the section is still in view, no longer the place */
    Object.assign(g, { w: 390, h: 636, content: 2400, at: 1300 }); resize(body);
    expect(body.scrollTop).toBe(400);
  });
  /* a view that draws itself and puts its own end in view is reported to keepPlace (mark()): a report that came first, with the thread
     at its top, must not stand as the place */
  const placedByView = async (sc: () => HTMLElement, open: () => void): Promise<void> => {
    open();
    const el = sc(), g = { w: 1140, h: 844, content: 1986 };
    layOut(el, g);
    for (const o of watching) if (o.targets.includes(el)) o.f([{ target: el }]);   /* the first report: the thread at its top */
    await flush();   /* the view's own placing at the end */
    expect(el.scrollTop).toBe(1986 - 844);
    Object.assign(g, { w: 390, h: 788, content: 2865 }); resize(el);
    expect(el.scrollTop).toBe(2865 - 788);
  };
  it('a bot\'s chat that places itself at its end keeps that end through a resize', async () => {
    mount();
    await placedByView(() => S.scroll as HTMLElement, () => { emit('hx:bot-select', { id: 'atlas', from: 'test' }); });
  });
  it('a room that places itself at its end keeps that end through a resize', async () => {
    mount();
    await placedByView(() => q('.bt-group .bt-scroll'), () => { q('.bt-group-rows [data-kit~="ListRow"]').click(); });
  });
});
