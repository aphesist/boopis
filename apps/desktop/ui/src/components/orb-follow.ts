/* A drawn orb following its bot's state in place (never drawn again): the thinking pulse as it starts thinking, one spin as it starts
   to work, and the happy eyes held when its work ends (MOTION-SPEC 4.2). */
import { reduced } from '../core/dom';
import { busy, DONE_HOLD_MS, DOTS, DOTS_S, moves, sized, WORK, WORK_DOT } from './orb-states';

interface Followed { was: string; done: number }
const SEEN = new WeakMap<Element, Followed>();
const isWork = (r: string): boolean => r === WORK || r === WORK_DOT;
const call = (o: Element, m: string, ...a: unknown[]): void => {
  const fn = (o as unknown as Record<string, unknown>)[m];
  if (typeof fn === 'function') { try { (fn as (...x: unknown[]) => unknown).apply(o, a); } catch { /* not upgraded yet */ } }
};

/** the two side discs of the pulse, beside the shrunken body: CSS on the orb's wrapper (orb.css `data-dots`), for the pulse's length */
function sideDots(o: Element): void {
  const w = o.parentElement;
  if (!w?.classList.contains('ui-orb')) return;
  w.style.setProperty('--orb-ink', o.getAttribute('color') ?? 'currentColor');
  const ms = (DOTS_S.in + DOTS_S.hold + DOTS_S.out) * 1000;
  w.style.setProperty('--orb-dots-t', ms + 'ms');
  w.setAttribute('data-dots', '');
  window.setTimeout(() => { w.removeAttribute('data-dots'); }, ms);
}

/** what an orb shows for its bot's reaction `want`: `write` puts a reaction on it (each surface writes its own attributes) */
export function followReaction(o: Element | null | undefined, want: string, write: (r: string) => void): void {
  if (!o) return;
  const size = +(o.getAttribute('size') ?? 0) || 20, next = sized(want, size);
  const f = SEEN.get(o) ?? { was: o.getAttribute('reaction') ?? 'idle', done: 0 };
  SEEN.set(o, f);
  const was = f.was === 'pose' ? 'idle' : f.was;
  if (next === 'idle' && (busy(was) || (was === 'happy' && f.done))) {
    if (!f.done) {
      f.was = 'happy';
      f.done = window.setTimeout(() => { f.done = 0; if (f.was === 'happy') { f.was = 'idle'; write('idle'); } }, DONE_HOLD_MS);
      write('happy');
    }
    return;
  }
  window.clearTimeout(f.done); f.done = 0;
  f.was = next;
  write(next);   /* the reaction first: orb2 drops an emote that a reaction change follows (the pulse never played in 0.1.10 QA) */
  if (next === 'thinking' && was !== 'thinking' && !reduced() && !o.hasAttribute('static')) { call(o, 'emote', DOTS); sideDots(o); }
  if (isWork(next) && !isWork(was) && !reduced()) call(o, 'spin', 'turntable');
}

/** the mode a state draws in: the drift lets a body that works move (MOTION-SPEC 4.2 measured it in a sidebar row), else `rest` */
export const modeFor = (reaction: string, rest: string): string => (moves(reaction) ? 'drift' : rest);
/** forget an orb's history: it now stands for another bot, whose reaction is `now` (no pulse, spin or happy eyes for the change) */
export function forget(o: Element, now?: string): void {
  const f = SEEN.get(o); if (f) window.clearTimeout(f.done);
  if (now === undefined) SEEN.delete(o); else SEEN.set(o, { was: sized(now, +(o.getAttribute('size') ?? 0) || 20), done: 0 });
}
