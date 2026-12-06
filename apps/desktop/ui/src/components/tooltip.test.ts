// @vitest-environment jsdom
/* The tooltip through a window resize (L-scroll-16): it hides, as its control moves; a tip the keyboard's focus holds comes back at
   the control's new place, so a focused section's info keeps its words (Settings > Models' terms); a hovered one stays hidden */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tooltip } from './tooltip';

const tip = (): Element | null => document.querySelector('.k7-tip.is-in');
const frames = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(300); };
let b: HTMLButtonElement;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { clearTimeout(id); });
  document.body.innerHTML = '<div id="hx-app"><button data-tip="The terms of each lab">i</button><button data-tip="Other">o</button></div>';
  b = document.querySelector('button') as HTMLButtonElement;
  tooltip.enable(); tooltip.hide();
});
afterEach(() => { tooltip.hide(); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('a tooltip through a resize', () => {
  it('a tip the keyboard\'s focus holds hides at the resize and comes back once it has drawn', async () => {
    b.focus(); await frames();
    expect(tip()?.textContent).toContain('The terms of each lab');
    window.dispatchEvent(new Event('resize'));
    expect(tip()).toBeNull();
    await frames();
    expect(tip()?.textContent).toContain('The terms of each lab');
  });
  it('a hovered tip stays hidden after the resize', async () => {
    (document.querySelectorAll('button')[1] as HTMLElement).dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    await vi.advanceTimersByTimeAsync(600);
    expect(tip()).not.toBeNull();
    window.dispatchEvent(new Event('resize')); await frames();
    expect(tip()).toBeNull();
  });
});
