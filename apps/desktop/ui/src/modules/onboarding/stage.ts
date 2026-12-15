/* Each exchange of the boopis bot's chat arrives as the clips stage it (O-M7, O-M3): the time line at once, your answer, the bot's lines,
   then its card, each 200 on the sharp ease from 4 under (a card from .98); reduced motion dips each in at the same beat (R10). */
import { reduced } from '../../core/dom';

type Part = 'time' | 'you' | 'line' | 'card';
const partOf = (el: Element): Part => (el.classList.contains('k7-time') ? 'time' : el.matches('[data-kit~="Bubble"]') ? (el.getAttribute('data-kind') === 'user' ? 'you' : 'line')
  : el.matches('.k7-sys, .k7-status, .k7-sys-wrap') ? 'line' : 'card');
const read = (name: string, el: Element): string => getComputedStyle(el).getPropertyValue(name).trim();
const ms = (name: string, el: Element): number => { const v = read(name, el), n = parseFloat(v); return Number.isNaN(n) ? 0 : /ms$/.test(v) ? n : n * 1000; };

/** when each part starts, from the clips' beats: the time line at 0, your answer at 80, the bot's first line at 400, each next line 500 after
    the one above and a card 400 after it (O-M7: 0, 80, 400, 800; O-M3: 0, 100, 500, 1000, 1300); parts with nothing above them start at 0 */
export function beats(parts: readonly Element[], at: Element): number[] {
  /* a card enters as the line that introduces it has arrived (`--dur-2`), and what follows a card as it has: no room stands empty (15 Dec) */
  const you = ms('--delay-step-you', at), say = ms('--delay-step-say', at), line = ms('--step-line', at), card = ms('--dur-2', at);
  let prev: Part | null = null, t = 0;
  return parts.map((el) => {
    const k = partOf(el);
    t = k === 'time' ? 0 : k === 'you' ? you : prev === null ? 0 : prev === 'time' || prev === 'you' ? Math.max(t, say) : t + (k === 'card' || prev === 'card' ? card : line);   /* nothing after a card waits on empty room */
    prev = k;
    return t;
  });
}

/** when each staged part has arrived (performance.now()): a patch of the exchange before then keeps it out of reach */
const due = new WeakMap<Element, number>();
/** a part takes no pointer, focus or key until it has arrived */
function hold(el: Element, until: number): void {
  due.set(el, until);
  el.setAttribute('inert', '');
  window.setTimeout(() => { if (due.get(el) === until) { due.delete(el); el.removeAttribute('inert'); } }, Math.max(0, until - performance.now()));
}
/** stage `parts` in order; resolves once the last has arrived */
export function stage(parts: readonly HTMLElement[], lead = 0): Promise<void> {   /* `lead`: what leaves their place first (out, then in) */
  const live = parts.filter((p) => typeof p.animate === 'function' && p.isConnected);
  if (!live.length) return Promise.resolve();
  const at = live[0] as HTMLElement, red = reduced(), d = red ? ms('--dur-dip', at) : ms('--dur-2', at), easing = red ? 'linear' : read('--ease-sharp', at) || 'linear';
  const when = beats(live, at), now = performance.now(), y = read('--sp-1', at) || '4px';
  live.forEach((el, i) => {
    const delay = (when[i] ?? 0) + lead, card = partOf(el) === 'card';
    if (partOf(el) === 'time') return;   /* the time line is there from the first frame (the clips' 1 ms) */
    const from = red ? { opacity: 0 } : { opacity: 0, transform: 'translateY(' + y + ')' + (card ? ' scale(.98)' : '') };
    el.animate([from, red ? { opacity: 1 } : { opacity: 1, transform: 'none' }], { duration: d, delay, easing, fill: 'backwards' });
    hold(el, now + delay + d);
  });
  const end = Math.max(...when) + lead + d;
  return new Promise((done) => { window.setTimeout(done, end); });
}
/** after a patch (morph writes the markup's attributes), the parts still on their way are kept out of reach again */
export function keepHeld(box: Element): void {
  const now = performance.now();
  for (const el of box.children) { const t = due.get(el); if (t === undefined) continue; if (t > now) el.setAttribute('inert', ''); else { due.delete(el); el.removeAttribute('inert'); } }   /* arrived: never held again */
}
/** what a part is, as far as arriving goes: a part with this signature already on screen has arrived */
export const signature = (el: Element): string => [el.tagName, el.getAttribute('data-kit'), el.getAttribute('data-kind'), el.getAttribute('data-ob'), el.getAttribute('data-key'),
  el.matches('[data-kit~="Bubble"], .k7-sys, .k7-sys-wrap') ? el.textContent : ''].join('|');
