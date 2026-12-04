/* dialogPresence (L-dialogs-1, R4, L-motion-5): a native <dialog>'s card and its ::backdrop enter together by @starting-style (WebKitGTK
   2.52.6 and Chromium 158 both draw it, the backdrop inheriting the tokens) and leave by the same transition before close() runs. */
import { read, write } from '../../../core/frame';

const STARTS = typeof CSSStartingStyleRule !== 'undefined';
interface Leaving { promise: Promise<boolean>; stop: (closed: boolean) => void }
const leaving = new WeakMap<HTMLDialogElement, Leaving>();
const wired = new WeakSet<HTMLDialogElement>();
const longest = (v: string): number => Math.max(0, ...v.split(',').map((t) => { const n = parseFloat(t); return Number.isNaN(n) ? 0 : /ms\s*$/.test(t) ? n : n * 1000; }));

/* Esc goes through the same exit; a close() from elsewhere ends a pending exit */
function wire(d: HTMLDialogElement): void {
  if (wired.has(d)) return;
  wired.add(d);
  d.addEventListener('cancel', (e) => { e.preventDefault(); void closeDialog(d); });
  d.addEventListener('close', () => { leaving.get(d)?.stop(true); d.removeAttribute('data-leaving'); });
}

/** open `d` as a modal with its card and backdrop coming in together; a dialog on its way out turns back from where it is */
export function openDialog(d: HTMLDialogElement): void {
  wire(d);
  d.setAttribute('data-presence', '');
  const out = leaving.get(d);
  if (out) { out.stop(false); d.removeAttribute('data-leaving'); return; }
  if (d.open) return;
  if (STARTS) { d.showModal(); return; }
  /* no @starting-style: start from the closed look, have it computed in a read pass, then let it go */
  d.setAttribute('data-leaving', '');
  d.showModal();
  read(() => { void getComputedStyle(d).opacity; write(() => { if (!leaving.has(d)) d.removeAttribute('data-leaving'); }); });
}

/** take `d` out with the same motion, then close() it (with `value` as its returnValue); true once closed, false if it was opened again */
export function closeDialog(d: HTMLDialogElement, value?: string): Promise<boolean> {
  const out = leaving.get(d);
  if (out) return out.promise;
  if (!d.open) return Promise.resolve(true);
  wire(d);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: (closed: boolean) => void = () => undefined;
  const promise = new Promise<boolean>((done) => {
    const ended = (e: TransitionEvent): void => { if (e.target === d && e.propertyName === 'opacity' && !e.pseudoElement) finish(); };
    stop = (closed): void => { clearTimeout(timer); d.removeEventListener('transitionend', ended); leaving.delete(d); done(closed); };
    const finish = (): void => { stop(true); d.removeAttribute('data-leaving'); if (d.open) d.close(value); };
    d.addEventListener('transitionend', ended);
    /* the same time again as a net, for an engine that ends a transition without telling (or none ran: reduced motion at 0) */
    read(() => { const ms = longest(getComputedStyle(d).transitionDuration); write(() => { if (leaving.get(d)?.promise === promise) timer = setTimeout(finish, ms + 50); }); });
  });
  leaving.set(d, { promise, stop: (c) => { stop(c); } });
  d.setAttribute('data-leaving', '');
  return promise;
}
