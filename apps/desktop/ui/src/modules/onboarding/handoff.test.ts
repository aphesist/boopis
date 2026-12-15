// @vitest-environment jsdom
/* The hand-off's switch (handoff.ts, O-H01 into the boopis bot's chat): the Sessions/Bots switch moves to Bots first, a beat later the
   tab changes inside the cross-fade (`#hx-app[data-handoff]`), and the bot's glide lands as the fade ends; reduced motion goes at once. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sinceSwitch, switchToBots, withFade } from './handoff';
import { landed, morphMark } from './motion';

const mode = vi.hoisted(() => ({ reduced: false }));
vi.mock('../../core/dom', async (real) => ({ ...(await real<typeof import('../../core/dom')>()), reduced: () => mode.reduced }));

const SEG = '<div id="hx-seg" class="k7-seg"><button class="k7-seg__item" data-value="session" aria-selected="true"></button><button class="k7-seg__item" data-value="bots" aria-selected="false"></button></div>';
const chosen = (): string | null => document.querySelector('#hx-seg [aria-selected="true"]')?.getAttribute('data-value') ?? null;
const app = (): HTMLElement | null => document.getElementById('hx-app');
let travels: number[];
beforeEach(() => {
  vi.useFakeTimers(); mode.reduced = false; travels = [];
  window.requestAnimationFrame = ((f: FrameRequestCallback) => window.setTimeout(() => { f(Date.now()); }, 16)) as never;
  for (const [k, v] of Object.entries({ '--dur-2': '200ms', '--dur-land': '680ms', '--dur-hold': '1000ms', '--delay-morph-tab': '1300ms' })) { document.documentElement.style.setProperty(k, v); document.body.style.setProperty(k, v); }
  document.body.innerHTML = '<div id="hx-app">' + SEG + '</div>';
  Element.prototype.animate = function (this: Element, _k: Keyframe[], o: KeyframeAnimationOptions) { if (this.classList.contains('hx-ob-born')) travels.push(Number(o.duration)); return {} as Animation; } as never;
});
afterEach(() => { vi.useRealTimers(); });

describe('story: the hand-off switches to Bots in one movement', () => {
  it('the switch moves to Bots first; a beat later the tab changes with the views held until drawn, then they cross-fade', () => {
    const go = vi.fn();
    switchToBots(go);
    expect(chosen(), 'the selection moves before the views').toBe('bots');
    expect(go).not.toHaveBeenCalled(); expect(app()?.hasAttribute('data-handoff')).toBe(false);
    vi.advanceTimersByTime(200);
    expect(go).toHaveBeenCalledOnce(); expect(app()?.getAttribute('data-handoff'), 'held while the tab change is drawn').toBe('hold');
    expect(sinceSwitch()).toBe(Infinity);
    vi.advanceTimersByTime(500);
    expect(app()?.getAttribute('data-handoff'), 'held until the chat is drawn').toBe('hold');
    withFade(() => undefined);   /* the chat drawn: its glide asks for the fade */
    vi.advanceTimersByTime(32);
    expect(app()?.getAttribute('data-handoff'), 'the cross-fade, once that is painted').toBe(''); expect(sinceSwitch()).toBeLessThan(Infinity);
    vi.advanceTimersByTime(880);
    expect(app()?.hasAttribute('data-handoff')).toBe(false); expect(sinceSwitch()).toBe(Infinity);
  });
  it('reduced motion: the tab changes at once, then a plain cross-fade; a chat never drawn holds the views a hold at most', () => {
    mode.reduced = true; const go = vi.fn();
    switchToBots(go);
    vi.advanceTimersByTime(0);
    expect(go).toHaveBeenCalledOnce();
    document.getElementById('hx-app')?.insertAdjacentHTML('beforeend', '<div class="hx-view" data-view="session"></div><div class="hx-view is-active" data-view="bots"></div>');
    const faded: string[] = [];
    Element.prototype.animate = function (this: Element, k: Keyframe[]) { faded.push((this.getAttribute('data-view') ?? '') + ':' + String(k[0]?.opacity) + '>' + String(k[1]?.opacity)); return {} as Animation; } as never;
    vi.advanceTimersByTime(1000 + 32);   /* no chat drawn: a hold at most */
    expect(app()?.getAttribute('data-handoff'), 'the shell holds transitions to 1 ms there: the fade is an animation of opacity').toBe('dip');
    expect(faded).toEqual(['session:1>0', 'bots:0>1']);
  });
  it('the bot is born, turns to face you, still, before it goes; its glide lands as the views finish fading in', async () => {
    const mark = document.createElement('div'); mark.getBoundingClientRect = () => new DOMRect(600, 300, 72, 72); document.body.append(mark);
    const done = morphMark(mark, () => '<orb-avatar reaction="sleeping" jelly=".25" home="38 22 -24"></orb-avatar>');
    vi.advanceTimersByTime(1300); await done;
    const orb = document.querySelector('.hx-ob-born orb-avatar');
    expect([orb?.getAttribute('home'), orb?.getAttribute('jelly'), orb?.getAttribute('idle-motion')], 'upright and still: no tilt, no wobble').toEqual(['0 0 0', '0', 'off']);
    const head = document.createElement('div'); head.getBoundingClientRect = () => new DOMRect(680, 60, 64, 64); document.body.append(head);
    travels = [];
    switchToBots(() => { expect(landed(head, [])).toBe(true); });   /* the chat is drawn with the tab change */
    vi.advanceTimersByTime(200);
    expect(travels, 'no glide while the views are held').toEqual([]);
    vi.advanceTimersByTime(32);
    expect(travels, 'one glide over the fade, landing as it ends').toEqual([680]);
  });
});
