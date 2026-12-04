/* The first run's motion (ONBOARDING.md; clips O-M3, O-M7, O-M8): a pick's flight, the example bots waking, the oo mark becoming the
   boopis bot and the greeting. Transform and opacity only (R1), times and curves from tokens (R2), a dip under reduced motion (R10). */
import { oc, settle } from '@boopis/ui';
import { reduced as reducedMotion } from '../../core/dom';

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
let born: DOMRect | null = null, bornEl: HTMLElement | null = null;
const letGo = (): void => { bornEl?.remove(); bornEl = null; };
/** the mark's eyes shrink and drop into the body as it grows round them, never two faces (times from the morph's tokens, ONBOARDING.md);
    `orbHTML` draws the boopis bot at a size and state. Resolves when the tab is due to switch; `landed` then takes where the bot stands */
export function morphMark(mark: HTMLElement, orbHTML: (size: number, state?: string) => string): Promise<void> {
  const r = mark.getBoundingClientRect();
  born = r.width ? r : null;
  if (!born || reducedMotion() || typeof mark.animate !== 'function') return Promise.resolve();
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
    later(dur('--delay-morph-tab', mark), () => { born = host.getBoundingClientRect(); bornEl = host; later(dur('--dur-hold', mark), () => { if (bornEl === host) letGo(); }); done(); });
  });
}
/** the bot born on the canvas travels to the chat's head (a hop as it lands) while the chat comes in, and the greeting follows line by line;
    false when no hand-off is in flight. The bot flies in its own layer, so no frame is without it, and the head waits where it lands */
export function landed(head: HTMLElement | null, lines: readonly HTMLElement[]): boolean {
  const from = born, fly = bornEl; born = null; bornEl = null;
  if (!from || !head || !fly) { fly?.remove(); return false; }
  const r = head.getBoundingClientRect();
  if (!r.width || typeof head.animate !== 'function' || typeof fly.animate !== 'function') { fly.remove(); return false; }
  if (reducedMotion()) { fly.remove(); dip(head); for (const l of lines) dip(l); return true; }
  const [fx, fy] = centre(from), [tx, ty] = centre(r), travel = dur('--dur-land', head);
  head.style.visibility = 'hidden';
  fly.animate([{ transform: 'none' }, { transform: `translate(${tx - fx}px, ${ty - fy}px) scale(${r.width / from.width})` }], { duration: travel, easing: ease('--ease-travel', head), fill: 'forwards' });
  later(travel, () => {
    head.style.visibility = ''; fly.remove();
    const o = head.querySelector('orb-avatar'); oc(o, 'poke', 0.45, { react: false }); settle(o, 'happy'); later(dur('--dur-hold', head), () => { settle(o, 'idle'); });
  });
  lines.forEach((l, i) => {
    l.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: dur('--dur-2', l), delay: travel + i * dur('--dur-3', l), easing: ease('--ease-sharp', l), fill: 'backwards' });
  });
  return true;
}
