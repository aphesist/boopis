/* ScrollFrame's behaviour (wire.ts): the edge flags are scroll-edges.ts's, mirrored on the frame; this says the look once and
   keeps a sticky header's height from one ResizeObserver's own sizes, so nothing here reads layout. */
import { applyEdgeLook } from './look';

let ro: ResizeObserver | null = null;
const headerOf = new WeakMap<Element, HTMLElement>();

/** the top edge's offset: the header's border-box height, as the observer reports it */
function onSizes(entries: readonly ResizeObserverEntry[]): void {
  for (const en of entries) {
    const frame = headerOf.get(en.target);
    if (!frame) continue;
    const h = en.borderBoxSize[0]?.blockSize ?? en.contentRect.height;
    const v = Math.round(h * 100) / 100 + 'px';
    if (frame.style.getPropertyValue('--sframe-top') !== v) frame.style.setProperty('--sframe-top', v);
  }
}

/** ScrollFrame: the look said on the root; a sticky header named by `data-sticky` watched for its height */
export function wireScrollFrame(frame: HTMLElement): void {
  applyEdgeLook();
  const sel = frame.getAttribute('data-sticky');
  if (!sel || typeof ResizeObserver !== 'function') return;
  const head = frame.querySelector<HTMLElement>(':scope > .k7-sframe__scroller ' + sel);
  if (!head) return;
  ro ??= new ResizeObserver(onSizes);
  headerOf.set(head, frame);
  ro.observe(head, { box: 'border-box' });
}
