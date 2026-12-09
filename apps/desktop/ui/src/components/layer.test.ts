// @vitest-environment jsdom
/* A layer through a window resize (L-scroll-16): an open menu closes, as its anchor moves; a card the keyboard's focus opened
   (a mention's card, `again`) is drawn again at its anchor's new place while the anchor keeps the focus */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeLayer, popover } from './layer';

let anchor: HTMLButtonElement;
const card = (): Node => { const p = document.createElement('p'); p.textContent = 'nina, reviewer'; return p; };
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
  document.body.innerHTML = '<div id="hx-app"><button>@nina</button></div>';
  anchor = document.querySelector('button') as HTMLButtonElement;
});
afterEach(() => { closeLayer(false); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('a layer through a resize', () => {
  it('a card the keyboard\'s focus opened comes back after the resize', async () => {
    anchor.focus();
    const again = (): void => { popover.open(anchor, card(), { focus: false, again }); };
    again();
    window.dispatchEvent(new Event('resize'));
    expect(popover.current).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    expect(popover.current?.textContent).toBe('nina, reviewer');
  });
  it('a layer without `again` stays closed', async () => {
    anchor.focus();
    popover.open(anchor, card(), { focus: false });
    window.dispatchEvent(new Event('resize')); await vi.advanceTimersByTimeAsync(300);
    expect(popover.current).toBeNull();
  });
  it('a press or a key while the window settles drops the card\'s return', async () => {
    for (const ev of [new PointerEvent('pointerdown', { bubbles: true }), new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })]) {
      anchor.focus();
      const again = (): void => { popover.open(anchor, card(), { focus: false, again }); };
      again();
      window.dispatchEvent(new Event('resize'));
      document.body.dispatchEvent(ev); await vi.advanceTimersByTimeAsync(300);
      expect(popover.current).toBeNull();
    }
  });
  it('a card whose anchor lost the keyboard\'s focus while the window settled stays closed', async () => {
    anchor.focus();
    const again = (): void => { popover.open(anchor, card(), { focus: false, again }); };
    again();
    window.dispatchEvent(new Event('resize'));
    document.documentElement.dataset['modality'] = 'pointer';
    await vi.advanceTimersByTimeAsync(300);
    expect(popover.current).toBeNull();
    delete document.documentElement.dataset['modality'];
  });
});
