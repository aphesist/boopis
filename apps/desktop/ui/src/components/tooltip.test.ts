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
afterEach(() => { delete document.documentElement.dataset['modality']; tooltip.hide(); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('a tooltip through a resize', () => {
  it('a tip the keyboard\'s focus holds hides at the resize and comes back once it has drawn', async () => {
    b.focus(); await frames();
    expect(tip()?.textContent).toContain('The terms of each lab');
    window.dispatchEvent(new Event('resize'));
    expect(tip()).toBeNull();
    await frames();
    const back = tip() as HTMLElement | null;   /* open and shown, not only the control still focused */
    expect(back?.isConnected && back.classList.contains('is-in') && !back.closest('[hidden], [inert]') && back.getAttribute('aria-hidden') === 'true').toBe(true);
    expect(back?.textContent).toContain('The terms of each lab');
    expect(document.activeElement).toBe(b);
  });
  it('a hovered tip stays hidden after the resize', async () => {
    (document.querySelectorAll('button')[1] as HTMLElement).dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    await vi.advanceTimersByTimeAsync(600);
    expect(tip()).not.toBeNull();
    window.dispatchEvent(new Event('resize')); await frames();
    expect(tip()).toBeNull();
  });
  it('a press or a key while the window settles drops the tip\'s return', async () => {
    for (const ev of [new PointerEvent('pointerdown', { bubbles: true }), new KeyboardEvent('keydown', { key: 'Shift', bubbles: true })]) {
      b.blur(); tooltip.hide(); b.focus(); await frames();
      expect(tip()).not.toBeNull();
      window.dispatchEvent(new Event('resize'));
      document.body.dispatchEvent(ev); await frames();
      expect(tip()).toBeNull();
    }
  });
  it('a tip whose control lost the keyboard\'s focus while the window settled stays hidden', async () => {
    b.focus(); await frames();
    expect(tip()).not.toBeNull();   /* shown before the flip, so the null below is the recheck's */
    window.dispatchEvent(new Event('resize'));
    document.documentElement.dataset['modality'] = 'pointer';
    await frames();
    expect(tip()).toBeNull();
  });
  it('a key while the window settles leaves nothing behind: the next resize brings the tip back', async () => {
    b.focus(); await frames();
    window.dispatchEvent(new Event('resize'));
    await vi.advanceTimersByTimeAsync(50);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    await frames();
    expect(tip()).toBeNull();
    b.blur(); b.focus(); await frames();
    expect(tip()).not.toBeNull();
    window.dispatchEvent(new Event('resize')); await frames();
    expect(tip()?.textContent).toContain('The terms of each lab');
  });
});

describe('a bot\'s preview card', () => {
  const PV = { markHTML: '<i class="mk"></i>', name: 'iris', text: 'Done. The migration ran.' };
  let bot: HTMLButtonElement, plain: HTMLButtonElement;
  beforeEach(() => {
    document.body.innerHTML = '<div id="hx-app"><button data-tip="iris" data-tip-bot="iris">a</button><button data-tip="moss" data-tip-bot="moss">b</button></div>';
    bot = document.querySelector('[data-tip-bot="iris"]') as HTMLButtonElement; plain = document.querySelector('[data-tip-bot="moss"]') as HTMLButtonElement;
    tooltip.previewWith((t) => (t.getAttribute('data-tip-bot') === 'iris' ? PV : null));
  });
  afterEach(() => { tooltip.previewWith(null); });
  it('shows on hover, with the mark, the name and the words, and never takes the pointer', async () => {
    bot.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    await vi.advanceTimersByTimeAsync(700);   /* the tooltip's own delay (480 ms) */
    const t = tip() as HTMLElement;
    expect(t.hasAttribute('data-preview') && t.getAttribute('aria-hidden') === 'true' && t.hasAttribute('data-floating')).toBe(true);
    expect(t.querySelector('.mk')).not.toBeNull();
    expect(t.querySelector('.k7-tip__name')?.textContent).toBe('iris');
    expect(t.querySelector('.k7-tip__last')?.textContent).toBe(PV.text);
  });
  it('shows on keyboard focus at once and leaves with Escape and with the pointer', async () => {
    bot.focus(); await frames();
    expect(tip()?.hasAttribute('data-preview')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(tip()).toBeNull();
    bot.blur(); tooltip.hide();
    bot.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    await vi.advanceTimersByTimeAsync(600);
    expect(tip()).not.toBeNull();
    bot.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
    expect(tip()).toBeNull();
  });
  it('a bot with no words keeps the plain tooltip with its name', async () => {
    plain.focus(); await frames();
    const t = tip() as HTMLElement;
    expect(t.hasAttribute('data-preview')).toBe(false);
    expect(t.textContent).toBe('moss');
  });
});
