import { bot, railOn, S } from './model';

export { isClipped, tipIfClipped, tipsIfClipped } from '../../core/clip';
import { tipsIfClipped } from '../../core/clip';

let raf = 0;
function runChecks(): void {
  const spots: Array<readonly [HTMLElement | null | undefined, HTMLElement | null | undefined, string]> = [];
  if (!railOn()) for (const [id, r] of S.rows) { const b = bot(id); if (b) spots.push([r.btn, r.li.querySelector<HTMLElement>('.k7-lrow__title'), b.name]); }
  const root = S.viewRoot;
  if (root) {
    for (const n of root.querySelectorAll<HTMLElement>('.bt-p-name, .bt-who-name, [data-clip-name] .k7-row__label')) spots.push([n, n, n.textContent ?? '']);
    for (const label of root.querySelectorAll<HTMLElement>('[data-clip-label] .k7-btn__label')) spots.push([label.closest('button'), label, label.textContent ?? '']);
  }
  tipsIfClipped(spots);
}
export function checkClips(): void {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; runChecks(); });
}
let obs: ResizeObserver | null = null;
let fontsWatched = false;
export function watchClips(node: Element | null): void {
  if (!fontsWatched && typeof document !== 'undefined' && document.fonts) {
    fontsWatched = true;
    document.fonts.addEventListener('loadingdone', () => checkClips());
    void document.fonts.ready.then(() => checkClips());
  }
  if (!node || typeof ResizeObserver !== 'function') return;
  obs ??= new ResizeObserver(() => checkClips());
  obs.observe(node);
}
