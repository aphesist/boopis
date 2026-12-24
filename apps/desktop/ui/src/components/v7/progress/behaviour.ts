import { progressAria, progressValue } from './progress';
import type { ProgressAmount } from './progress';

let io: IntersectionObserver | null = null;
let ioOf: unknown = null;

function onSeen(entries: readonly IntersectionObserverEntry[]): void {
  for (const en of entries) {
    const el = en.target as HTMLElement;
    el.toggleAttribute('data-run', en.isIntersecting && el.hasAttribute('data-indeterminate'));
  }
}

function watch(el: HTMLElement): void {
  if (!el.hasAttribute('data-indeterminate')) { io?.unobserve(el); el.removeAttribute('data-run'); return; }
  if (typeof IntersectionObserver !== 'function') { el.setAttribute('data-run', ''); return; }
  if (!io || ioOf !== IntersectionObserver) { io = new IntersectionObserver(onSeen); ioOf = IntersectionObserver; }
  io.observe(el);
}

export function wireProgress(el: HTMLElement): void { watch(el); }

let caps = 0;
const setAttr = (el: Element, k: string, v: string | null): void => {
  if (v === null) el.removeAttribute(k); else if (el.getAttribute(k) !== v) el.setAttribute(k, v);
};

export function setProgress(target: HTMLElement, amount: ProgressAmount, caption?: string): void {
  const el = target.closest<HTMLElement>('.k7-progress') ?? target.querySelector<HTMLElement>('.k7-progress');
  const bar = el?.querySelector<HTMLElement>('.k7-progress__bar'), fill = el?.querySelector<HTMLElement>('.k7-progress__fill');
  if (!el || !bar || !fill) return;
  const v = progressValue(amount), shown = fill.style.getPropertyValue('--pg-v');
  const aria = progressAria(v);
  for (const k of ['aria-busy', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow']) setAttr(bar, k, (aria[k] as string | undefined) ?? null);
  el.toggleAttribute('data-indeterminate', v === null);
  if (v === null) { el.setAttribute('data-jump', ''); fill.style.removeProperty('--pg-v'); }
  else if (shown !== String(v)) {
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
