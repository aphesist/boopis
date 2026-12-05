// @vitest-environment jsdom
/* The app's first view is the first to use the end slots' fonts. The dock measured its words in the fallback and moved 6 to 10 px in one
   frame when they arrived (Q4 j12, R9): it is now first painted with the width the loaded fonts give. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetBus } from '../../core/bus';
import { registered } from '../../core/registry';
import { setState } from '../../core/state';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { kit } from '@boopis/ui';
import { forgetDock } from './index';

let loaded = false, arrive = (): void => undefined;
let fonts: { check: () => boolean; load: () => Promise<unknown>; addEventListener: (type: string, fn: () => void) => void };
const done: (() => void)[] = [];
const animate = Element.prototype.animate;
/* one canvas for the file (the kit keeps the first it gets); the loaded faces are wider than the fallback, as Geist is */
const drawnIn: string[] = [];
const ctx = { set font(f: string) { drawnIn.push(f); }, measureText: (t: string) => ({ width: t.length * (loaded ? 8 : 7) }) };
beforeEach(() => {
  loaded = false; done.length = 0; kit.dockParts.measureIn(null);
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const arrived = new Promise<void>((r) => { arrive = r; });
  fonts = { check: () => loaded, load: () => arrived.then(() => []), addEventListener: (type, fn) => { if (type === 'loadingdone') done.push(fn); } };
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  (Element.prototype as unknown as { animate: () => unknown }).animate = () => ({ addEventListener: () => undefined, cancel: () => undefined });
  setState({ tab: 'session', dock: 'on', dockCentred: false, dockCompact: false, orbGrow: true });
});
afterEach(() => { Element.prototype.animate = animate; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); resetBus(); delete (document as unknown as { fonts?: unknown }).fonts; });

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

const mountDock = (fixtures?: string[]): { p: ReturnType<typeof createMockProvider>; dock: HTMLElement } => {
  const p = createMockProvider({ simulate: false, ...(fixtures ? { fixtures } : {}) });
  setProvider(p);
  forgetDock();
  document.body.innerHTML = '<div id="hx-app" class="hx"><div id="hx-dock"></div></div>';
  registered('dock')?.mount(document.querySelector<HTMLElement>('#hx-dock') as HTMLElement);
  return { p, dock: document.querySelector<HTMLElement>('#hx-dock .k7-dock') as HTMLElement };
};
const shown = (dock: HTMLElement): boolean => dock.style.visibility === '' && (dock.parentElement as HTMLElement).style.visibility !== 'hidden';

it('fonts that never arrive hold the dock back 300 ms at most', async () => {
  const { dock } = mountDock();
  expect(dock.style.visibility).toBe('hidden');
  await vi.advanceTimersByTimeAsync(300);
  expect(shown(dock)).toBe(true);
});

it('fails open: a load that rejects shows the dock, a check that throws never hides it', async () => {
  fonts.load = () => Promise.reject(new Error('no font'));
  const a = mountDock();
  expect(a.dock.style.visibility).toBe('hidden');
  await vi.advanceTimersByTimeAsync(0);
  expect(shown(a.dock)).toBe(true);
  fonts.check = () => { throw new Error('no check'); };
  const b = mountDock();
  expect(shown(b.dock)).toBe(true);
});

it('a first bot arriving during the wait: the dock ends visible, with the bot in its row', async () => {
  const { p, dock } = mountDock(['fresh']);
  await vi.advanceTimersByTimeAsync(50);
  p.bots.create({ name: 'orbit', role: 'r', shape: 'circle', color: '#4ac6a0', instructions: '' });
  await vi.advanceTimersByTimeAsync(100);
  loaded = true; arrive();
  await vi.advanceTimersByTimeAsync(1500);
  expect(shown(dock)).toBe(true);
  expect(dock.querySelector('.k7-dock__orb:not([data-out])')).not.toBeNull();
});

it('measures the end slots in the family the dock draws in, never the page root\'s', async () => {
  loaded = true;
  document.documentElement.style.setProperty('--sans', '"Libre Franklin", sans-serif');
  const style = document.createElement('style');
  style.textContent = '.k7-dock { font-family: Geist, system-ui, sans-serif; }';
  document.head.appendChild(style);
  drawnIn.length = 0;
  const { dock } = mountDock();
  expect(dock.querySelector('.k7-dock__ask')).not.toBeNull();   /* an end slot was measured */
  expect(drawnIn.length).toBeGreaterThan(0);
  expect(drawnIn.every((f) => f.endsWith('px Geist, system-ui, sans-serif'))).toBe(true);
  style.remove(); document.documentElement.style.removeProperty('--sans');
});
