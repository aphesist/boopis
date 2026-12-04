// @vitest-environment jsdom
/* The first run's motion (motion.ts): the travels and the morph take the spec's times from the tokens (ONBOARDING.md, Motion spec). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flyIn, landed, morphMark } from './motion';

const TOKENS: Record<string, string> = {
  '--dur-pick': '660ms', '--dur-land': '680ms', '--pick-arc': '40px', '--dur-morph': '380ms', '--dur-morph-fade': '110ms', '--delay-morph-body': '200ms',
  '--delay-morph-fade': '220ms', '--delay-morph-wake': '600ms', '--delay-morph-happy': '900ms', '--delay-morph-tab': '1300ms', '--dur-hold': '1000ms',
  '--spring': 'cubic-bezier(.22, 1, .36, 1)', '--ease-travel': 'cubic-bezier(.32, 0, .12, 1)'
};
type Call = { el: Element; keyframes: Keyframe[]; o: KeyframeAnimationOptions };
let calls: Call[];
const box = (el: Element, w = 40): void => { el.getBoundingClientRect = () => ({ left: 10, top: 20, width: w, height: w, right: 10 + w, bottom: 20 + w, x: 10, y: 20, toJSON: () => ({}) }) as DOMRect; };
beforeEach(() => {
  vi.useFakeTimers(); calls = [];
  for (const [k, v] of Object.entries(TOKENS)) document.body.style.setProperty(k, v);
  Element.prototype.animate = function (this: Element, keyframes: Keyframe[], o: KeyframeAnimationOptions) { calls.push({ el: this, keyframes, o }); return {} as Animation; } as never;
  document.body.replaceChildren();
});
afterEach(() => { vi.useRealTimers(); });

describe('story: the first run\'s travels', () => {
  it('a goal\'s pick flies 660 ms with a 40 px arc', () => {
    const tile = document.createElement('div'); tile.innerHTML = '<orb-avatar></orb-avatar>'; box(tile, 28); document.body.append(tile);
    flyIn(tile, new DOMRect(300, 300, 24, 24));
    const [slide, arc] = calls;
    expect(slide?.o.duration).toBe(660);
    expect(arc?.o.duration).toBe(660);
    expect(arc?.keyframes[1]).toMatchObject({ offset: 0.5, transform: 'translateY(-40px)' });
  });
});

describe('story: the morph', () => {
  it('the eyes shrink over 380 on the spring, the body grows round them from 200, the eyes fade from 220 over 110, the bot wakes at 600, is happy at 900, and travels to its chat\'s head over 680', async () => {
    const mark = document.createElement('div'); box(mark, 72); document.body.append(mark);
    const orbs: string[] = [];
    const done = morphMark(mark, (size, state) => { orbs.push(size + ':' + String(state)); return '<span class="ui-orb"><orb-avatar reaction="sleeping"></orb-avatar></span>'; });
    expect(orbs, 'the bot is born asleep').toEqual(['72:sleeping']);
    const eyes = calls.filter((c) => c.el === mark), body = calls.find((c) => c.el !== mark);
    expect(eyes[0]?.o).toMatchObject({ duration: 380, easing: TOKENS['--spring'] });
    expect(eyes[0]?.keyframes[1]).toMatchObject({ transform: expect.stringMatching(/^translateY\(.*px\) scale\(\.35\)$/) });
    expect(eyes[1]?.o).toMatchObject({ delay: 220, duration: 110 });
    expect(body?.o).toMatchObject({ delay: 200, duration: 380, easing: TOKENS['--spring'], fill: 'forwards' });
    expect(body?.keyframes[0]).toMatchObject({ opacity: 1, transform: 'scale(.45)' });
    const born = document.querySelector<HTMLElement>('.hx-ob-born');
    expect(born?.style.opacity, 'hidden until its body appears').toBe('0');
    const orb = born?.querySelector('orb-avatar') as HTMLElement;
    vi.advanceTimersByTime(599); expect(orb.getAttribute('reaction')).toBe('sleeping');
    vi.advanceTimersByTime(1); expect(orb.getAttribute('reaction')).not.toBe('sleeping');
    vi.advanceTimersByTime(300); expect(orb.getAttribute('reaction')).toBe('happy');
    vi.advanceTimersByTime(400);
    await done;
    calls = [];
    const head = document.createElement('div'); head.innerHTML = '<span></span>'; box(head, 64); document.body.append(head);
    expect(landed(head, []), 'the bot travels to its chat\'s head').toBe(true);
    expect(calls[0]?.o.duration, '680 ms').toBe(680);
  });
});
