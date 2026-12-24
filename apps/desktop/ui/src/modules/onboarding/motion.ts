import { oc, settle } from '@boopis/ui';
import { reduced as reducedMotion } from '../../core/dom';
import { on } from '../../core/bus';
import { sinceSwitch, withFade } from './handoff';

const read = (name: string, el: Element): string => getComputedStyle(el).getPropertyValue(name).trim();
const dur = (name: string, el: Element = document.body): number => { const v = read(name, el), n = parseFloat(v); return Number.isNaN(n) ? 0 : /ms$/.test(v) ? n : n * 1000; };
const ease = (name: string, el: Element = document.body): string => read(name, el) || 'linear';
const later = (ms: number, fn: () => void): void => { window.setTimeout(fn, ms); };
const centre = (r: DOMRect): [number, number] => [r.left + r.width / 2, r.top + r.height / 2];
const dip = (el: Element): Animation => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur('--dur-dip', el), easing: 'linear' });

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

const upright = (o: Element | null): void => { o?.setAttribute('home', '0 0 0'); o?.setAttribute('jelly', '0'); settle(o, 'idle'); };
let born: DOMRect | null = null, bornEl: HTMLElement | null = null;
const letGo = (): void => { bornEl?.remove(); bornEl = null; };
export function morphMark(mark: HTMLElement, orbHTML: (size: number, state?: string) => string): Promise<void> {
  const r = mark.getBoundingClientRect();
  born = r.width ? r : null;
  if (!born || typeof mark.animate !== 'function') return Promise.resolve();
  if (reducedMotion()) {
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
    later(dur('--delay-morph-tab', mark), () => { upright(orb); born = host.getBoundingClientRect(); bornEl = host; later(dur('--dur-hold', mark), () => { if (bornEl === host) letGo(); }); done(); });
  });
}
export function landed(head: HTMLElement | null, lines: readonly HTMLElement[]): boolean {
  const from = born, fly = bornEl; born = null; bornEl = null;
  if (from && head && reducedMotion() && typeof head.animate === 'function') {
    fly?.remove(); withFade(() => undefined); dip(head);
    lines.forEach((l, i) => { l.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur('--dur-dip', l), delay: dur('--dur-dip', l) + i * dur('--dur-3', l), easing: 'linear', fill: 'backwards' }); });
    return true;
  }
  if (!from || !head || !fly) { fly?.remove(); return false; }
  const r = head.getBoundingClientRect();
  if (!r.width || typeof head.animate !== 'function' || typeof fly.animate !== 'function') { fly.remove(); return false; }
  if (reducedMotion()) { fly.remove(); dip(head); for (const l of lines) dip(l); return true; }
  head.style.visibility = 'hidden';
  withFade(() => {
  fly.querySelector('orb-avatar')?.setAttribute('static', '');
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

export interface Speaker { logo: HTMLElement; rect: DOMRect; font: string }
export function speakerOf(root: HTMLElement): Speaker | null {
  const logo = root.querySelector<HTMLElement>('.k7-setup:not(.k7-setup--out) [data-kit-part~="SetupMark"] boopis-logo'), r = logo?.getBoundingClientRect();
  return logo && r?.width ? { logo, rect: r, font: getComputedStyle(logo).fontSize } : null;
}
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
export function keepSpeaker(from: Speaker, page: HTMLElement, travel: boolean): void { seatSpeaker(from, page, travel)?.(); }
export function seatSpeaker(from: Speaker, page: HTMLElement, travel: boolean): (() => void) | null {
  const part = page.querySelector<HTMLElement>('[data-kit-part~="SetupMark"]'), fresh = part?.querySelector('boopis-logo');
  if (!part || !fresh || fresh === from.logo) return null;
  if (travel && reducedMotion() && typeof part.animate === 'function') return () => { dipAcross(part, from, page.parentElement ?? page); };
  from.logo.remove();
  const wore = from.logo.getAttribute('state'), rests = !fresh.hasAttribute('state');
  for (const a of [...from.logo.attributes]) if (!fresh.hasAttribute(a.name)) from.logo.removeAttribute(a.name);
  for (const a of [...fresh.attributes]) if (from.logo.getAttribute(a.name) !== a.value) from.logo.setAttribute(a.name, a.value);
  if (wore && rests) (from.logo as Logo).morph?.(null);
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
function dipAcross(to: HTMLElement, from: Speaker, layer: HTMLElement): number {
  const edge = dur('--dur-dip-edge', to), gap = dur('--dur-dip-gap', to), r = from.rect;
  const ghost = document.createElement('div');
  ghost.className = 'hx-fr-dip'; ghost.setAttribute('aria-hidden', 'true');
  ghost.style.cssText = `left:${String(r.left)}px;top:${String(r.top)}px;width:${String(r.width)}px;height:${String(r.height)}px;font-size:${from.font}`;
  ghost.append(from.logo);
  layer.append(ghost);
  const out = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: edge, easing: 'linear', fill: 'forwards' });
  const gone = (): void => { ghost.remove(); };
  // HAZARD: WebKitGTK may never finish an animation, so a timer releases the picture.
  out.finished?.then(gone, gone); later(edge, gone);
  const whole = edge + gap + edge;
  to.animate([{ opacity: 0 }, { opacity: 0, offset: (edge + gap) / whole }, { opacity: 1 }], { duration: whole, easing: 'linear' });
  return whole;
}

const MARK_A = '#hx-view-session.is-active .ss-new:not([hidden]) .ss-new__canvas > .k7-logomark';
const NO_CANVAS = '#hx-view-session.is-active[data-drawn]';
export function openApp(root: HTMLElement, o: { markWait?: number } = {}): void {
  root.setAttribute('inert', ''); root.style.pointerEvents = 'none';
  const app = document.getElementById('hx-app');
  let done = false;
  const once = (f: () => void): void => { if (!done) { done = true; f(); } };
  const fade = (): void => {
    if (reducedMotion() || !root.isConnected) { root.remove(); return; }
    root.setAttribute('data-leaving', '');
    root.addEventListener('transitionend', () => { root.remove(); }, { once: true });
    later(dur('--dur-3', root) * 2, () => { root.remove(); });
  };
  if (!app) { root.remove(); return; }
  if (!app.classList.contains('is-booting')) { once(fade); return; }
  const off = on('hx:ready', () => {
    off();
    const until = performance.now() + Math.max(dur('--dur-hold', root), o.markWait ?? 0);
    const look = (): void => { const a = app.querySelector<HTMLElement>(MARK_A); if (a || performance.now() > until || app.querySelector(NO_CANVAS)) once(() => { opened(root, app, a); }); else requestAnimationFrame(look); };
    look();
  });
}
function opened(root: HTMLElement, app: HTMLElement, markA: HTMLElement | null): void {
  const page = root.querySelector<HTMLElement>('.k7-setup:not(.k7-setup--out)'), part = page?.querySelector<HTMLElement>('[data-kit-part~="SetupMark"]');
  const logo = part?.querySelector<HTMLElement & { look?: (x?: number, y?: number) => unknown; morph?: (s?: string | null) => unknown }>('boopis-logo');
  if (!page || typeof page.animate !== 'function') { root.remove(); return; }
  const red = reducedMotion(), t = (n: string): number => dur(n, app), sharp = ease('--ease-sharp', app), dip = t('--dur-dip'), edge = t('--dur-dip-edge');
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
  if (!part || !logo || !markA || !to?.width || !at?.width) {
    const d = red ? dip : t('--dur-2');
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: d, easing: red ? 'linear' : sharp, fill: 'forwards' });
    later(d, () => { root.remove(); });
    return;
  }
  root.setAttribute('data-opening', '');
  for (const p of page.children) if (p !== part && !p.contains(part)) p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: red ? edge : t('--dur-1'), easing: red ? 'linear' : ease('--ease-out', app), fill: 'forwards' });
  if (red) {
    part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: edge, easing: 'linear', fill: 'forwards' });
    const gap = t('--dur-dip-gap'), whole = edge + gap + edge;
    markA.animate([{ opacity: 0 }, { opacity: 0, offset: (edge + gap) / whole }, { opacity: 1 }], { duration: whole, easing: 'linear' });
    later(edge, () => { root.remove(); });
    return;
  }
  logo.removeAttribute('look'); logo.look?.();
  const st = target?.getAttribute('state'); if (st) logo.morph?.(st);
  markA.style.visibility = 'hidden';
  const [fx, fy] = centre(at), [tx, ty] = centre(to), box = part.getBoundingClientRect(), land = t('--dur-land'), wait = t('--dur-1');
  part.style.transformOrigin = String(fx - box.left) + 'px ' + String(fy - box.top) + 'px';
  part.animate([{ transform: 'none' }, { transform: `translate(${String(tx - fx)}px, ${String(ty - fy)}px) scale(${String(to.width / at.width)})` }], { duration: land, delay: wait, easing: ease('--ease-travel', app), fill: 'forwards' });
  later(wait + land, () => { markA.style.visibility = ''; root.remove(); landedOn?.(markA); });
}
let landedOn: ((mark: HTMLElement) => void) | null = null;
export function onMarkLanded(fn: ((mark: HTMLElement) => void) | null): void { landedOn = fn; }

type Logo = HTMLElement & { look?: (x?: number, y?: number) => unknown; blink?: () => unknown; morph?: (s?: string | null) => unknown };
export function stepCanvas(old: HTMLElement, fresh: HTMLElement, slot: HTMLElement, then?: (logo: Logo | null) => void, words?: () => void): void {
  const from = old.querySelector<Logo>('boopis-logo'), to = fresh.querySelector<Logo>('boopis-logo'), r = from?.getBoundingClientRect(), box = old.getBoundingClientRect();
  if (!from || !to || !r?.width || typeof fresh.animate !== 'function') { slot.replaceChildren(fresh); words?.(); then?.(to); return; }
  from.remove();
  for (const a of [...from.attributes]) if (!to.hasAttribute(a.name)) from.removeAttribute(a.name);
  for (const a of [...to.attributes]) if (from.getAttribute(a.name) !== a.value) from.setAttribute(a.name, a.value);
  to.replaceWith(from);
  old.setAttribute('aria-hidden', 'true'); old.setAttribute('inert', ''); old.classList.add('hx-ob-ghost');
  old.style.cssText = `left:${String(box.left)}px;top:${String(box.top)}px;width:${String(box.width)}px;height:${String(box.height)}px;pointer-events:none`;
  slot.append(fresh);
  const red = reducedMotion(), edge = dur('--dur-dip-edge', fresh), gap = dur('--dur-dip-gap', fresh), out = dur('--dur-1', fresh);
  const fade = old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: red ? edge : out, easing: red ? 'linear' : ease('--ease-out', fresh), fill: 'forwards' });
  const gone = (): void => { old.remove(); };
  fade.finished?.then(gone, gone); later(red ? edge : out, gone);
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
  const said = [...fresh.children].filter((c) => c !== mark && !c.contains(mark));
  const y = 'translateY(' + (read('--sp-1', fresh) || '4px') + ')', step = dur('--stagger', fresh), d2 = dur('--dur-2', fresh), come = Math.max(out, travel - d2);
  said.forEach((w, i) => { w.animate([{ opacity: 0, transform: y }, { opacity: 1, transform: 'none' }], { duration: d2, delay: come + i * step, easing: ease('--ease-sharp', fresh), fill: 'backwards' }); });
  later(come, () => { words?.(); });
  later(travel, () => { then?.(from); });
}
export function lookAtThen(logo: Logo | null, target: Element | null, back?: () => void): void {
  const a = logo?.getBoundingClientRect(), b = target?.getBoundingClientRect();
  if (!logo?.look || !a?.width || !b?.width || reducedMotion()) { back?.(); return; }
  const [mx, my] = centre(a), [tx, ty] = centre(b), dx = tx - mx, dy = my - ty, m = Math.max(Math.abs(dx), Math.abs(dy)) || 1;
  logo.look(dx / m, dy / m);
  later(dur('--dur-hold', logo), () => { if (!logo.isConnected) return; logo.look?.(); logo.blink?.(); back?.(); });
}
export function gladThen(logo: Logo | null): void {
  if (!logo?.morph || reducedMotion()) return;
  logo.morph('happy');
  later(dur('--dur-hold', logo), () => { if (logo.isConnected) logo.morph?.(null); });
}

let flights: Promise<void> = Promise.resolve();
export function assemble(row: HTMLElement, orbHTML: (size: number) => string, above: Element | null, boopis: Element | null, scroller: HTMLElement | null = null): Promise<void> {
  const orb = row.querySelector<HTMLElement>('orb-avatar'), text = row.querySelector<HTMLElement>('.k7-lrow__text');
  if (!orb || typeof row.animate !== 'function') return flights;
  const holds = [orb, text].flatMap((el) => (el ? [el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: dur('--dur-1', row), fill: 'forwards' })] : []));
  const flight = flights.then(() => fly(row, orb, text, orbHTML, above, boopis, scroller)).finally(() => { for (const h of holds) h.cancel(); });
  flights = flight.catch(() => undefined);
  return flights;
}
export const landedAll = (): Promise<void> => flights;

const ROOM = 'hx-ob-room';
export function clearRoom(scroller: ParentNode | null): void { scroller?.querySelector(':scope > .' + ROOM)?.remove(); }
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
      const k = to.width / size, wx = areaLeft !== null && tx < areaLeft && areaLeft < bx ? areaLeft : null, a = wx === null ? 1 : Math.abs(bx - wx), f = wx === null ? 1 : a / (a + Math.hypot(tx - wx, ty - by));
      const frames = [{ transform: 'none' }, ...(wx === null ? [] : [{ offset: f, transform: `translate(${String(wx - bx)}px, 0px) scale(${String(1 + (k - 1) * f)})` }]), { transform: `translate(${String(tx - bx)}px, ${String(ty - by)}px) scale(${String(k)})` }];
      host.animate(frames, { duration: travel, easing: ease('--ease-travel', row), fill: 'forwards' });
      later(travel - dur('--dur-3', row), () => { settle(bot, 'idle'); });
      show([text], dur('--dur-2', row), travel - dur('--dur-2', row), ease('--ease-sharp', row));
      later(travel, () => { host.remove(); done(); });
    });
  });
}
