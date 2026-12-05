// @vitest-environment jsdom
/* The first run's motion (motion.ts): the travels and the morph take the spec's times from the tokens (ONBOARDING.md, Motion spec). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emit } from '../../core/bus';
import { assemble, flyIn, keepSpeaker, landed, landedAll, morphMark, openApp } from './motion';

const mode = vi.hoisted(() => ({ reduced: false }));
vi.mock('../../core/dom', async (real) => ({ ...(await real<typeof import('../../core/dom')>()), reduced: () => mode.reduced }));

const TOKENS: Record<string, string> = {
  '--dur-pick': '660ms', '--dur-land': '680ms', '--pick-arc': '40px', '--dur-morph': '380ms', '--dur-morph-fade': '110ms', '--delay-morph-body': '200ms',
  '--delay-morph-fade': '220ms', '--delay-morph-wake': '600ms', '--delay-morph-happy': '900ms', '--delay-morph-tab': '1300ms', '--dur-hold': '1000ms',
  '--spring': 'cubic-bezier(.22, 1, .36, 1)', '--ease-travel': 'cubic-bezier(.32, 0, .12, 1)', '--dur-travel': '640ms', '--dur-1': '120ms',
  '--dur-2': '200ms', '--dur-3': '300ms', '--orb-main': '44px', '--sp-4': '16px', '--sp-7': '48px', '--dur-dip-edge': '90ms', '--dur-dip-gap': '60ms', '--dur-dip': '160ms',
  '--delay-open-side': '0ms', '--delay-open-pill': '0ms', '--delay-open-composer': '0ms', '--delay-open-words': '0ms', '--stagger': '20ms', '--sp-1': '4px', '--sp-2': '8px',
  '--ease-sharp': 'ease', '--ease-out': 'ease-out'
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

/* O-M4 over a long log: the log scrolls up first, the bot is born on empty ground and flies along it, out of the chat's area, then up */
describe('story: a newborn is never over the chat', () => {
  const at = (el: Element, l: number, t: number, w: number, h: number): void => { el.getBoundingClientRect = () => ({ left: l, top: t, width: w, height: h, right: l + w, bottom: t + h, x: l, y: t, toJSON: () => ({}) }) as DOMRect; };
  const scene = (): { row: HTMLElement; zone: HTMLElement; scroller: HTMLElement; scrolls: ScrollToOptions[] } => {
    const row = document.createElement('div'); row.innerHTML = '<orb-avatar></orb-avatar><div class="k7-lrow__text">kai</div>'; document.body.append(row);
    at(row.querySelector('orb-avatar') as Element, 20, 200, 28, 28);
    const zone = document.createElement('div'); at(zone, 400, 600, 400, 72); document.body.append(zone);
    const scroller = document.createElement('div'); scroller.innerHTML = '<div class="bt-col"><div class="bt-log"><div class="card"></div></div></div>'; document.body.append(scroller);
    at(scroller, 300, 0, 980, 800); at(scroller.querySelector('.card') as Element, 400, 300, 400, 290);   /* the last card ends at 590 */
    Object.defineProperties(scroller, { scrollHeight: { value: 2000 }, clientHeight: { value: 800 } });
    const scrolls: ScrollToOptions[] = [];
    scroller.scrollTo = ((o: ScrollToOptions) => { scrolls.push(o); if (o.behavior === 'auto') scroller.scrollTop = o.top ?? 0; }) as never;   /* a smooth one arrives later, as the test says */
    return { row, zone, scroller, scrolls };
  };
  it('scrolls the log up by what the bot\'s place needs before it is born', async () => {
    const { row, zone, scroller, scrolls } = scene();
    void assemble(row, () => '<orb-avatar></orb-avatar>', zone, null, scroller);
    await vi.advanceTimersByTimeAsync(0);
    /* born 48 over the composer (600), 44 tall: its top is 508; the card ends at 590 and keeps 16 */
    expect(scrolls, 'smooth').toEqual([{ top: 98, behavior: 'smooth' }]);
    expect(document.querySelector('.hx-ob-born'), 'not born while the log is still scrolling').toBeNull();
    scroller.scrollTop = 98; await vi.advanceTimersByTimeAsync(100);
    expect(document.querySelector('.hx-ob-born'), 'born once it has made room').not.toBeNull();
    await vi.advanceTimersByTimeAsync(3000);
  });
  it('under reduced motion the scroll jumps', async () => {
    const { row, zone, scroller, scrolls } = scene();
    mode.reduced = true;
    try {
      void assemble(row, () => '<orb-avatar></orb-avatar>', zone, null, scroller);
      await vi.advanceTimersByTimeAsync(100);
      expect(scrolls).toEqual([{ top: 98, behavior: 'auto' }]);
      await vi.advanceTimersByTimeAsync(3000);
    } finally { mode.reduced = false; }
  });
  it('flies along the empty ground to the chat area\'s edge, then up to the row', async () => {
    const { row, zone, scroller } = scene();
    const done = assemble(row, () => '<orb-avatar></orb-avatar>', zone, null, scroller);
    await vi.advanceTimersByTimeAsync(200); scroller.scrollTop = 98; await vi.advanceTimersByTimeAsync(2000);
    const fly = calls.find((c) => c.o.duration === 640 && c.keyframes.length === 3);
    /* from (600, 530) to the edge at x 300 with y unchanged, then to the row's orb (34, 214) */
    expect(fly?.keyframes[1]).toMatchObject({ transform: expect.stringMatching(/^translate\(-300px, 0px\) scale\(/) });
    expect(fly?.keyframes[2]).toMatchObject({ transform: expect.stringMatching(/^translate\(-566px, -316px\) scale\(0\.636/) });
    await vi.advanceTimersByTimeAsync(700); await done;
  });
});

describe('story: one speaker, and the team assembling', () => {
  it('O-M6a: the next setup page wears the same eyes, travelling 640 from where they stood after the old parts go (120)', () => {
    const logo = document.createElement('boopis-logo'); logo.setAttribute('state', 'compute'); document.body.append(logo);
    const page = document.createElement('section'); page.innerHTML = '<div data-kit-part="SetupMark"><boopis-logo></boopis-logo></div>'; document.body.append(page);
    box(page.querySelector('[data-kit-part]') as Element, 44); box(logo, 44);
    keepSpeaker({ logo, rect: new DOMRect(300, 400, 96, 96), font: '96px' }, page, true);
    expect(page.querySelector('boopis-logo'), 'the same element').toBe(logo);
    expect(logo.hasAttribute('state'), 'with the new page\'s attributes').toBe(false);
    expect(calls[0]?.o).toMatchObject({ duration: 640, delay: 120, easing: TOKENS['--ease-travel'], fill: 'backwards' });
  });
  it('O-M4: a newborn is made 44 over the composer, then flies 640 to its row, 44 to 28, and the row shows as it lands', async () => {
    const row = document.createElement('div'); row.innerHTML = '<orb-avatar></orb-avatar><div class="k7-lrow__text">kai</div>'; document.body.append(row);
    box(row.querySelector('orb-avatar') as Element, 28);
    const zone = document.createElement('div'); box(zone, 400); document.body.append(zone);
    const sizes: number[] = [];
    const done = assemble(row, (size) => { sizes.push(size); return '<orb-avatar></orb-avatar>'; }, zone, null);
    expect(calls.filter((c) => c.o.fill === 'forwards' && c.keyframes.every((k) => k.opacity === 0)).length, 'the row waits hidden').toBe(2);
    await Promise.resolve(); await Promise.resolve();
    expect(sizes).toEqual([44]);
    expect(calls.find((c) => c.o.duration === 380)?.keyframes[0]).toMatchObject({ opacity: 0, transform: 'scale(.45)' });
    vi.advanceTimersByTime(1000);
    const fly = calls.find((c) => c.o.duration === 640);
    expect(fly?.o.easing).toBe(TOKENS['--ease-travel']);
    expect(String(fly?.keyframes[1]?.transform)).toMatch(/scale\(0\.636/);
    let all = false; void landedAll().then(() => { all = true; });
    await Promise.resolve(); expect(all, 'what comes next waits while a newborn is on its way').toBe(false);
    vi.advanceTimersByTime(640);
    await done;
    expect(document.querySelector('.hx-ob-born'), 'gone once it has landed').toBeNull();
    await Promise.resolve(); expect(all, 'and goes on once it has landed').toBe(true);
  });
});

/* O-M6b's hand-off waits up to --dur-hold for mark A, the logomark of the new session's canvas. Where the app opens on an existing session
   (the e2e mock has no launch controls, so its session view never draws a canvas; an upgrader has sessions) there is no mark A to wait for. */
describe('story: the app opens round the speaker (O-M6b)', () => {
  const ready = (): void => { emit('hx:ready', { state: {} } as never); vi.advanceTimersByTime(20); };
  const setup = (): { root: HTMLElement; part: HTMLElement; app: HTMLElement } => {
    document.body.insertAdjacentHTML('beforeend', '<div id="hx-app" class="is-booting"><div id="hx-side"></div><div id="hx-view-session" class="is-active"><div class="ss-new"><div class="ss-new__canvas"></div></div></div></div>' +
      '<div class="hx-first-run"><section class="k7-setup"><div data-kit-part="SetupMark"><boopis-logo></boopis-logo></div><h1>Hi</h1></section></div>');
    const root = document.querySelector<HTMLElement>('.hx-first-run') as HTMLElement, part = root.querySelector<HTMLElement>('[data-kit-part]') as HTMLElement;
    box(part, 96); box(part.querySelector('boopis-logo') as Element, 96);
    return { root, part, app: document.getElementById('hx-app') as HTMLElement };
  };
  const markA = (app: HTMLElement): HTMLElement => {
    const a = document.createElement('div'); a.className = 'k7-logomark'; a.innerHTML = '<boopis-logo></boopis-logo>'; box(a.firstElementChild as Element, 48);
    app.querySelector('.ss-new__canvas')?.append(a); return a;
  };
  const travel = (part: HTMLElement): Call | undefined => calls.find((c) => c.el === part && c.o.duration === 680);
  it('mark A there at the shell\'s first frame: the speaker travels into it for 680 from 120, with no waiting out the hold', () => {
    const { root, part, app } = setup(); const a = markA(app);
    openApp(root); ready();
    expect(travel(part)?.o).toMatchObject({ delay: 120, easing: TOKENS['--ease-travel'], fill: 'forwards' });
    expect(String(travel(part)?.keyframes[1]?.transform)).toMatch(/scale\(0\.5\)/);
    expect(a.style.visibility, 'mark A shows the frame the speaker lands').toBe('hidden');
    vi.advanceTimersByTime(800); expect(root.isConnected).toBe(false); expect(a.style.visibility).toBe('');
  });
  it('mark A drawn within the hold (the canvas draws as its data comes) still gets the travel', () => {
    const { root, part, app } = setup();
    openApp(root); ready();
    vi.advanceTimersByTime(400); expect(travel(part), 'still waiting').toBeUndefined();
    markA(app); vi.advanceTimersByTime(20);
    expect(travel(part)).toBeTruthy();
  });
  it('no canvas (the app opens on an existing session): the hold is waited out whole, then the page as a whole fades over 200, its ground with it, and goes', () => {
    const { root, part, app } = setup();
    app.querySelector('.ss-new')?.setAttribute('hidden', '');
    openApp(root); ready();
    vi.advanceTimersByTime(960); expect(calls.some((c) => c.el === root), 'nothing has moved before the hold is up').toBe(false);
    expect(root.isConnected).toBe(true);
    vi.advanceTimersByTime(60);
    expect(travel(part), 'no mark A: no travel').toBeUndefined();
    expect(calls.find((c) => c.el === root)?.o, 'the hand-off: one fade of the page itself, 200 ms on the sharp ease').toMatchObject({ duration: 200, easing: TOKENS['--ease-sharp'], fill: 'forwards' });
    expect(calls.find((c) => c.el === root)?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(root.hasAttribute('data-opening'), 'the page\'s ground stays under its fade, never dropped in one frame').toBe(false);
    expect(calls.some((c) => c.el !== root && c.keyframes.some((k) => k.opacity === 0 && c.o.fill === 'forwards' && c.el.closest('.hx-first-run'))), 'its parts do not fade apart from it').toBe(false);
    vi.advanceTimersByTime(140); expect(root.isConnected, 'there until the fade has run').toBe(true);
    vi.advanceTimersByTime(100); expect(root.isConnected).toBe(false);
  });
  it('no canvas under reduced motion: the same single fade, over the dip', () => {
    mode.reduced = true;
    try {
      const { root, app } = setup();
      app.querySelector('.ss-new')?.setAttribute('hidden', '');
      openApp(root); ready(); vi.advanceTimersByTime(1100);
      expect(calls.find((c) => c.el === root)?.o).toMatchObject({ duration: 160, easing: 'linear', fill: 'forwards' });
      expect(root.hasAttribute('data-opening')).toBe(false);
      vi.advanceTimersByTime(170); expect(root.isConnected).toBe(false);
    } finally { mode.reduced = false; }
  });
});
