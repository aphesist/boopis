/* How the boopis bot's first-run thread moves (bots.ts): an exchange arriving, a card answered just now coming in, the thread's parts for
   the kit's flip, the newest exchange scrolled into view, a newborn bot flying to its row, a wait for the mark to be seen. */
import { kit } from '@boopis/ui';
import type { Bot } from '../../data';
import { reduced, tokenMs } from '../../core/dom';
import { botsClock, S } from './chat-state';
import { signature, stage } from './stage';
import { assemble, flyIn, landed, wakeTeam } from './motion';

/** an answered card comes in where its question stood, as a part arrives (stage.ts: its tokens; reduced motion, the short dip) */
export function settleIn(x: HTMLElement): void {
  const card = x.querySelector<HTMLElement>('[data-ob-past]');
  if (card && !botsClock.hold) void stage([card]);
}
/** the thread's parts as laid out: each message and each part of an exchange (an exchange's box draws none of its own) */
export const threadParts = (box: HTMLElement): HTMLElement[] => [...(box.parentElement ?? box).querySelectorAll<HTMLElement>(':scope > :not(.hx-ob), :scope > .hx-ob > *')];
/** the thread is read at its end (within a line of it) */
export function atEnd(x: HTMLElement): boolean {
  const sc = x.closest<HTMLElement>('.bt-scroll');
  return !!sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 48;
}
/** the newest exchange comes into view under what was said: the thread scrolls to its end */
export function intoView(x: HTMLElement): void {
  const scroller = x.closest<HTMLElement>('.bt-scroll');
  if (!scroller || typeof scroller.scrollTo !== 'function') return;
  requestAnimationFrame(() => { scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduced() ? 'auto' : 'smooth' }); });
}
/** O-M4: a bot the build made comes to its sidebar row (bots/index.ts has drawn it) from above the composer, looking at the boopis bot */
export function newborn(b: Bot): void {
  const row = document.querySelector<HTMLElement>('#hx-list-bots [data-kit~="ListRow"][data-value="' + CSS.escape(b.id) + '"]');
  if (row) void assemble(row, (size) => kit.html.avatar({ bot: b, size }), document.querySelector('#hx-view-bots .bt-composer-zone'), document.querySelector('#hx-list-bots [data-value="boopis"] orb-avatar'), document.querySelector<HTMLElement>('#hx-view-bots .bt-scroll'));
}
/** what an exchange brings on screen (the clips' motion), all above it still: the greeting after the hand-off, else staged (stage.ts), only
    what is new in it; the example bots waking, a pick's flight. Resolves once it has all arrived */
export function enter(x: HTMLElement, mode: 'new' | 'same', waiting: ReadonlyMap<string, DOMRect>, had: ReadonlySet<string>): Promise<void> {
  for (const [id, from] of waiting) {
    const to = x.querySelector<HTMLElement>('[data-ob="goals"] .k7-tiles__tile[aria-pressed="true"] [data-bot="' + CSS.escape(id) + '"]');
    if (to) flyIn(to, from);
  }
  if (S.step === 'greet' && !S.past.length && mode === 'new' && landed(x.querySelector('.hx-ob__head .k7-avatar'), [...x.querySelectorAll<HTMLElement>('.hx-ob__head > p, :scope > .k7-time, :scope > [data-kit~="Bubble"], :scope > [data-ob="greet"]')])) return Promise.resolve();
  const parts = [...x.children].filter((c): c is HTMLElement => c instanceof HTMLElement && (mode === 'new' || !had.has(signature(c))));
  const arrived = botsClock.hold ? Promise.resolve() : stage(parts), what = x.querySelector<HTMLElement>('[data-ob="what"]');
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
