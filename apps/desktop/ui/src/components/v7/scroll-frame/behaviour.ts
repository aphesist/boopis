import { applyEdgeLook } from './look';

interface Watch { frame: HTMLElement; scroller: HTMLElement; sel: string; head: HTMLElement | null }
let ro: ResizeObserver | null = null;
let roOf: unknown = null;
let mo: MutationObserver | null = null;
const byHead = new WeakMap<Element, Watch>();
const byScroller = new WeakMap<Element, Watch>();

function onSizes(entries: readonly ResizeObserverEntry[]): void {
  for (const en of entries) {
    const w = byHead.get(en.target);
    if (!w || w.head !== en.target) continue;
    const h = en.borderBoxSize[0]?.blockSize ?? en.contentRect.height;
    const v = Math.round(h * 100) / 100 + 'px';
    if (w.frame.style.getPropertyValue('--sframe-top') !== v) w.frame.style.setProperty('--sframe-top', v);
  }
}

function resolve(w: Watch): void {
  const head = w.scroller.querySelector<HTMLElement>(w.sel);
  if (head === w.head) return;
  if (w.head) { ro?.unobserve(w.head); byHead.delete(w.head); }
  w.head = head;
  if (!head) { w.frame.style.removeProperty('--sframe-top'); return; }
  if (!ro || roOf !== ResizeObserver) { ro = new ResizeObserver(onSizes); roOf = ResizeObserver; }
  byHead.set(head, w);
  ro.observe(head, { box: 'border-box' });
}

export function wireScrollFrame(frame: HTMLElement): void {
  applyEdgeLook();
  const sel = frame.getAttribute('data-sticky');
  const scroller = frame.querySelector<HTMLElement>(':scope > .k7-sframe__scroller');
  if (!sel || !scroller || typeof ResizeObserver !== 'function' || byScroller.has(scroller)) return;
  const w: Watch = { frame, scroller, sel, head: null };
  byScroller.set(scroller, w);
  if (typeof MutationObserver === 'function') {
    mo ??= new MutationObserver((muts) => { for (const m of muts) { const x = byScroller.get(m.target as Element); if (x) resolve(x); } });
    mo.observe(scroller, { childList: true });
  }
  resolve(w);
}
