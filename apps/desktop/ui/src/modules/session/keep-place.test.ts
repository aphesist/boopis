// @vitest-environment jsdom
/* The session's thread through a resize (L-scroll-16): a reader at its end stays there in the frame the thread grows (a reply streaming,
   a narrower window), with no frame of lag; one who scrolled up keeps the turn they were on where it stood */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { emitter } from '../../data/store';
import type { Conversation, ConversationEvent, Turn } from '../../data';
import { VIEW, mountView } from './conversation';

let watching: Array<{ targets: Element[]; f: (e: Array<{ target: Element }>) => void }> = [];
/* the engine's resize observers after a layout: the scroller's box and the thread, in the one frame, before any timer runs */
const report = (...els: Element[]): void => { for (const o of watching) { const hit = els.filter((e) => o.targets.includes(e)); if (hit.length) o.f(hit.map((target) => ({ target }))); } };
const frames = (): void => { vi.advanceTimersByTime(50); };
const g = { w: 800, h: 600, content: 3000, at: 1200 };
let sc: HTMLElement, col: HTMLElement, turn: HTMLElement, top = 0;
const scrolled = (to: number, theirs = true): void => { if (theirs) sc.dispatchEvent(new Event('wheel')); sc.scrollTop = to; sc.dispatchEvent(new Event('scroll')); frames(); };

beforeEach(() => {
  watching = [];
  vi.stubGlobal('ResizeObserver', class {
    o: { targets: Element[]; f: (e: Array<{ target: Element }>) => void };
    constructor(f: (e: Array<{ target: Element }>) => void) { this.o = { targets: [], f }; watching.push(this.o); }
    observe(t: Element): void { this.o.targets.push(t); }
    unobserve(t: Element): void { this.o.targets = this.o.targets.filter((x) => x !== t); }
    disconnect(): void { this.o.targets = []; }
  });
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
  Object.assign(g, { w: 800, h: 600, content: 3000, at: 1200 }); top = 0;
  const turns: Turn[] = [1, 2, 3].map((n): Turn => ({ id: 'u' + n, role: 'user', text: 'Question ' + n, at: '' }));
  const ev = emitter<ConversationEvent>(), base = createMockProvider({ simulate: false });
  setProvider({ ...base, sessions: { ...base.sessions, conversation: () => ({ snapshot: (): Conversation => ({ turns }), subscribe: (fn) => ev.subscribe(fn) }) } });
  document.body.innerHTML = '<div id="v"></div>';
  mountView(document.getElementById('v') as HTMLElement);
  sc = VIEW.scroll as HTMLElement; col = VIEW.col as HTMLElement;
  turn = document.createElement('div'); turn.tabIndex = -1; col.append(turn);
  const def = (k: string, get: () => number): void => { Object.defineProperty(sc, k, { get, configurable: true }); };
  def('clientWidth', () => g.w); def('clientHeight', () => g.h); def('scrollHeight', () => g.content);
  Object.defineProperty(sc, 'scrollTop', { get: () => (top = Math.max(0, Math.min(top, g.content - g.h))), set: (v: number) => { top = Math.max(0, Math.min(v, g.content - g.h)); }, configurable: true });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this === sc) return new DOMRect(0, 0, g.w, g.h);
    if (this === turn) return new DOMRect(0, g.at - sc.scrollTop, g.w, 120);
    return new DOMRect(0, -sc.scrollTop, g.w, 10);
  });
  report(sc, col); frames();   /* its first layout */
});
afterEach(() => { vi.advanceTimersByTime(100); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('the session\'s thread through a resize', () => {
  it('a reader at the end follows a streaming reply and a narrower window in the same frame', () => {
    scrolled(2400);
    g.content = 3200; report(col);   /* a reply grows */
    expect(sc.scrollTop).toBe(2600);
    Object.assign(g, { w: 390, content: 5000 }); report(sc, col);   /* the window narrows */
    expect(sc.scrollTop).toBe(4400);
    frames();
    expect(sc.scrollTop).toBe(4400);
  });
  it('a reader who scrolled up keeps the turn they were on where it stood, and the end does not take them', () => {
    turn.focus({ preventScroll: true });
    scrolled(1000);   /* the turn stands 200 below the view's top */
    Object.assign(g, { w: 390, content: 5000, at: 2000 }); report(sc, col);
    expect(sc.scrollTop).toBe(1000);
    frames();
    expect(sc.scrollTop).toBe(1800);
    Object.assign(g, { w: 800, content: 3000, at: 1200 }); report(sc, col); frames();
    expect(sc.scrollTop).toBe(1000);
  });
  it('a reader at the end is not pulled off it by the anchor, in that frame or the next, while the turn moves', () => {
    turn.focus({ preventScroll: true });
    Object.assign(g, { at: 2500 });
    scrolled(2400);   /* at the end, the focused turn in view 100 below the top */
    Object.assign(g, { w: 390, content: 5000, at: 4000 }); report(sc, col);
    expect(sc.scrollTop).toBe(4400);
    frames();
    expect(sc.scrollTop).toBe(4400);
  });
});
