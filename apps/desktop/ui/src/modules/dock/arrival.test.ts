// @vitest-environment jsdom
/* A bot joining the row, before any frame runs: it is drawn at once from nothing at its place. Unpainted, it stood at the axis at full size
   over its neighbours until the motion's first frame, which WebKitGTK showed (tests/e2e/dock_webkit.py, "one to five bots, every frame"). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetBus } from '../../core/bus';
import { registered } from '../../core/registry';
import { setState } from '../../core/state';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { forgetDock } from './index';

const orb = (id: string): HTMLElement => {
  const o = document.querySelector<HTMLElement>('#hx-dock .k7-dock__orb[data-bot="' + id + '"]');
  if (!o) throw new Error('no orb for ' + id);
  return o;
};
const drawn = (id: string): string[] => [orb(id).style.getPropertyValue('--x'), orb(id).style.getPropertyValue('--k'), orb(id).style.opacity];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  (Element.prototype as unknown as { animate: () => unknown }).animate = () => ({ addEventListener: () => undefined });
  setState({ tab: 'session', dock: 'on', dockCentred: false, dockCompact: false, orbGrow: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); resetBus(); });

it('a bot made is drawn at once from nothing at its place, its neighbours where they were: never a frame unplaced over them', async () => {
  const p = createMockProvider({ simulate: false, fixtures: ['fresh'] });
  setProvider(p);
  forgetDock();
  document.body.innerHTML = '<div id="hx-app" class="hx"><div id="hx-dock"></div></div>';
  registered('dock')?.mount(document.querySelector<HTMLElement>('#hx-dock') as HTMLElement);
  const make = (name: string): void => { p.bots.create({ name, role: 'r', shape: 'circle', color: '#4ac6a0', instructions: '' }); };
  make('orbit'); await vi.advanceTimersByTimeAsync(1500);
  make('comet'); await vi.advanceTimersByTimeAsync(1500);
  expect(['orbit', 'comet'].map(drawn)).toEqual([['-27px', '1', ''], ['27px', '1', '']]);
  make('lumen');
  expect(orb('lumen').style.transform).toMatch(/^translate\(54px.*scale\(0\)$/);
  expect(['orbit', 'comet', 'lumen'].map(drawn)).toEqual([['-27px', '1', ''], ['27px', '1', ''], ['54px', '0', '0']]);
  await vi.advanceTimersByTimeAsync(1500);
  expect(['orbit', 'comet', 'lumen'].map(drawn)).toEqual([['-54px', '1', ''], ['0px', '1', ''], ['54px', '1', '']]);
});
