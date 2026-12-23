// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { emit } from '../../core/bus';
import { followEnd, type FollowEnd } from './follow-end';
import { belowPointer, NEWS, WAITING, type Below } from './below';

type Report = (e: Array<{ target: Element; contentRect?: { height: number } }>) => void;
let reports: Report[] = [], sc: HTMLElement, col: HTMLElement, end: FollowEnd, below: Below, top = 0, held = false, card: DOMRect | null = null;
const g = { h: 600, content: 3000, pad: 100 };
const max = (): number => Math.max(0, g.content - g.h);
const frames = (ms = 40): void => { vi.advanceTimersByTime(ms); };
const report = (height = g.h): void => { for (const f of reports) f([{ target: sc, contentRect: { height } }, { target: col }]); };
const grow = (by: number): void => { g.content += by; report(); frames(); };
const scroll = (to: number, input?: Event): void => { if (input) sc.dispatchEvent(input); sc.scrollTop = to; sc.dispatchEvent(new Event('scroll')); frames(); };
const settle = (): void => { sc.dispatchEvent(new Event('scroll')); frames(); };

beforeEach(() => {
  reports = []; top = 0; held = false; card = null; Object.assign(g, { h: 600, content: 3000 });
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 16));
  vi.stubGlobal('ResizeObserver', class { constructor(f: Report) { reports.push(f); } observe = (): void => undefined; unobserve = (): void => undefined; disconnect = (): void => undefined; });
  sc = document.createElement('div'); col = document.createElement('div'); sc.append(col); document.body.append(sc);
  sc.style.paddingBottom = g.pad + 'px';
  for (const [k, get] of [['clientHeight', () => g.h], ['scrollHeight', () => g.content]] as const) Object.defineProperty(sc, k, { get });
  Object.defineProperty(sc, 'scrollTop', { get: () => (top = Math.min(top, max())), set: (v: number) => { top = Math.max(0, Math.min(v, max())); } });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return this === sc ? new DOMRect(0, 0, 640, g.h) : card ?? new DOMRect(); });
  end = followEnd(sc, col, { held: () => held, changed: () => { below.sync(); } });
  below = belowPointer({ scroll: sc, end: () => end, held: () => held, then: () => undefined });
  reports = reports.slice(0, 1);
  end.toEnd(); settle();
});
afterEach(() => { end.disconnect(); vi.advanceTimersByTime(100); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('a conversation read at its end', () => {
  it('stays there as a reply grows, in the frame it grows', () => {
    g.content += 200; report();
    expect(sc.scrollTop).toBe(max());
  });
  it('is at its end in the frame each piece arrives, after a send too', () => {
    end.toEnd();
    for (const by of [80, 22, 22, 300]) { g.content += by; end.grew(); expect(sc.scrollTop).toBe(max()); }
  });
  it('opens at a place in it: near the view\u2019s top and not following while there is more below, following once all of it fits', () => {
    const line = document.createElement('div'); col.append(line);
    card = new DOMRect(0, -500, 640, 20);
    const at = sc.scrollTop; end.openAt(line);
    expect([sc.scrollTop, end.following()]).toEqual([at - 500, false]);
    grow(200); expect(sc.scrollTop).toBe(at - 500);
    report(0); end.openAt(line); const there = sc.scrollTop; report(); expect(sc.scrollTop).toBe(there);
    card = new DOMRect(0, 1900, 640, 20); end.openAt(line);
    expect([sc.scrollTop, end.following()]).toEqual([max(), true]);
  });
  it('does not move under a press on something in it, and goes there once the press ends', () => {
    const was = sc.scrollTop;
    col.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    g.content += 200; report(); end.grew();
    expect(sc.scrollTop).toBe(was);
    window.dispatchEvent(new Event('pointerup')); frames();
    expect(sc.scrollTop).toBe(max());
  });
  it('is brought there again when a hidden pane is shown', () => {
    report(0); g.content += 500; top = 0; report();
    expect(sc.scrollTop).toBe(max());
  });
  it('is not moved by growth another part of the app places itself, only when told', () => {
    held = true; const was = sc.scrollTop;
    g.content += 200; report();
    expect(sc.scrollTop).toBe(was);
    end.grew();
    expect(sc.scrollTop).toBe(max());
  });
});

describe('a reader who scrolled up', () => {
  it.each([['the wheel', () => new WheelEvent('wheel', { deltaY: -40 })], ['a press on the scrollbar', () => new Event('pointerdown')], ['a turn focused by key, which no input on the thread announces', () => undefined]])('keeps their place exactly: %s', (_n, input) => {
    scroll(max() - 30, input());
    const at = sc.scrollTop;
    grow(200); end.grew(); grow(400);
    expect([end.following(), sc.scrollTop]).toEqual([false, at]);
  });
  it('is let go even while each frame grows the thread', () => {
    g.content += 60; report();
    scroll(max() - 20, new WheelEvent('wheel', { deltaY: -20 }));
    expect(end.following()).toBe(false);
  });
  it('a window that grows for a frame and comes back is not a reader scrolling up', () => {
    settle();
    g.h += 80; report(); sc.dispatchEvent(new Event('scroll'));
    top = max(); g.h -= 80; frames(); report(); frames();
    expect([end.following(), sc.scrollTop]).toEqual([true, max()]);
  });
  it('a turn focused by key after a size that moved nothing is still the reader\u2019s', () => {
    settle(); report(); frames(60); scroll(900);
    expect([end.following(), sc.scrollTop]).toEqual([false, 900]);
  });
  it('nothing that moves it while nobody sees it is the reader: shown again, one that followed is at its end, one that did not is where it was', () => {
    let on = true; sc.checkVisibility = () => on;
    const back = (): void => { on = true; emit('hx:tab', { tab: 'session' }); frames(); };
    settle(); on = false;
    for (const to of [max() - 20, max() - 60]) scroll(to);
    back(); expect([end.following(), sc.scrollTop]).toEqual([true, max()]);
    settle(); scroll(900); on = false; scroll(700);
    back(); expect([end.following(), sc.scrollTop]).toEqual([false, 900]);
  });
  it('a thread that only got shorter is not a reader scrolling up', () => {
    g.content -= 300; settle(); grow(100);
    expect([end.following(), sc.scrollTop]).toEqual([true, max()]);
  });
  it('follows again once they come back to the end, or send', () => {
    scroll(900); expect(end.following()).toBe(false);
    scroll(max() - 10); expect(end.following()).toBe(true);
    scroll(900); end.toEnd(); expect([end.following(), sc.scrollTop]).toEqual([true, max()]);
  });
  it('keeps their place when the thread is drawn again and when the pane is hidden and shown', () => {
    scroll(900);
    end.redraw(() => { sc.scrollTop = 0; });
    expect(sc.scrollTop).toBe(900);
    settle(); report(0); top = 0; report();
    expect(sc.scrollTop).toBe(900);
  });
});

describe('the pointer to what is below', () => {
  const said = (): string | null => (below.el.hidden ? null : below.el.textContent);
  it('says there is something new only to a reader who is away from the end, and takes them there', () => {
    below.news(NEWS); frames(); expect(said()).toBeNull();
    scroll(900); expect(said()).toBeNull();
    below.news(NEWS); expect(said()).toBe(NEWS);
    below.el.click(); frames(800);
    expect([end.following(), sc.scrollTop, said()]).toEqual([true, max(), null]);
  });
  it('goes by itself when they scroll to the end', () => {
    scroll(900); below.news(NEWS); scroll(max());
    expect(said()).toBeNull();
  });
  it('points to a card that waits outside the view, below or above, and brings it clear of the composer', () => {
    const ask = kit.askCard({ ask: 'Run it?', state: 'needs', answers: [] }); col.append(ask);
    card = new DOMRect(0, 480, 560, 200); end.grew(); frames();
    expect(said()).toBe(WAITING);
    const at = sc.scrollTop; sc.scrollTop = at - 500; below.el.click();
    expect(sc.scrollTop).toBe(at - 500 + 480 + 200 - (g.h - g.pad));
    card = new DOMRect(0, -400, 560, 200); end.grew(); frames();
    expect(said()).toBe(WAITING);
    card = new DOMRect(0, 100, 560, 200); end.grew(); frames();
    expect(said()).toBeNull();
  });
  it('is drawn one way: up is the kit\u2019s own glyph, and once it goes it is as it was before it showed', () => {
    const was = below.el.outerHTML;
    col.append(kit.askCard({ ask: 'Run it?', state: 'needs', answers: [] }));
    card = new DOMRect(0, -400, 560, 200); end.grew(); frames();
    const up = document.createElement('div'); up.append(kit.button({ label: WAITING, variant: 'secondary', size: 28, icon: 'chevron-up' }));
    expect(below.el.querySelector('svg')!.outerHTML).toBe(up.querySelector('svg')!.outerHTML);
    card = new DOMRect(0, 100, 560, 200); end.grew(); frames();
    expect(below.el.outerHTML).toBe(was);
  });
  it('is not judged in a view that is off screen: it stays as it was until the view is seen again', () => {
    let on = false; sc.checkVisibility = () => on;
    col.append(kit.askCard({ ask: 'Run it?', state: 'needs', answers: [] }));
    card = new DOMRect(0, -400, 560, 200); end.grew(); frames();
    expect(said()).toBeNull();
    on = true; report(); frames();
    expect(said()).toBe(WAITING);
  });
  it('an answered card does not wait', () => {
    col.append(kit.askCard({ ask: 'Run it?', state: 'answered', receipt: 'approved' }));
    card = new DOMRect(0, -400, 560, 200); end.grew(); frames();
    expect(said()).toBeNull();
  });
});
