import { kit } from '@boopis/ui';
import type { Bot } from '../../data';
import { reduced, tokenMs } from '../../core/dom';
import { botsClock, S } from './chat-state';
import { signature, stage } from './stage';
import { assemble, flyIn, landed, wakeTeam } from './motion';

const threadParts = (box: HTMLElement): HTMLElement[] => [...(box.parentElement ?? box).querySelectorAll<HTMLElement>(':scope > :not(.hx-ob), :scope > .hx-ob > *')];
const cssVar = (name: string, el: Element): string => getComputedStyle(el).getPropertyValue(name).trim();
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
  const left = copies.some(({ c }) => !c.isConnected) ? out : 0;
  for (const x of exchanges) { const row = x.querySelector<HTMLElement>('[data-ob-past]'); if (row) void stage([row], left); }
  return left;
}
export function atEnd(x: HTMLElement): boolean {
  const sc = x.closest<HTMLElement>('.bt-scroll');
  return !!sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 48;
}
export function reveal(el: HTMLElement): void {
  const sc = el.closest<HTMLElement>('.bt-scroll'); if (!sc || !el.isConnected) return;
  const view = sc.getBoundingClientRect(), zone = document.querySelector('#hx-view-bots .bt-composer-zone')?.getBoundingClientRect();
  const bottom = Math.min(view.bottom, zone && zone.height ? zone.top : view.bottom) - (parseFloat(cssVar('--sp-4', sc)) || 16), r = el.getBoundingClientRect();
  const by = Math.min(r.bottom - bottom, r.top - view.top);
  if (by > 0.5) glideBy(sc, by);
}
export function liveIntoView(x: HTMLElement): void {
  const c = x.querySelector<HTMLElement>('[data-hold]') ?? x.querySelector<HTMLElement>('.k7-ask__answers [data-value]'), sc = x.closest<HTMLElement>('.bt-scroll');
  if (!c || !sc || !c.isConnected) return;
  const view = sc.getBoundingClientRect(), zone = document.querySelector('#hx-view-bots .bt-composer-zone')?.getBoundingClientRect(), pad = parseFloat(cssVar('--sp-4', sc)) || 16;
  const bottom = Math.min(view.bottom, zone && zone.height ? zone.top : view.bottom) - pad, r = c.getBoundingClientRect();
  const by = r.top < view.top + pad ? r.top - view.top - pad : r.bottom > bottom ? r.bottom - bottom : 0;
  if (Math.abs(by) > 0.5) glideBy(sc, by);
}
function glideBy(sc: HTMLElement, by: number): void {
  const log = sc.querySelector<HTMLElement>('.bt-log'), from = sc.scrollTop;
  sc.scrollTop = from + by;
  const dy = sc.scrollTop - from;
  if (!log || Math.abs(dy) < 1 || reduced() || botsClock.hold) return;
  const view = sc.getBoundingClientRect(), ease = cssVar('--ease-travel', log) || 'ease-in-out', glide = tokenMs('--dur-3', 300);
  for (const p of log.querySelectorAll<HTMLElement>(':scope > :not(.hx-ob), :scope > .hx-ob > *')) {
    const r = p.getBoundingClientRect();
    if (r.bottom < view.top - Math.max(dy, 0) || r.top > view.bottom - Math.min(dy, 0) || typeof p.animate !== 'function') continue;
    p.animate([{ translate: '0 ' + String(dy) + 'px' }, { translate: '0 0' }], { duration: glide, easing: ease, composite: 'add' });
  }
}
export function toEnd(x: HTMLElement): void { requestAnimationFrame(() => { const sc = x.closest<HTMLElement>('.bt-scroll'); if (sc) sc.scrollTop = sc.scrollHeight; }); }
// HAZARD: a smooth scroll is a jump on WebKitGTK, so the parts glide by transform instead.
export function intoView(x: HTMLElement): void {
  const sc = x.closest<HTMLElement>('.bt-scroll');
  if (sc) glideBy(sc, sc.scrollHeight - sc.clientHeight - sc.scrollTop);
}
export function newborn(b: Bot): void {
  const row = document.querySelector<HTMLElement>('#hx-list-bots [data-kit~="ListRow"][data-value="' + CSS.escape(b.id) + '"]');
  if (row) void assemble(row, (size) => kit.html.avatar({ bot: b, size }), document.querySelector('#hx-view-bots .bt-composer-zone'), document.querySelector('#hx-list-bots [data-value="boopis"] orb-avatar'), document.querySelector<HTMLElement>('#hx-view-bots .bt-scroll'));
}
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
export function whenSeen(el: HTMLElement, stop: () => boolean, then: () => void): void {
  const seen = (): boolean => el.isConnected && !!el.closest('.hx-view.is-active') && document.visibilityState !== 'hidden' && el.getBoundingClientRect().width > 0;
  const wait = (): void => {
    if (stop()) return;
    if (!seen()) { window.setTimeout(wait, tokenMs('--dur-3', 300)); return; }
    window.setTimeout(() => { if (stop()) return; if (seen()) then(); else wait(); }, tokenMs('--dur-hold', 1000));
  };
  wait();
}
