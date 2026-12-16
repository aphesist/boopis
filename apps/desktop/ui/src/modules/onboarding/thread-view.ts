/* How the boopis bot's first-run thread moves (bots.ts): an exchange arriving, a card answered just now coming in, the thread's parts for
   the kit's flip, the newest exchange scrolled into view, a newborn bot flying to its row, a wait for the mark to be seen. */
import { kit } from '@boopis/ui';
import type { Bot } from '../../data';
import { reduced, tokenMs } from '../../core/dom';
import { botsClock, S } from './chat-state';
import { signature, stage } from './stage';
import { assemble, flyIn, landed, wakeTeam } from './motion';

/** the thread's parts as laid out: each message and each part of an exchange (an exchange's box draws none of its own) */
const threadParts = (box: HTMLElement): HTMLElement[] => [...(box.parentElement ?? box).querySelectorAll<HTMLElement>(':scope > :not(.hx-ob), :scope > .hx-ob > *')];
const cssVar = (name: string, el: Element): string => getComputedStyle(el).getPropertyValue(name).trim();
/** a part that goes (a card folding to its row, a wait ending) fades where it stood and the rest glides to its new place (`translate`): read,
    changed, read and set going in one task, so no frame is painted between (WebKitGTK painted it: a cut). Reduced motion: the end state */
export function foldIn(box: HTMLElement, exchanges: readonly HTMLElement[], change: () => void): number {
  const parts = threadParts(box), log = box.parentElement ?? box, red = reduced() || botsClock.hold || typeof log.animate !== 'function';
  const before = new Map(parts.map((p) => [p, p.getBoundingClientRect()] as const)), at = log.getBoundingClientRect();
  const cards = exchanges.flatMap((x) => [...x.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.matches('[data-ob], .k7-ask, .k7-tiles, .k7-status')));
  const copies = red ? [] : cards.map((c) => ({ c, copy: c.cloneNode(true) as HTMLElement, r: before.get(c) ?? c.getBoundingClientRect() }));
  change();
  if (red) return 0;
  const ease = cssVar('--ease-sharp', log) || 'ease-out', travel = cssVar('--ease-travel', log) || 'ease-in-out', glide = tokenMs('--dur-3', 300), out = tokenMs('--dur-2', 200);
  for (const p of parts) {
    const a = before.get(p); if (!a || !p.isConnected) continue;
    const dy = a.top - p.getBoundingClientRect().top;
    if (Math.abs(dy) >= 0.5) p.animate([{ translate: '0 ' + String(dy) + 'px' }, { translate: '0 0' }], { duration: glide, easing: travel, composite: 'add' });
  }
  /* the card that went: a copy where it stood, out of reach, fading over the row that took its place */
  if (copies.some(({ c }) => !c.isConnected) && getComputedStyle(log).position === 'static') log.style.position = 'relative';
  for (const { c, copy, r } of copies) {
    if (c.isConnected) continue;
    for (const o of copy.querySelectorAll('orb-avatar')) o.remove();
    copy.setAttribute('aria-hidden', 'true'); copy.setAttribute('inert', ''); copy.removeAttribute('data-ob');
    Object.assign(copy.style, { position: 'absolute', left: String(r.left - at.left) + 'px', top: String(r.top - at.top) + 'px', width: String(r.width) + 'px', margin: '0', pointerEvents: 'none', zIndex: '1' });
    log.append(copy);
    const a = copy.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.98)' }], { duration: out, easing: ease, fill: 'forwards' });
    a.finished.then(() => { copy.remove(); }, () => { copy.remove(); });
  }
  /* what takes a leaving part's place shows once it is gone: words never over words (out, then in) */
  const left = copies.some(({ c }) => !c.isConnected) ? out : 0;
  for (const x of exchanges) { const row = x.querySelector<HTMLElement>('[data-ob-past]'); if (row) void stage([row], left); }   /* the row arrives as a part does */
  return left;
}
/** the thread is read at its end (within a line of it) */
export function atEnd(x: HTMLElement): boolean {
  const sc = x.closest<HTMLElement>('.bt-scroll');
  return !!sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 48;
}
/** `el` whole in view above the composer (a card the chat adds, its add's form): the thread glides up by what is hidden, or to its top */
export function reveal(el: HTMLElement): void {
  const sc = el.closest<HTMLElement>('.bt-scroll'); if (!sc || !el.isConnected) return;
  const view = sc.getBoundingClientRect(), zone = document.querySelector('#hx-view-bots .bt-composer-zone')?.getBoundingClientRect();
  const bottom = Math.min(view.bottom, zone && zone.height ? zone.top : view.bottom) - (parseFloat(cssVar('--sp-4', sc)) || 16), r = el.getBoundingClientRect();
  const by = Math.min(r.bottom - bottom, r.top - view.top);   /* never past its own top */
  if (by > 0.5) glideBy(sc, by);
}
/** the control the person still has to use in `x` (its hold, else its first answer) whole in view: after a card folds, the thread glides
    to it, up or down, when it is not */
export function liveIntoView(x: HTMLElement): void {
  const c = x.querySelector<HTMLElement>('[data-hold]') ?? x.querySelector<HTMLElement>('.k7-ask__answers [data-value]'), sc = x.closest<HTMLElement>('.bt-scroll');
  if (!c || !sc || !c.isConnected) return;
  const view = sc.getBoundingClientRect(), zone = document.querySelector('#hx-view-bots .bt-composer-zone')?.getBoundingClientRect(), pad = parseFloat(cssVar('--sp-4', sc)) || 16;
  const bottom = Math.min(view.bottom, zone && zone.height ? zone.top : view.bottom) - pad, r = c.getBoundingClientRect();
  const by = r.top < view.top + pad ? r.top - view.top - pad : r.bottom > bottom ? r.bottom - bottom : 0;
  if (Math.abs(by) > 0.5) glideBy(sc, by);
}
/** scroll `sc` by `by` (down, or up when negative) at once, its parts gliding there (`translate`, added to any other motion); reduced motion: there at once */
function glideBy(sc: HTMLElement, by: number): void {
  const log = sc.querySelector<HTMLElement>('.bt-log'), from = sc.scrollTop;
  sc.scrollTop = from + by;
  const dy = sc.scrollTop - from;
  if (!log || Math.abs(dy) < 1 || reduced() || botsClock.hold) return;
  const view = sc.getBoundingClientRect(), ease = cssVar('--ease-travel', log) || 'ease-in-out', glide = tokenMs('--dur-3', 300);   /* layout travel */
  for (const p of log.querySelectorAll<HTMLElement>(':scope > :not(.hx-ob), :scope > .hx-ob > *')) {
    const r = p.getBoundingClientRect();
    if (r.bottom < view.top - Math.max(dy, 0) || r.top > view.bottom - Math.min(dy, 0) || typeof p.animate !== 'function') continue;   /* only what is seen */
    p.animate([{ translate: '0 ' + String(dy) + 'px' }, { translate: '0 0' }], { duration: glide, easing: ease, composite: 'add' });
  }
}
/** the chat opened: at its end at once (what needs the person, the held strip under the thread, is there), nothing moving */
export function toEnd(x: HTMLElement): void { requestAnimationFrame(() => { const sc = x.closest<HTMLElement>('.bt-scroll'); if (sc) sc.scrollTop = sc.scrollHeight; }); }
/** the newest exchange comes into view under what was said: the thread goes to its end at once and its parts glide there from where they
    were (`translate`, added to any other motion). A smooth scroll is a jump on WebKitGTK, where smooth scrolling is a setting */
export function intoView(x: HTMLElement): void {
  const sc = x.closest<HTMLElement>('.bt-scroll');
  if (sc) glideBy(sc, sc.scrollHeight - sc.clientHeight - sc.scrollTop);
}
/** O-M4: a bot the build made comes to its sidebar row (bots/index.ts has drawn it) from above the composer, looking at the boopis bot */
export function newborn(b: Bot): void {
  const row = document.querySelector<HTMLElement>('#hx-list-bots [data-kit~="ListRow"][data-value="' + CSS.escape(b.id) + '"]');
  if (row) void assemble(row, (size) => kit.html.avatar({ bot: b, size }), document.querySelector('#hx-view-bots .bt-composer-zone'), document.querySelector('#hx-list-bots [data-value="boopis"] orb-avatar'), document.querySelector<HTMLElement>('#hx-view-bots .bt-scroll'));
}
/** what an exchange brings on screen (the clips' motion), all above it still: the greeting after the hand-off, else staged (stage.ts), only
    what is new in it; the example bots waking, a pick's flight. Resolves once it has all arrived */
export function enter(x: HTMLElement, mode: 'new' | 'same', waiting: ReadonlyMap<string, DOMRect>, had: ReadonlySet<string>, lead = 0): Promise<void> {
  for (const [id, from] of waiting) {
    const to = x.querySelector<HTMLElement>('[data-ob="goals"] .k7-tiles__tile[aria-pressed="true"] [data-bot="' + CSS.escape(id) + '"]');
    if (to) flyIn(to, from);
  }
  if (S.step === 'greet' && !S.past.length && mode === 'new' && landed(x.querySelector('.hx-ob__head .k7-avatar'), [...x.querySelectorAll<HTMLElement>('.hx-ob__head > p, :scope > .k7-time, :scope > [data-kit~="Bubble"], :scope > [data-ob="greet"]')])) return Promise.resolve();
  const parts = [...x.children].filter((c): c is HTMLElement => c instanceof HTMLElement && (mode === 'new' || !had.has(signature(c))));
  const arrived = botsClock.hold ? Promise.resolve() : stage(parts, lead), what = x.querySelector<HTMLElement>('[data-ob="what"]');
  if (S.step === 'what' && mode === 'new' && what) void arrived.then(() => { window.setTimeout(() => { if (what.isConnected) wakeTeam(what); }, tokenMs('--dur-3', 300)); });
  return arrived;
}
/** `then` once `el` is on screen (its view is the active one and the window is shown) and has stood a hold there: the mark's morph is
    never played where nobody sees it (a view drawn behind another, a hidden window); `stop` ends the wait */
export function whenSeen(el: HTMLElement, stop: () => boolean, then: () => void): void {
  const seen = (): boolean => el.isConnected && !!el.closest('.hx-view.is-active') && document.visibilityState !== 'hidden' && el.getBoundingClientRect().width > 0;
  const wait = (): void => {
    if (stop()) return;
    if (!seen()) { window.setTimeout(wait, tokenMs('--dur-3', 300)); return; }
    window.setTimeout(() => { if (stop()) return; if (seen()) then(); else wait(); }, tokenMs('--dur-hold', 1000));
  };
  wait();
}
