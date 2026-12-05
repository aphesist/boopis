// @vitest-environment jsdom
/* The app's first view is the first to use the end slots' fonts. The dock measured its words in the fallback and moved 6 to 10 px in one
   frame when they arrived (Q4 j12, R9): it is now first painted with the width the loaded fonts give. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetBus } from '../../core/bus';
import { registered } from '../../core/registry';
import { setState } from '../../core/state';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { forgetDock } from './index';

let loaded = false, arrive = (): void => undefined;
const done: (() => void)[] = [];
beforeEach(() => {
  loaded = false; done.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } });
  /* the loaded faces are wider than the fallback, as Geist is */
  const ctx = { font: '', measureText: (t: string) => ({ width: t.length * (loaded ? 8 : 7) }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const arrived = new Promise<void>((r) => { arrive = r; });
  Object.defineProperty(document, 'fonts', { configurable: true, value: {
    check: () => loaded, load: () => arrived.then(() => []),
    addEventListener: (type: string, fn: () => void) => { if (type === 'loadingdone') done.push(fn); }
  } });
  (Element.prototype as unknown as { animate: () => unknown }).animate = () => ({ addEventListener: () => undefined, cancel: () => undefined });
  setState({ tab: 'session', dock: 'on', dockCentred: false, dockCompact: false, orbGrow: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); resetBus(); delete (document as unknown as { fonts?: unknown }).fonts; });

it('the dock is first painted with the width the loaded fonts give, and a later loadingdone that changes nothing moves nothing', async () => {
  setProvider(createMockProvider({ simulate: false }));
  forgetDock();
  document.body.innerHTML = '<div id="hx-app" class="hx"><div id="hx-dock"></div></div>';
  const root = (): HTMLElement => document.querySelector<HTMLElement>('#hx-dock .dk') as HTMLElement;
  const dock = (): HTMLElement => document.querySelector<HTMLElement>('#hx-dock .k7-dock') as HTMLElement;
  const painted = (): boolean => root().style.visibility !== 'hidden' && dock().style.visibility !== 'hidden';
  const width = (): string => dock().style.getPropertyValue('--dk-w');
  /* every width the dock shows: after the mount's task (no frame runs inside it), at each step and on every later write */
  let live = false;
  const seen: string[] = [], look = (): void => { if (live && painted()) seen.push(width()); };
  const set = CSSStyleDeclaration.prototype.setProperty;
  vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty').mockImplementation(function (this: CSSStyleDeclaration, ...a: Parameters<typeof set>) { set.apply(this, a); if (document.querySelector('#hx-dock .k7-dock')) look(); });
  registered('dock')?.mount(document.querySelector<HTMLElement>('#hx-dock') as HTMLElement);
  live = true;
  const before = width(); look();
  await vi.advanceTimersByTimeAsync(50);
  loaded = true; arrive();
  await vi.advanceTimersByTimeAsync(0);
  for (const fn of done) fn();
  await vi.advanceTimersByTimeAsync(0);
  const after = width(); look();
  expect(painted()).toBe(true);
  expect(after).not.toBe(before);   /* the fallback gave another width: the case is real */
  expect([...new Set(seen)]).toEqual([after]);
  /* the safety net for fonts that change later: run again with nothing new, the dock stays as it is */
  const html = dock().outerHTML;
  for (const fn of done) fn();
  await vi.advanceTimersByTimeAsync(500);
  expect(width()).toBe(after);
  expect(dock().outerHTML).toBe(html);
});

it('fonts that never arrive hold the dock back 300 ms at most', async () => {
  setProvider(createMockProvider({ simulate: false }));
  forgetDock();
  document.body.innerHTML = '<div id="hx-app" class="hx"><div id="hx-dock"></div></div>';
  registered('dock')?.mount(document.querySelector<HTMLElement>('#hx-dock') as HTMLElement);
  const dock = document.querySelector<HTMLElement>('#hx-dock .k7-dock') as HTMLElement;
  expect(dock.style.visibility).toBe('hidden');
  await vi.advanceTimersByTimeAsync(300);
  expect(dock.style.visibility).toBe('');
});
