/* The first run's motion (ONBOARDING.md; clips O-M3, O-M4, O-M6, O-M7, O-M8): one speaker into the app, a pick's flight, the bots waking,
   the oo mark becoming the boopis bot, the team assembling. Transform and opacity only (R1), token times (R2), a dip when reduced (R10). */
import { oc, settle } from '@boopis/ui';
import { reduced as reducedMotion } from '../../core/dom';
import { on } from '../../core/bus';
import { sinceSwitch, withFade } from './handoff';

/** a duration or curve token as the v7 root resolves it (0 ms or linear where no sheet is loaded) */
const read = (name: string, el: Element): string => getComputedStyle(el).getPropertyValue(name).trim();
const dur = (name: string, el: Element = document.body): number => { const v = read(name, el), n = parseFloat(v); return Number.isNaN(n) ? 0 : /ms$/.test(v) ? n : n * 1000; };
const ease = (name: string, el: Element = document.body): string => read(name, el) || 'linear';
const later = (ms: number, fn: () => void): void => { window.setTimeout(fn, ms); };
const centre = (r: DOMRect): [number, number] => [r.left + r.width / 2, r.top + r.height / 2];
const dip = (el: Element): Animation => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur('--dur-dip', el), easing: 'linear' });

/** O-M7: the bot a goal's pick sends leaves the card's head from `from` and lands in its tile (`to`, the orb drawn there): a turn as it
    takes off, a travel with a 40 px arc, then happy with a poke as it lands, and back to rest */
export function flyIn(to: HTMLElement, from: DOMRect): void {
  const orb = to.querySelector('orb-avatar'), r = to.getBoundingClientRect();
  if (!r.width || typeof to.animate !== 'function') return;
  if (reducedMotion()) { dip(to); return; }
  const [fx, fy] = centre(from), [tx, ty] = centre(r), k = from.width / r.width, d = dur('--dur-pick', to), arc = read('--pick-arc', to) || '40px';
  oc(orb, 'spin', 'turntable');
  to.animate([{ transform: `translate(${fx - tx}px, ${fy - ty}px) scale(${k})` }, { transform: 'none' }], { duration: d, easing: ease('--ease-travel', to) });
  orb?.animate([{ transform: 'none', easing: ease('--ease-out', to) }, { offset: 0.5, transform: `translateY(-${arc})`, easing: ease('--ease-io', to) }, { transform: 'none' }], { duration: d, easing: 'linear' });
  later(d, () => { settle(orb, 'happy'); oc(orb, 'poke', 0.4, { react: false }); later(dur('--dur-hold', to), () => { settle(orb, 'idle'); }); });
}

/** O-M3: the example bots wake a phrase apart (wake, then moss curious and iris a double take), turn happy with a poke, and blink in turn */
export function wakeTeam(box: HTMLElement): void {
  const orbs = [...box.querySelectorAll<HTMLElement>('orb-avatar')];
  if (!orbs.length) return;
  if (reducedMotion()) { for (const o of orbs) dip(o); return; }
  const gap = dur('--dur-hold-phrase', box), beat = dur('--dur-3', box);
  orbs.forEach((o, i) => {
    later(i * gap, () => { oc(o, 'emote', i === 1 ? 'curious' : i === 2 ? 'doubletake' : 'wake'); });
    later(i * gap + 2 * beat, () => { settle(o, 'happy'); oc(o, 'poke', 0.35, { react: false }); });
    later(i * gap + 2 * beat + dur('--dur-hold', box), () => { settle(o, 'idle'); });
  });
  orbs.forEach((o, i) => { later(orbs.length * gap + dur('--dur-hold', box) + i * dur('--stagger', box), () => { oc(o, 'blink'); }); });
}

/* ── O-M8, the hand-off: the oo mark on the canvas becomes the boopis bot where it stands, then the bot travels to its chat's head ── */
/** the bot at rest facing you, still, for its glide: its home turned to the front (orb3's rest pose is turned), no jelly to wobble */
const upright = (o: Element | null): void => { o?.setAttribute('home', '0 0 0'); o?.setAttribute('jelly', '0'); settle(o, 'idle'); };
let born: DOMRect | null = null, bornEl: HTMLElement | null = null;
const letGo = (): void => { bornEl?.remove(); bornEl = null; };
/** the mark's eyes shrink and drop into the body as it grows round them, never two faces (times from the morph's tokens, ONBOARDING.md);
    `orbHTML` draws the boopis bot at a size and state. Resolves when the tab is due to switch; `landed` then takes where the bot stands */
export function morphMark(mark: HTMLElement, orbHTML: (size: number, state?: string) => string): Promise<void> {
  const r = mark.getBoundingClientRect();
  born = r.width ? r : null;
  if (!born || typeof mark.animate !== 'function') return Promise.resolve();
  if (reducedMotion()) {   /* O-M8r: a dip from the mark to the bot where it stands (out, a gap, in), then the switch; the bot dips in at its chat's head (landed) */
    const edge = dur('--dur-dip-edge', mark), gap = dur('--dur-dip-gap', mark), bot = document.createElement('div');
    bot.className = 'hx-ob-born'; bot.setAttribute('aria-hidden', 'true'); bot.innerHTML = orbHTML(Math.round(r.width), 'idle');
    bot.style.cssText = `left:${String(r.left)}px;top:${String(r.top)}px;width:${String(r.width)}px;height:${String(r.height)}px;opacity:0`;
    document.body.append(bot); bornEl = bot;
    mark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: edge, easing: 'linear', fill: 'forwards' });
    bot.animate([{ opacity: 0 }, { opacity: 1 }], { duration: edge, delay: edge + gap, easing: 'linear', fill: 'forwards' });
    return new Promise((done) => { later(edge + gap + edge + dur('--dur-hold', mark), () => { done(); later(dur('--dur-hold', mark), () => { if (bornEl === bot) letGo(); }); }); });
  }
  const host = document.createElement('div');
  host.className = 'hx-ob-born'; host.setAttribute('aria-hidden', 'true');
  /* hidden until its body appears, so the bot is opaque from its first frame and never there before the eyes have started to drop */
  host.style.cssText = `left:${String(r.left)}px;top:${String(r.top)}px;width:${String(r.width)}px;height:${String(r.height)}px;opacity:0`;
  host.innerHTML = orbHTML(Math.round(r.width), 'sleeping');
  document.body.append(host);
  const spring = ease('--spring', mark), grow = dur('--dur-morph', mark), body = dur('--delay-morph-body', mark);
  mark.animate([{ transform: 'none' }, { transform: `translateY(${String(r.width * 0.18)}px) scale(.35)` }], { duration: grow, easing: spring, fill: 'forwards' });
  mark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur('--dur-morph-fade', mark), delay: dur('--delay-morph-fade', mark), easing: 'linear', fill: 'forwards' });
  host.animate([{ opacity: 1, transform: 'scale(.45)' }, { opacity: 1, transform: 'none' }], { duration: grow, delay: body, easing: spring, fill: 'forwards' });
  const orb = host.querySelector('orb-avatar');
  return new Promise((done) => {
    later(dur('--delay-morph-wake', mark), () => { settle(orb, 'idle'); oc(orb, 'emote', 'wake'); });
    later(dur('--delay-morph-happy', mark), () => { settle(orb, 'happy'); oc(orb, 'poke', 0.5, { react: false }); });
    /* it stays where it was born until the chat's head takes over (landed), so no frame is without it; never longer than a hold */
    later(dur('--delay-morph-tab', mark), () => { upright(orb); born = host.getBoundingClientRect(); bornEl = host; later(dur('--dur-hold', mark), () => { if (bornEl === host) letGo(); }); done(); });
  });
}
/** the bot born on the canvas travels to the chat's head (a hop as it lands) while the chat comes in, and the greeting follows line by line;
    false when no hand-off is in flight. The bot flies in its own layer, so no frame is without it, and the head waits where it lands */
export function landed(head: HTMLElement | null, lines: readonly HTMLElement[]): boolean {
  const from = born, fly = bornEl; born = null; bornEl = null;
  if (from && head && reducedMotion() && typeof head.animate === 'function') {   /* the bot dips in at the head first, then the words, one after another */
    fly?.remove(); withFade(() => undefined); dip(head);
    lines.forEach((l, i) => { l.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur('--dur-dip', l), delay: dur('--dur-dip', l) + i * dur('--dur-3', l), easing: 'linear', fill: 'backwards' }); });
    return true;
  }
  if (!from || !head || !fly) { fly?.remove(); return false; }
  const r = head.getBoundingClientRect();
  if (!r.width || typeof head.animate !== 'function' || typeof fly.animate !== 'function') { fly.remove(); return false; }
  if (reducedMotion()) { fly.remove(); dip(head); for (const l of lines) dip(l); return true; }
  /* one eased path, upright (the board's O-M8: happy where it is born and where it lands, never on the way), landing as the view's fade ends */
  head.style.visibility = 'hidden';
  withFade(() => {
  fly.querySelector('orb-avatar')?.setAttribute('static', '');   /* at rest and still: drawn once, not each frame of the glide */
  const [fx, fy] = centre(from), [tx, ty] = centre(r), since = sinceSwitch(), travel = Number.isFinite(since) ? Math.max(dur('--dur-2', head), dur('--dur-land', head) - since) : dur('--dur-land', head);
  fly.animate([{ transform: 'none' }, { transform: `translate(${tx - fx}px, ${ty - fy}px) scale(${r.width / from.width})` }], { duration: travel, easing: ease('--ease-travel', head), fill: 'forwards' });
  later(travel, () => {
    head.style.visibility = ''; fly.remove();
    const o = head.querySelector('orb-avatar'); oc(o, 'poke', 0.45, { react: false }); settle(o, 'happy'); later(dur('--dur-hold', head), () => { settle(o, 'idle'); });
  });
  lines.forEach((l, i) => {
    l.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: dur('--dur-2', l), delay: travel + i * dur('--dur-3', l), easing: ease('--ease-sharp', l), fill: 'backwards' });
  });
  });
  return true;
}

/* ── O-M6a: one speaker from setup page to setup page (never redrawn: the next page wears the same eyes) ── */
export interface Speaker { logo: HTMLElement; rect: DOMRect; font: string }
/** the setup page's speaker as it stands now, before the page is drawn again; null where it shows none */
export function speakerOf(root: HTMLElement): Speaker | null {
  const logo = root.querySelector<HTMLElement>('.k7-setup:not(.k7-setup--out) [data-kit-part~="SetupMark"] boopis-logo'), r = logo?.getBoundingClientRect();
  return logo && r?.width ? { logo, rect: r, font: getComputedStyle(logo).fontSize } : null;
}
/** the logo works out a face the first time it wears a state (about 30 ms for `compute`, the working page's, 6 for `thinking`): done once, at rest,
    on a logo nobody sees, so the step that first needs it never takes a frame. A later page wearing the state finds it done */
export function warmFaces(states: readonly string[] = ['compute', 'thinking'], after = dur('--dur-hold', document.body)): void {
  const warm = (): void => {
    const box = document.createElement('div'); box.className = 'hx-fr-warm'; box.setAttribute('aria-hidden', 'true');
    const logo = document.createElement('boopis-logo');
    box.append(logo); document.body.append(box);
    for (const s of states) logo.setAttribute('state', s);
    box.remove();
  };
  later(after, () => { if (typeof requestIdleCallback === 'function') requestIdleCallback(warm, { timeout: 2000 }); else warm(); });
}
/** the page just drawn keeps the speaker: its eyes are the old element, with the new page's attributes; a new step (`travel`) moves it
    from where it stood (640 travel, after the old page's parts go), or, under reduced motion, dips it there and shows it here */
export function keepSpeaker(from: Speaker, page: HTMLElement, travel: boolean): void { seatSpeaker(from, page, travel)?.(); }
/** `keepSpeaker` in two parts, so a page built where it is not connected seats the speaker before it is: the swap now (nothing measures), the
    returned `finish` once the page is in (its place is read and the travel starts) */
export function seatSpeaker(from: Speaker, page: HTMLElement, travel: boolean): (() => void) | null {
  const part = page.querySelector<HTMLElement>('[data-kit-part~="SetupMark"]'), fresh = part?.querySelector('boopis-logo');
  if (!part || !fresh || fresh === from.logo) return null;
  /* reduced motion: the old face itself dips out where it stood, and the page's own face dips in */
  if (travel && reducedMotion() && typeof part.animate === 'function') return () => { dipAcross(part, from, page.parentElement ?? page); };
  from.logo.remove();   /* out of the page it leaves, so its attributes change where nothing is measured */
  const wore = from.logo.getAttribute('state'), rests = !fresh.hasAttribute('state');
  for (const a of [...from.logo.attributes]) if (!fresh.hasAttribute(a.name)) from.logo.removeAttribute(a.name);
  for (const a of [...fresh.attributes]) if (from.logo.getAttribute(a.name) !== a.value) from.logo.setAttribute(a.name, a.value);
  if (wore && rests) (from.logo as Logo).morph?.(null);   /* a page without a state of its own: the eyes go back to rest (O-P04c after O-P04a's listening) */
  fresh.replaceWith(from.logo);
  return () => {
    const to = from.logo.getBoundingClientRect(), box = part.getBoundingClientRect();
    if (!travel || !to.width || typeof part.animate !== 'function') return;
    const [fx, fy] = centre(from.rect), [tx, ty] = centre(to);
    part.style.transformOrigin = String(tx - box.left) + 'px ' + String(ty - box.top) + 'px';
    part.animate([{ transform: `translate(${String(fx - tx)}px, ${String(fy - ty)}px) scale(${String(from.rect.width / to.width)})` }, { transform: 'none' }],
      { duration: dur('--dur-travel', part), delay: dur('--dur-1', part), easing: ease('--ease-travel', part), fill: 'backwards' });
  };
}
/** reduced motion's dip of one face: out where it stood, hidden a beat, then in where it is (never two faces at once) */
function dipAcross(to: HTMLElement, from: Speaker, layer: HTMLElement): number {
  const edge = dur('--dur-dip-edge', to), gap = dur('--dur-dip-gap', to), r = from.rect;
  const ghost = document.createElement('div');
  ghost.className = 'hx-fr-dip'; ghost.setAttribute('aria-hidden', 'true');
  ghost.style.cssText = `left:${String(r.left)}px;top:${String(r.top)}px;width:${String(r.width)}px;height:${String(r.height)}px;font-size:${from.font}`;
  ghost.append(from.logo);
  layer.append(ghost);
  const out = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: edge, easing: 'linear', fill: 'forwards' });
  const gone = (): void => { ghost.remove(); };
  out.finished?.then(gone, gone); later(edge, gone);   /* the timer always releases it; the event only sooner (WebKitGTK may never finish it) */
  const whole = edge + gap + edge;
  to.animate([{ opacity: 0 }, { opacity: 0, offset: (edge + gap) / whole }, { opacity: 1 }], { duration: whole, easing: 'linear' });
  return whole;
}

/* ── O-M6b: the app opens round the speaker, which lands as mark A on the new session's canvas (there is no dock: no bot of your own yet) ── */
const MARK_A = '#hx-view-session.is-active .ss-new:not([hidden]) .ss-new__canvas > .k7-logomark';
/** the session view has drawn a session (`data-drawn`, session/new.ts): there is no canvas, so no mark A is coming */
const NO_CANVAS = '#hx-view-session.is-active[data-drawn]';
/** the first run's page hands the window to the app: it stays over it, inert, until the shell has drawn its first frame (`hx:ready`, so no
    blank frame shows between them), then the app opens round the speaker. Where the app is already up (Change models) it fades at once */
export function openApp(root: HTMLElement, o: { /** the first run's Sessions part is next: mark A is waited for this long (ms), not a hold, so a canvas drawn
    as its data comes is still landed on (the passage is never a cut to an app that is already there) */ markWait?: number } = {}): void {
  root.setAttribute('inert', ''); root.style.pointerEvents = 'none';   /* never over the app's controls, whatever an engine does with inert */
  const app = document.getElementById('hx-app');
  let done = false;
  const once = (f: () => void): void => { if (!done) { done = true; f(); } };
  const fade = (): void => {
    if (reducedMotion() || !root.isConnected) { root.remove(); return; }
    root.setAttribute('data-leaving', '');
    root.addEventListener('transitionend', () => { root.remove(); }, { once: true });
    later(dur('--dur-3', root) * 2, () => { root.remove(); });   /* a transition that never ran (a hidden window) */
  };
  if (!app) { root.remove(); return; }
  if (!app.classList.contains('is-booting')) { once(fade); return; }
  const off = on('hx:ready', () => {
    off();
    const until = performance.now() + Math.max(dur('--dur-hold', root), o.markWait ?? 0);
    /* the session view draws its canvas as its data comes: mark A is waited for the hold; a view that has drawn a session instead has none coming, so the hand-off goes at once */
    const look = (): void => { const a = app.querySelector<HTMLElement>(MARK_A); if (a || performance.now() > until || app.querySelector(NO_CANVAS)) once(() => { opened(root, app, a); }); else requestAnimationFrame(look); };
    look();
  });
  later(8000, () => { off(); once(fade); });   /* a shell that never boots does not leave the first run's page over it */
}
function opened(root: HTMLElement, app: HTMLElement, markA: HTMLElement | null): void {
  const page = root.querySelector<HTMLElement>('.k7-setup:not(.k7-setup--out)'), part = page?.querySelector<HTMLElement>('[data-kit-part~="SetupMark"]');
  const logo = part?.querySelector<HTMLElement & { look?: (x?: number, y?: number) => unknown; morph?: (s?: string | null) => unknown }>('boopis-logo');
  if (!page || typeof page.animate !== 'function') { root.remove(); return; }
  const red = reducedMotion(), t = (n: string): number => dur(n, app), sharp = ease('--ease-sharp', app), dip = t('--dur-dip'), edge = t('--dur-dip-edge');
  /* each part of the app waits hidden from this frame: under reduced motion it only fades, over the dip */
  const show = (el: Element | null | undefined, from: string, d: number, delay: number, easing = sharp): void => {
    el?.animate(red ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }], { duration: red ? dip : d, delay, easing: red ? 'linear' : easing, fill: 'backwards' });
  };
  const side = app.querySelector('#hx-side'), y = (n: string): string => 'translateY(' + read(n, app) + ')';
  if (side && !red) side.animate([{ transform: 'translateX(-' + read('--sp-4', app) + ')' }, { transform: 'none' }], { duration: t('--dur-3'), delay: t('--delay-open-side'), easing: ease('--ease-travel', app), fill: 'backwards' });
  const fadeIn = (el: Element | null, d: number, delay: number): void => { el?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: red ? dip : d, delay, easing: red ? 'linear' : sharp, fill: 'backwards' }); };
  fadeIn(side, t('--dur-2'), t('--delay-open-side'));
  for (const c of app.querySelectorAll('#hx-chrome :is(.k7-chrome__start, .k7-chrome__centre, .k7-chrome__end > :not(.k7-chrome__wc))')) fadeIn(c, t('--dur-2'), t('--delay-open-pill'));
  show(app.querySelector('#hx-view-session.is-active .ss-new__composer'), y('--sp-2'), t('--dur-2'), t('--delay-open-composer'));
  [...(markA?.parentElement?.children ?? [])].filter((w) => w !== markA).forEach((w, i) => { show(w, y('--sp-1'), t('--dur-2'), t('--delay-open-words') + i * t('--stagger')); });
  const target = markA?.querySelector<HTMLElement>('boopis-logo'), to = target?.getBoundingClientRect(), at = logo?.getBoundingClientRect();
  if (!part || !logo || !markA || !to?.width || !at?.width) {   /* no mark A (the app opened on a session): the page as a whole fades into the app, its ground with it */
    const d = red ? dip : t('--dur-2');
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: d, easing: red ? 'linear' : sharp, fill: 'forwards' });
    later(d, () => { root.remove(); });
    return;
  }
  /* the setup page's parts go; its ground is the app's own from here */
  root.setAttribute('data-opening', '');
  for (const p of page.children) if (p !== part && !p.contains(part)) p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: red ? edge : t('--dur-1'), easing: red ? 'linear' : ease('--ease-out', app), fill: 'forwards' });
  if (red) {
    part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: edge, easing: 'linear', fill: 'forwards' });
    const gap = t('--dur-dip-gap'), whole = edge + gap + edge;
    markA.animate([{ opacity: 0 }, { opacity: 0, offset: (edge + gap) / whole }, { opacity: 1 }], { duration: whole, easing: 'linear' });
    later(edge, () => { root.remove(); });
    return;
  }
  /* the speaker faces you and wears mark A's eyes as it travels; mark A shows the frame it lands */
  logo.removeAttribute('look'); logo.look?.();
  const st = target?.getAttribute('state'); if (st) logo.morph?.(st);
  markA.style.visibility = 'hidden';
  const [fx, fy] = centre(at), [tx, ty] = centre(to), box = part.getBoundingClientRect(), land = t('--dur-land'), wait = t('--dur-1');
  part.style.transformOrigin = String(fx - box.left) + 'px ' + String(fy - box.top) + 'px';
  part.animate([{ transform: 'none' }, { transform: `translate(${String(tx - fx)}px, ${String(ty - fy)}px) scale(${String(to.width / at.width)})` }], { duration: land, delay: wait, easing: ease('--ease-travel', app), fill: 'forwards' });
  later(wait + land, () => { markA.style.visibility = ''; root.remove(); landedOn?.(markA); });
}
/** what mark A does once it has landed from the setup page (session/new.ts: it goes on speaking, looking at what it asks for) */
let landedOn: ((mark: HTMLElement) => void) | null = null;
export function onMarkLanded(fn: ((mark: HTMLElement) => void) | null): void { landedOn = fn; }

/* ── O-M6b, the Sessions part's steps (ob3-motion.js stepsB): one speaker, never redrawn, travels to where the next step holds it while the
   step it leaves fades as a picture and the next step's words come in behind it; reduced motion dips the old step out and the new in ── */
type Logo = HTMLElement & { look?: (x?: number, y?: number) => unknown; blink?: () => unknown; morph?: (s?: string | null) => unknown };
/** put `fresh` in `slot` in place of the canvas `old`, the speaker carried over; `then` runs once it has arrived, `words` as the next step's
    words start to come in (what goes with them keeps their clock) */
export function stepCanvas(old: HTMLElement, fresh: HTMLElement, slot: HTMLElement, then?: (logo: Logo | null) => void, words?: () => void): void {
  const from = old.querySelector<Logo>('boopis-logo'), to = fresh.querySelector<Logo>('boopis-logo'), r = from?.getBoundingClientRect(), box = old.getBoundingClientRect();
  if (!from || !to || !r?.width || typeof fresh.animate !== 'function') { slot.replaceChildren(fresh); words?.(); then?.(to); return; }
  /* the eyes are the old element, wearing the new step's attributes (a state, a label): one speaker, never two faces */
  from.remove();
  for (const a of [...from.attributes]) if (!to.hasAttribute(a.name)) from.removeAttribute(a.name);
  for (const a of [...to.attributes]) if (from.getAttribute(a.name) !== a.value) from.setAttribute(a.name, a.value);
  to.replaceWith(from);
  /* the old step, as a picture where it stood: never wired, never read, gone once faded */
  old.setAttribute('aria-hidden', 'true'); old.setAttribute('inert', ''); old.classList.add('hx-ob-ghost');
  old.style.cssText = `left:${String(box.left)}px;top:${String(box.top)}px;width:${String(box.width)}px;height:${String(box.height)}px;pointer-events:none`;
  slot.append(fresh);
  const red = reducedMotion(), edge = dur('--dur-dip-edge', fresh), gap = dur('--dur-dip-gap', fresh), out = dur('--dur-1', fresh);
  const fade = old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: red ? edge : out, easing: red ? 'linear' : ease('--ease-out', fresh), fill: 'forwards' });
  const gone = (): void => { old.remove(); };
  fade.finished?.then(gone, gone); later(red ? edge : out, gone);   /* the timer always removes the picture; the event only sooner */
  if (red) {
    const whole = edge + gap + edge;
    fresh.animate([{ opacity: 0 }, { opacity: 0, offset: (edge + gap) / whole }, { opacity: 1 }], { duration: whole, easing: 'linear' });
    later(edge + gap, () => { words?.(); });
    later(whole, () => { then?.(from); });
    return;
  }
  const mark = from.closest<HTMLElement>('.k7-logomark') ?? from, at = from.getBoundingClientRect(), travel = dur('--dur-travel', fresh);
  const [fx, fy] = centre(r), [tx, ty] = centre(at);
  mark.animate([{ transform: `translate(${String(fx - tx)}px, ${String(fy - ty)}px)` }, { transform: 'none' }], { duration: travel, easing: ease('--ease-travel', fresh), fill: 'backwards' });
  /* the next step's words, one after another, once the eyes have passed over them: they arrive as the eyes land (the stagger apart) */
  const said = [...fresh.children].filter((c) => c !== mark && !c.contains(mark));
  const y = 'translateY(' + (read('--sp-1', fresh) || '4px') + ')', step = dur('--stagger', fresh), d2 = dur('--dur-2', fresh), come = Math.max(out, travel - d2);
  said.forEach((w, i) => { w.animate([{ opacity: 0, transform: y }, { opacity: 1, transform: 'none' }], { duration: d2, delay: come + i * step, easing: ease('--ease-sharp', fresh), fill: 'backwards' }); });
  later(come, () => { words?.(); });
  later(travel, () => { then?.(from); });
}
/** the speaker looks at what it asks for (the eyes turn toward `target`), holds a while, and turns back to you with a blink (the clip's
    poseTo, then "you"); `back` runs as it turns back */
export function lookAtThen(logo: Logo | null, target: Element | null, back?: () => void): void {
  const a = logo?.getBoundingClientRect(), b = target?.getBoundingClientRect();
  if (!logo?.look || !a?.width || !b?.width || reducedMotion()) { back?.(); return; }
  const [mx, my] = centre(a), [tx, ty] = centre(b), dx = tx - mx, dy = my - ty, m = Math.max(Math.abs(dx), Math.abs(dy)) || 1;
  logo.look(dx / m, dy / m);
  later(dur('--dur-hold', logo), () => { if (!logo.isConnected) return; logo.look?.(); logo.blink?.(); back?.(); });
}
/** the speaker is glad (Ready): happy with its hop for a hold, then back to rest */
export function gladThen(logo: Logo | null): void {
  if (!logo?.morph || reducedMotion()) return;
  logo.morph('happy');
  later(dur('--dur-hold', logo), () => { if (logo.isConnected) logo.morph?.(null); });
}

/* ── O-M4: the team assembles (O-B08): each newborn bot is made above the composer, looking at boopis, then flies to its row ── */
let flights: Promise<void> = Promise.resolve();
/** a bot the build just made: its row waits hidden while the log scrolls up (`scroller`, the chat's scroll area) to leave empty ground, the bot is born
    44 over the composer (`above`), looks at `boopis`, turns and flies along that ground, out of the chat, up to the row's orb (640, 44 to 28); reduced motion jumps and dips */
export function assemble(row: HTMLElement, orbHTML: (size: number) => string, above: Element | null, boopis: Element | null, scroller: HTMLElement | null = null): Promise<void> {
  const orb = row.querySelector<HTMLElement>('orb-avatar'), text = row.querySelector<HTMLElement>('.k7-lrow__text');
  if (!orb || typeof row.animate !== 'function') return flights;
  const holds = [orb, text].flatMap((el) => (el ? [el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: dur('--dur-1', row), fill: 'forwards' })] : []));
  const flight = flights.then(() => fly(row, orb, text, orbHTML, above, boopis, scroller)).finally(() => { for (const h of holds) h.cancel(); });
  flights = flight.catch(() => undefined);
  return flights;
}
/** resolves once every newborn made so far has landed: what the build shows next waits for it, so no newborn is drawn over it */
export const landedAll = (): Promise<void> => flights;

/* the log ends above where the newborn is born: the chat's own scroll area scrolls up by what is missing (a jump when reduced), with a spacer at the log's foot
   where it ends too soon for that; the spacer goes when the step is over (`clearRoom`) */
const ROOM = 'hx-ob-room';
export function clearRoom(scroller: ParentNode | null): void { scroller?.querySelector(':scope > .' + ROOM)?.remove(); }
/** where the thread's lowest content ends: the log's own children, and a part that has no box of its own (the first run's `display: contents`) by its children */
function lowest(parent: Element): number {
  let low = -Infinity;
  for (const c of parent.children) {
    if (c.classList.contains(ROOM)) continue;
    const r = c.getBoundingClientRect();
    if (r.height > 0 || r.width > 0) low = Math.max(low, r.bottom); else low = Math.max(low, lowest(c));
  }
  return low;
}
function makeRoom(scroller: HTMLElement | null, top: number): Promise<void> | null {
  const log = scroller?.querySelector<HTMLElement>('.bt-log');
  if (!scroller || !log) return null;
  const need = Math.ceil(lowest(log) + (parseFloat(read('--sp-4', scroller)) || 0) - top);
  if (need <= 0) return null;
  const spare = (): number => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
  /* the scroll area's own padding already gives some of the room: the spacer adds what is still missing, measured a frame after it is there */
  const gap = (): HTMLElement => log.querySelector<HTMLElement>(':scope > .' + ROOM) ?? log.appendChild(Object.assign(document.createElement('div'), { className: ROOM }));
  const grow = (by: number): void => { const g = gap(); g.setAttribute('aria-hidden', 'true'); g.style.height = String((parseFloat(g.style.height) || 0) + Math.ceil(by)) + 'px'; };
  const frames = (n: number, then: () => void): void => { requestAnimationFrame(() => { if (n > 0 && spare() < need) { grow(need - spare()); frames(n - 1, then); } else then(); }); };
  return new Promise((done) => {
    const go = (): void => {
      const to = scroller.scrollTop + need;
      if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ top: to, behavior: reducedMotion() ? 'auto' : 'smooth' }); else scroller.scrollTop = to;
      const until = performance.now() + dur('--dur-hold', scroller) * 2;
      const look = (): void => { if (Math.abs(scroller.scrollTop - to) < 1 || performance.now() > until) done(); else requestAnimationFrame(look); };
      look();
    };
    if (spare() < need) { grow(need - Math.max(spare(), 0)); frames(4, go); } else go();
  });
}
function fly(row: HTMLElement, orb: HTMLElement, text: HTMLElement | null, orbHTML: (size: number) => string, above: Element | null, boopis: Element | null, scroller: HTMLElement | null): Promise<void> {
  const to = orb.getBoundingClientRect(), size = parseFloat(read('--orb-main', row)) || to.width, z = above?.getBoundingClientRect();
  if (!row.isConnected || !to.width || !z?.width) return Promise.resolve();
  const bx = z.left + z.width / 2, by = z.top - (parseFloat(read('--sp-7', row)) || 0) - size / 2;
  const go = (): Promise<void> => (row.isConnected ? newborn(row, orb, text, orbHTML, boopis, to, size, bx, by, scroller?.getBoundingClientRect().left ?? null) : Promise.resolve());
  const room = makeRoom(scroller, by - size / 2);
  return room ? room.then(go) : go();
}
/** the newborn itself: born at (bx, by), then flying to the row's orb `to`; `areaLeft` is where the chat's area ends on the left (null: straight) */
function newborn(row: HTMLElement, orb: HTMLElement, text: HTMLElement | null, orbHTML: (size: number) => string, boopis: Element | null, to: DOMRect, size: number, bx: number, by: number, areaLeft: number | null): Promise<void> {
  const host = document.createElement('div');
  host.className = 'hx-ob-born'; host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `left:${String(bx - size / 2)}px;top:${String(by - size / 2)}px;width:${String(size)}px;height:${String(size)}px;opacity:0`;
  host.innerHTML = orbHTML(size);
  document.body.append(host);
  const bot = host.querySelector('orb-avatar'), hold = dur('--dur-hold', row), travel = dur('--dur-travel', row), edge = dur('--dur-dip-edge', row), gap = dur('--dur-dip-gap', row);
  const show = (els: ReadonlyArray<HTMLElement | null>, d: number, delay: number, easing: string): void => { for (const el of els) el?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: d, delay, easing, fill: 'backwards' }); };
  if (reducedMotion()) {
    host.animate([{ opacity: 0 }, { opacity: 1 }], { duration: edge, easing: 'linear', fill: 'forwards' });
    return new Promise((done) => {
      later(edge + hold, () => {
        host.animate([{ opacity: 1 }, { opacity: 0 }], { duration: edge, easing: 'linear', fill: 'forwards' });
        later(edge, () => { host.remove(); done(); show([orb, text], edge, gap, 'linear'); });
      });
    });
  }
  host.animate([{ opacity: 0, transform: 'scale(.45)' }, { opacity: 1, transform: 'none' }], { duration: dur('--dur-morph', row), easing: ease('--spring', row), fill: 'forwards' });
  requestAnimationFrame(() => {
    settle(bot, 'happy'); oc(bot, 'poke', 0.4, { react: false });
    const b = boopis?.getBoundingClientRect(); if (b?.width) oc(bot, 'lookAt', ...centre(b));
  });
  const [tx, ty] = centre(to);
  return new Promise((done) => {
    later(hold - dur('--dur-1', row), () => { oc(bot, 'lookAt'); oc(bot, 'spin', 'turntable'); });
    later(hold, () => {
      /* along the empty ground to the chat area's edge, then up to the row: over the thread's cards it never passes */
      const k = to.width / size, wx = areaLeft !== null && tx < areaLeft && areaLeft < bx ? areaLeft : null, a = wx === null ? 1 : Math.abs(bx - wx), f = wx === null ? 1 : a / (a + Math.hypot(tx - wx, ty - by));
      const frames = [{ transform: 'none' }, ...(wx === null ? [] : [{ offset: f, transform: `translate(${String(wx - bx)}px, 0px) scale(${String(1 + (k - 1) * f)})` }]), { transform: `translate(${String(tx - bx)}px, ${String(ty - by)}px) scale(${String(k)})` }];
      host.animate(frames, { duration: travel, easing: ease('--ease-travel', row), fill: 'forwards' });
      later(travel - dur('--dur-3', row), () => { settle(bot, 'idle'); });
      show([text], dur('--dur-2', row), travel - dur('--dur-2', row), ease('--ease-sharp', row));
      later(travel, () => { host.remove(); done(); });
    });
  });
}
