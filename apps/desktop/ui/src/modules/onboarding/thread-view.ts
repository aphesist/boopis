/* How the boopis bot's first-run thread moves (bots.ts): a card answered just now comes in as a part arrives, the thread's parts for the kit's
   flip, and the newest exchange scrolled into view. */
import { reduced } from '../../core/dom';
import { botsClock } from './chat-state';
import { stage } from './stage';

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
