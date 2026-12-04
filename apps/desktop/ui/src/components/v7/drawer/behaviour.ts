/* Drawer's motion (L-shell-3, MOTION-SPEC 2.1 "push"): the panel slides by translate on the person's spring and the columns beside it
   move in lockstep by translate, by a share of its width, on top of their own; a reversal keeps its velocity; reduced motion dips (R10). */
import { read, write } from '../../../core/frame';
import { dipFade, readMotion, takeTurn } from '../motion';
import type { Turn } from '../motion';
import { drive, stopTrack, trackNow } from '../spring';
import { wire } from '../wire';

/** a column that moves with the drawer: `by` is the share of the drawer's width it travels (half by default: it re-centres) */
export interface DrawerPush { el: HTMLElement; by?: number }
export interface DrawerMove {
  /** the columns that move with it; remembered, so a later call may leave them out */
  push?: readonly (HTMLElement | DrawerPush)[];
  /** its body, made on the first open when the view drew none (markup or a node) */
  build?: () => string | Node;
}
const KEY = 'drawer', PUSH = 'drawer-push';
const turns = new WeakMap<Element, Turn>();
const partners = new WeakMap<Element, DrawerPush[]>();
const bases = new WeakMap<Element, string[]>();   /* a partner's own translate, read before the drawer first moved it */
const openers = new WeakMap<Element, HTMLElement>();
const dips = new WeakMap<Element, Animation[]>();
const isOpen = (el: HTMLElement): boolean => el.dataset['drawer'] === 'open' || el.dataset['drawer'] === 'opening';

/* a partner's rest: its own translate with the drawer's share added along x */
function rest(base: readonly string[], dx: number): string {
  if (!dx) return base.join(' ');
  const [x = '0px', ...more] = base;
  return [base.length ? 'calc(' + x + ' + ' + String(dx) + 'px)' : String(dx) + 'px', ...more].join(' ');
}
/* focus inside a closing drawer goes back to what opened it, else to a partner, else nowhere; then the drawer goes inert */
function letGo(el: HTMLElement, push: readonly DrawerPush[]): void {
  const at = document.activeElement;
  if (at instanceof HTMLElement && el.contains(at)) {
    const back = openers.get(el);
    if (back?.isConnected) back.focus({ preventScroll: true }); else push[0]?.el.focus({ preventScroll: true });
    if (el.contains(document.activeElement)) at.blur();
  }
  el.setAttribute('inert', '');
}

/** open or close a drawn Drawer; true once it has arrived, false when another call took over first */
export function setDrawer(target: HTMLElement, open: boolean, o: DrawerMove = {}): Promise<boolean> {
  const el = target.closest<HTMLElement>('.k7-drawer') ?? target.querySelector<HTMLElement>('.k7-drawer');
  if (!el) return Promise.resolve(false);
  if (o.push) partners.set(el, o.push.map((p) => (p instanceof HTMLElement ? { el: p } : p)));
  const turn = takeTurn(turns, el, open, isOpen(el));
  if (turn instanceof Promise) return turn;
  const at = document.activeElement;
  if (open && at instanceof HTMLElement && !el.contains(at)) openers.set(el, at);
  read(() => {
    if (turns.get(el) !== turn) return;
    const push = partners.get(el) ?? [];
    for (const p of push) if (!bases.has(p.el)) { const t = getComputedStyle(p.el).translate; bases.set(p.el, !t || t === 'none' ? [] : t.split(' ')); }
    /* the edge it waits beyond, along x: the inline end (right, or left in a right-to-left page) unless it stands at the start */
    const rtl = getComputedStyle(el).direction === 'rtl', sign = (el.dataset['side'] === 'start') === rtl ? 1 : -1;
    const width = el.offsetWidth, m = readMotion(el), now = trackNow(el, KEY);
    write(() => {
      if (turns.get(el) !== turn) return;
      if (open && !el.hasAttribute('data-built') && o.build) build(el, o.build);
      if (open) el.removeAttribute('inert'); else letGo(el, push);
      el.dataset['drawer'] = open ? 'opening' : 'closing';
      el.toggleAttribute('data-dip', m.reduced);   /* a dip fades it where it stands: it does not slide */
      const shift = (p: DrawerPush, k: number): number => -sign * (p.by ?? 0.5) * width * k;
      /* the rest is the end state, so nothing jumps when a motion ends; the motion is added on top of it while it runs */
      for (const p of push) p.el.style.translate = rest(bases.get(p.el) ?? [], open ? shift(p, 1) : 0);
      for (const a of dips.get(el) ?? []) a.cancel();
      let anim: Animation;
      if (m.reduced) {
        stopTrack(el, KEY); for (const p of push) stopTrack(p.el, PUSH);
        anim = dipFade(el, m.dip, !open);
        dips.set(el, [anim, ...push.map((p) => dipFade(p.el, m.dip))]);
      } else {
        const run = { from: [now?.value[0] ?? (open ? 0 : 1)], to: [open ? 1 : 0], velocity: [now?.velocity[0] ?? 0], rest: [0.001], spring: m.spring, duration: m.duration, composite: 'add' as const };
        const out = sign * 100, at0 = open ? 0 : out;
        anim = drive(el, KEY, { ...run, frame: ([k = 0]) => ({ translate: String(out * (1 - k) - at0) + '%' }) });
        for (const p of push) drive(p.el, PUSH, { ...run, frame: ([k = 0]) => ({ translate: String(shift(p, k) - shift(p, open ? 1 : 0)) + 'px' }) });
      }
      void anim.finished.then(() => { if (turns.get(el) === turn) arrived(el, turn); }, () => undefined);
    });
  });
  return turn.promise;
}

function build(el: HTMLElement, make: () => string | Node): void {
  const body = el.querySelector<HTMLElement>('.k7-drawer__body') ?? el;
  const made = make();
  if (typeof made === 'string') { const t = document.createElement('template'); t.innerHTML = made; body.replaceChildren(t.content); } else body.replaceChildren(made);
  wire(body);
  el.setAttribute('data-built', '');
}
function arrived(el: HTMLElement, turn: Turn): void {
  turns.delete(el);
  el.dataset['drawer'] = turn.on ? 'open' : 'closed';
  el.removeAttribute('data-dip');
  for (const a of dips.get(el) ?? []) a.cancel();
  dips.delete(el);
  turn.done(true);
}
