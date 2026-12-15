// @vitest-environment jsdom
/* The first run's motion (motion.ts): the travels and the morph take the spec's times from the tokens (ONBOARDING.md, Motion spec). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emit } from '../../core/bus';
import { assemble, flyIn, keepSpeaker, landed, landedAll, morphMark, openApp, seatSpeaker, stepCanvas, warmFaces } from './motion';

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
  const drawn = (app: HTMLElement): void => { app.querySelector('#hx-view-session')?.setAttribute('data-drawn', ''); app.querySelector('.ss-new')?.setAttribute('hidden', ''); };
  it('a session drawn and no canvas: the hand-off goes as soon as the view has drawn, the page fading as a whole over 200, its ground with it', () => {
    const { root, part, app } = setup(); drawn(app);
    openApp(root); ready();
    expect(root.isConnected, 'no waiting out the hold: it is on its way at the first frame').toBe(true);
    expect(travel(part), 'no mark A: no travel').toBeUndefined();
    expect(calls.find((c) => c.el === root)?.o, 'the hand-off: one fade of the page itself, 200 ms on the sharp ease').toMatchObject({ duration: 200, easing: TOKENS['--ease-sharp'], fill: 'forwards' });
    expect(calls.find((c) => c.el === root)?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(root.hasAttribute('data-opening'), 'the page\'s ground stays under its fade, never dropped in one frame').toBe(false);
    expect(calls.some((c) => c.el !== root && c.keyframes.some((k) => k.opacity === 0 && c.o.fill === 'forwards' && c.el.closest('.hx-first-run'))), 'its parts do not fade apart from it').toBe(false);
    vi.advanceTimersByTime(150); expect(root.isConnected, 'there until the fade has run').toBe(true);
    vi.advanceTimersByTime(100); expect(root.isConnected, 'gone long before the hold would have been up').toBe(false);
  });
  it('a canvas still to come (the view has drawn nothing yet): the hold is kept, and a view that draws a session within it ends the wait there', () => {
    const { root, app } = setup();
    app.querySelector('.ss-new')?.setAttribute('hidden', '');
    openApp(root); ready();
    vi.advanceTimersByTime(600); expect(calls.some((c) => c.el === root), 'still waiting').toBe(false);
    drawn(app); vi.advanceTimersByTime(20);
    expect(calls.some((c) => c.el === root && c.o.duration === 200), 'the session has drawn: on its way').toBe(true);
  });
  it('nothing ever drawn: the hold is waited out whole, then the same fade', () => {
    const { root, part, app } = setup();
    app.querySelector('.ss-new')?.setAttribute('hidden', '');
    openApp(root); ready();
    vi.advanceTimersByTime(960); expect(calls.some((c) => c.el === root), 'nothing has moved before the hold is up').toBe(false);
    vi.advanceTimersByTime(60);
    expect(travel(part)).toBeUndefined();
    expect(calls.find((c) => c.el === root)?.o).toMatchObject({ duration: 200 });
  });
  it('mark A there keeps its hold and its travel even where a session has drawn too', () => {
    const { root, part, app } = setup(); const a = markA(app); app.querySelector('#hx-view-session')?.setAttribute('data-drawn', '');
    openApp(root); ready();
    expect(travel(part)?.o).toMatchObject({ delay: 120, fill: 'forwards' });
    expect(a.style.visibility).toBe('hidden');
  });
  it('a session drawn under reduced motion: the same single fade, over the dip, as soon as it has drawn', () => {
    mode.reduced = true;
    try {
      const { root, app } = setup(); drawn(app);
      openApp(root); ready();
      expect(calls.find((c) => c.el === root)?.o).toMatchObject({ duration: 160, easing: 'linear', fill: 'forwards' });
      expect(root.hasAttribute('data-opening')).toBe(false);
      vi.advanceTimersByTime(170); expect(root.isConnected).toBe(false);
    } finally { mode.reduced = false; }
  });
});

/* the logo works out a face the first time it wears a state (~30 ms for `compute`); done at rest on a logo nobody sees, never as Start is pressed */
describe('story: the faces worked out at rest', () => {
  it('after the hold, on a hidden logo that is gone again, each face the pages wear is worn once', () => {
    const worn: string[] = [], was = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (this: Element, n: string, v: string) { if (this.localName === 'boopis-logo' && n === 'state') worn.push(v + (this.closest('.hx-fr-warm') ? ':hidden' : '')); return was.call(this, n, v); } as never;
    try {
      warmFaces();
      vi.advanceTimersByTime(900); expect(worn, 'nothing while the first page builds up').toEqual([]);
      vi.advanceTimersByTime(200);
      expect(worn).toEqual(['compute:hidden', 'thinking:hidden']);
      expect(document.querySelector('.hx-fr-warm'), 'no trace of it on the page').toBeNull();
    } finally { Element.prototype.setAttribute = was; }
  });
});

describe('story: the speaker seated before the page is in', () => {
  it('the swap is made where nothing is connected, and the travel is read and started once the page is in', () => {
    const from = document.createElement('boopis-logo'); from.setAttribute('look', ''); box(from, 96);
    const old = document.createElement('section'); old.innerHTML = '<div data-kit-part="SetupMark"></div>'; old.firstElementChild?.append(from); document.body.append(old);
    const stage = document.createElement('div'); stage.innerHTML = '<section><div data-kit-part="SetupMark"><boopis-logo state="compute"></boopis-logo></div></section>';
    const page = stage.firstElementChild as HTMLElement, fresh = page.querySelector('boopis-logo') as HTMLElement;
    box(page.querySelector('[data-kit-part]') as Element, 44);
    const finish = seatSpeaker({ logo: from, rect: new DOMRect(300, 400, 96, 96), font: '96px' }, page, true);
    expect(page.querySelector('boopis-logo'), 'the same element, in the page that is not in yet').toBe(from);
    expect(fresh.isConnected).toBe(false); expect(from.isConnected).toBe(false);
    expect(from.getAttribute('state'), 'with the new page\'s attributes').toBe('compute'); expect(from.hasAttribute('look')).toBe(false);
    expect(calls, 'nothing travels before the page is in').toEqual([]);
    document.body.append(page); box(from, 44);
    finish?.();
    expect(calls[0]?.o).toMatchObject({ duration: 640, delay: 120, easing: TOKENS['--ease-travel'], fill: 'backwards' });
  });
  it('a page without a state of its own brings the carried eyes back to rest (O-P04c after O-P04a\'s listening)', () => {
    const from = document.createElement('boopis-logo') as HTMLElement & { morph?: (s: string | null) => void }; from.setAttribute('state', 'listening');
    const said: (string | null)[] = []; from.morph = (st) => { said.push(st); };
    const old = document.createElement('section'); old.innerHTML = '<div data-kit-part="SetupMark"></div>'; old.firstElementChild?.append(from); document.body.append(old);
    const stage = document.createElement('div'); stage.innerHTML = '<section><div data-kit-part="SetupMark"><boopis-logo look=""></boopis-logo></div></section>';
    seatSpeaker({ logo: from, rect: new DOMRect(300, 400, 44, 44), font: '44px' }, stage.firstElementChild as HTMLElement, false);
    expect(from.hasAttribute('state')).toBe(false);
    expect(said).toEqual([null]);
  });
});

describe('story: the Sessions part\'s steps (clip O-M6b)', () => {
  const canvas = (h: string, y: number): HTMLElement => {
    const c = document.createElement('div'); c.className = 'ss-new__canvas';
    c.innerHTML = '<div class="k7-logomark"><boopis-logo state="idle"></boopis-logo></div><p class="ss-new__h">' + h + '</p><div class="ss-new__launch"></div>';
    const logo = c.querySelector('boopis-logo') as HTMLElement;
    c.dataset['y'] = String(y);   /* the eyes stand where the canvas they are in holds them */
    logo.getBoundingClientRect = () => { const t = Number(logo.closest<HTMLElement>('.ss-new__canvas')?.dataset['y']); return ({ left: 100, top: t, width: 44, height: 44, right: 144, bottom: t + 44, x: 100, y: t, toJSON: () => ({}) }) as DOMRect; };
    box(c, 600);
    return c;
  };
  it('one speaker travels to the next step (never drawn again), the step it leaves fades as a picture and the words come in one by one; only transform and opacity move', () => {
    const slot = document.createElement('div'), old = canvas('Add a folder to start', 300), fresh = canvas('How careful should sessions be?', 200);
    document.body.append(slot); slot.append(old);
    const speaker = old.querySelector('boopis-logo');
    let arrived: Element | null = null;
    stepCanvas(old, fresh, slot, (l) => { arrived = l; });
    expect(fresh.querySelector('boopis-logo'), 'the same eyes, in the next step').toBe(speaker);
    expect(old.querySelector('boopis-logo'), 'never two faces').toBeNull();
    expect(old.getAttribute('aria-hidden')).toBe('true');
    const travel = calls.find((c) => c.el === fresh.querySelector('.k7-logomark'));
    expect(travel?.o.duration).toBe(640);
    expect(travel?.keyframes[0]).toMatchObject({ transform: 'translate(0px, 100px)' });
    const words = calls.filter((c) => c.el.parentElement === fresh && c.el !== travel?.el).map((c) => c.o.delay);
    expect(words, 'the words come in as the eyes land, after they have passed').toEqual([440, 460]);
    for (const c of calls) for (const k of c.keyframes) expect(Object.keys(k).filter((p) => !['offset', 'easing', 'composite'].includes(p)).every((p) => p === 'transform' || p === 'opacity')).toBe(true);
    vi.advanceTimersByTime(640);
    expect(arrived).toBe(speaker);
  });
  it('reduced motion: the old step dips out and the new one in, nothing travels', () => {
    mode.reduced = true;
    try {
      const slot = document.createElement('div'), old = canvas('a', 300), fresh = canvas('b', 200);
      document.body.append(slot); slot.append(old);
      stepCanvas(old, fresh, slot);
      expect(calls.some((c) => c.keyframes.some((k) => 'transform' in k))).toBe(false);
      expect(calls.find((c) => c.el === fresh)?.o.duration).toBe(240);
    } finally { mode.reduced = false; }
  });
});

describe('story: a step that has arrived takes the pointer, whatever the engine does with animations', () => {
  it('the step it leaves is gone on the timer even when its fade never finishes (WebKitGTK), and never takes the pointer meanwhile', () => {
    const slot = document.createElement('div'); document.body.append(slot);
    const old = document.createElement('div'); old.className = 'ss-new__canvas'; old.innerHTML = '<div class="k7-logomark"><boopis-logo></boopis-logo></div><button>Add a project</button>';
    const fresh = document.createElement('div'); fresh.className = 'ss-new__canvas'; fresh.innerHTML = '<div class="k7-logomark"><boopis-logo></boopis-logo></div><div class="k7-block"><button>Use Auto-accept edits</button></div>';
    for (const l of [old, fresh]) { const g = l.querySelector('boopis-logo') as HTMLElement; g.getBoundingClientRect = () => ({ left: 100, top: 100, width: 44, height: 44, right: 144, bottom: 144, x: 100, y: 100, toJSON: () => ({}) }) as DOMRect; box(l, 600); }
    slot.append(old);
    stepCanvas(old, fresh, slot);   /* the stub's animations have no \`finished\`: they never end */
    expect(old.style.pointerEvents).toBe('none');
    vi.advanceTimersByTime(120);
    expect(old.isConnected, 'removed on the timer').toBe(false);
    expect([...slot.querySelectorAll('[inert]')], 'nothing of the new step is held').toEqual([]);
  });
});
