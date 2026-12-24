// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beats, keepHeld, signature, stage } from './stage';

const mode = vi.hoisted(() => ({ reduced: false }));
vi.mock('../../core/dom', async (real) => ({ ...(await real<typeof import('../../core/dom')>()), reduced: () => mode.reduced }));
const TOKENS: Record<string, string> = { '--delay-step-you': '80ms', '--delay-step-say': '400ms', '--step-line': '500ms', '--step-card': '400ms', '--dur-2': '200ms', '--dur-dip': '160ms', '--ease-sharp': 'ease', '--sp-1': '4px' };
type Call = { el: Element; keyframes: Keyframe[]; o: KeyframeAnimationOptions };
let calls: Call[];
const html = (s: string): HTMLElement[] => { const box = document.createElement('div'); box.innerHTML = s; document.body.replaceChildren(box); return [...box.children] as HTMLElement[]; };
const TIME = '<div class="k7-time"></div>', YOU = '<div data-kit="Bubble" data-kind="user">Yes</div>', SAY = '<div data-kit="Bubble" data-kind="agent">Hi</div>', CARD = '<div data-ob="x"></div>';
beforeEach(() => {
  vi.useFakeTimers(); calls = []; mode.reduced = false;
  for (const [k, v] of Object.entries(TOKENS)) document.documentElement.style.setProperty(k, v);
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[], o: KeyframeAnimationOptions) { calls.push({ el: this, keyframes, o }); return {} as Animation; } as never;
});
afterEach(() => { vi.useRealTimers(); });

describe('story: an exchange arrives as the clips stage it', () => {
  it('O-M7: the time line at 0, your answer at 80, the bot\'s line at 400, the card as the line has arrived (600: the owner, 15 Dec)', () => {
    const parts = html(TIME + YOU + SAY + CARD);
    expect(beats(parts, parts[0] as Element)).toEqual([0, 80, 400, 600]);
  });
  it('O-M3: a second line 500 after the first, the card as it has arrived (1100)', () => {
    const parts = html(TIME + YOU + SAY + SAY + CARD);
    expect(beats(parts, parts[0] as Element)).toEqual([0, 80, 400, 900, 1100]);
  });
  it('each part comes in 200 on the sharp ease from 4 under, a card from .98; the time line is there at once', () => {
    const parts = html(TIME + YOU + SAY + CARD);
    void stage(parts);
    expect(calls.map((c) => c.el)).toEqual(parts.slice(1));
    expect(calls[0]?.o).toMatchObject({ duration: 200, delay: 80, easing: 'ease', fill: 'backwards' });
    expect(calls[0]?.keyframes[0]).toEqual({ opacity: 0, transform: 'translateY(4px)' });
    expect(calls[2]?.keyframes[0]).toEqual({ opacity: 0, transform: 'translateY(4px) scale(.98)' });
  });
  it('nothing can be clicked before it has arrived, even after the exchange is patched', async () => {
    const parts = html(TIME + YOU + SAY + CARD), card = parts[3] as HTMLElement;
    const done = stage(parts);
    expect(card.hasAttribute('inert')).toBe(true);
    vi.advanceTimersByTime(500); card.removeAttribute('inert'); keepHeld(card.parentElement as Element);
    expect(card.hasAttribute('inert'), 'a patch does not let it through early').toBe(true);
    vi.advanceTimersByTime(500);
    expect(card.hasAttribute('inert')).toBe(false);
    await done;
  });
  it('a part that has arrived is let through by a patch, though its own timer has not run yet', () => {
    const parts = html(SAY + CARD), card = parts[1] as HTMLElement;
    void stage(parts);
    vi.spyOn(performance, 'now').mockReturnValue(60_000);
    keepHeld(card.parentElement as Element);
    expect(card.hasAttribute('inert')).toBe(false);
    vi.mocked(performance.now).mockRestore();
  });
  it('the team card and the store row: each enters as the one above it has arrived, so no room stands empty', () => {
    const parts = html(SAY + CARD + SAY + CARD);
    expect(beats(parts, parts[0] as Element)).toEqual([0, 200, 400, 600]);
  });
  it('out, then in: parts that take the place of one leaving start once it has gone (the owner, 15 Dec: words never over words)', () => {
    const parts = html(TIME + SAY + CARD);
    void stage(parts, 200);
    expect(calls.map((c) => c.o.delay)).toEqual([600, 800]);
  });
  it('reduced motion: a dip at the same beats, nothing travels', () => {
    mode.reduced = true;
    const parts = html(TIME + YOU + SAY + CARD);
    void stage(parts);
    expect(calls.map((c) => c.o.delay)).toEqual([80, 400, 600]);
    expect(calls[2]).toMatchObject({ keyframes: [{ opacity: 0 }, { opacity: 1 }], o: { duration: 160, easing: 'linear' } });
  });
  it('a part already on screen keeps its signature; a new line does not share it', () => {
    const [a, b] = html(SAY + '<div data-kit="Bubble" data-kind="agent">Other</div>');
    expect(signature(a as Element)).not.toBe(signature(b as Element));
  });
});
