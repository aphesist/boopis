/* Progress's behaviour (wire.ts): the setter that patches a drawn bar in place (R7), and the indeterminate run, which plays only while
   the bar is on screen, so a hidden or scrolled-away bar costs nothing at rest (R8, G4). */
import { progressAria, progressValue } from './progress';
import type { ProgressAmount } from './progress';

let io: IntersectionObserver | null = null;
let ioOf: unknown = null;   /* the constructor `io` came from: a replaced global (a test's) gets its own observer */

/* the observer reports a bar that is display: none, hidden or off screen as not intersecting */
function onSeen(entries: readonly IntersectionObserverEntry[]): void {
  for (const en of entries) {
    const el = en.target as HTMLElement;
    el.toggleAttribute('data-run', en.isIntersecting && el.hasAttribute('data-indeterminate'));
  }
}

/** watch an indeterminate bar's visibility; a bar with a value is let go and its run stopped */
function watch(el: HTMLElement): void {
  if (!el.hasAttribute('data-indeterminate')) { io?.unobserve(el); el.removeAttribute('data-run'); return; }
  if (typeof IntersectionObserver !== 'function') { el.setAttribute('data-run', ''); return; }
  if (!io || ioOf !== IntersectionObserver) { io = new IntersectionObserver(onSeen); ioOf = IntersectionObserver; }
  io.observe(el);
}

/** Progress: an indeterminate bar runs while it is seen */
export function wireProgress(el: HTMLElement): void { watch(el); }

let caps = 0;   /* a slot made at run time takes a fresh id: two bars may share their words */
const setAttr = (el: Element, k: string, v: string | null): void => {
  if (v === null) el.removeAttribute(k); else if (el.getAttribute(k) !== v) el.setAttribute(k, v);
};

/** move a drawn bar to `amount` (0..1, { read, total }, or null for unknown) without drawing it again; `caption`, when given, is the
    words under it, set as text. A value lower than the one shown moves at once: only a rise is animated */
export function setProgress(target: HTMLElement, amount: ProgressAmount, caption?: string): void {
  const el = target.closest<HTMLElement>('.k7-progress') ?? target.querySelector<HTMLElement>('.k7-progress');
  const bar = el?.querySelector<HTMLElement>('.k7-progress__bar'), fill = el?.querySelector<HTMLElement>('.k7-progress__fill');
  if (!el || !bar || !fill) return;
  const v = progressValue(amount), shown = fill.style.getPropertyValue('--pg-v');
  const aria = progressAria(v);
  for (const k of ['aria-busy', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow']) setAttr(bar, k, (aria[k] as string | undefined) ?? null);
  el.toggleAttribute('data-indeterminate', v === null);
  /* an unknown spell drops the fill at once, so a value after it rises from 0 and never slides back from a half-shrunk fill */
  if (v === null) { el.setAttribute('data-jump', ''); fill.style.removeProperty('--pg-v'); }
  else if (shown !== String(v)) {
    /* set with the value in one style change, so the transition is already off (or on) when the fill moves */
    el.toggleAttribute('data-jump', shown !== '' && v < parseFloat(shown));
    fill.style.setProperty('--pg-v', String(v));
  }
  watch(el);
  if (caption === undefined) return;
  let cap = el.querySelector<HTMLElement>('.k7-progress__caption');
  if (!cap) {
    cap = document.createElement('div'); cap.className = 'k7-progress__caption'; cap.dataset['kitPart'] = 'Caption'; cap.id = 'k7-pg-cap-' + String(++caps);
    el.append(cap); bar.setAttribute('aria-describedby', cap.id);
  }
  if (cap.textContent !== caption) cap.textContent = caption;
}
