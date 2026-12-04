/* SelectedMark: its behaviour (docs/kit/RULES.md). A contour of any outline is an SVG filter, written once per document and theme, and
   again when the pixel ratio changes; its colour is read where it stands, so a theme switch needs no rebuild. A tile follows the choice. */
import { tokenMs } from '../../../core/dom';
import { standardMotion } from '../motion';

const NS = 'http://www.w3.org/2000/svg';
const THEMES = ['dark', 'light'] as const;
/* the blur, in CSS px: 2 or more device px at any ratio, so both engines take the spec's three box blurs, which this file models */
const SIGMA = 2;

/** a box blur over `x`, each output the mean of x[i + lo] … x[i + hi] (zero outside) */
function box(x: readonly number[], lo: number, hi: number): number[] {
  const c = [0];
  for (const v of x) c.push((c[c.length - 1] ?? 0) + v);
  return x.map((_, i) => ((c[Math.min(x.length, i + hi + 1)] ?? 0) - (c[Math.max(0, i + lo)] ?? 0)) / (hi - lo + 1));
}
/** the blur of a straight edge as feGaussianBlur draws it (Filter Effects 1, three box blurs of size d): its value at each device pixel out */
export function edgeBlur(sigmaPx: number): number[] {
  const d = Math.floor(sigmaPx * 3 * Math.sqrt(2 * Math.PI) / 4 + 0.5), m = 3 * d;
  let x: number[] = Array.from({ length: 2 * m }, (_, i) => (i < m ? 1 : 0));
  const h = Math.floor(d / 2);
  if (d % 2) for (let k = 0; k < 3; k++) x = box(x, -h, h);
  else x = box(box(box(x, -h, h - 1), -h + 1, h), -h, h);
  return x.slice(m);
}

/** the filter: the silhouette blurred once, then a table from the blur's value to how much of that pixel the ring covers. One blur gives
    both edges (the gap's and the ring's), exact on a straight edge at `dpr` and close on a curve */
export function contourFilter(id: string, gap: number, w: number, dpr: number): string {
  const a = gap * dpr, b = (gap + w) * dpr, v = new Array<number>(256).fill(-1);
  v[0] = 0;
  edgeBlur(SIGMA * dpr).forEach((x, j) => { const k = Math.round(x * 255); if (k > 0 && v[k] === -1) v[k] = Math.max(0, Math.min(j + 1, b) - Math.max(j, a)); });
  for (let k = 128; k < 256; k++) v[k] = 0;
  /* the values no pixel of a straight edge takes (curves, corners) are read between their neighbours */
  for (let k = 1; k < 256; k++) if (v[k] === -1) {
    let n = k; while (v[n] === -1) n++;
    const lo = v[k - 1] ?? 0, hi = v[n] ?? 0;
    for (let i = k; i < n; i++) v[i] = lo + (hi - lo) * (i - k + 1) / (n - k + 1);
  }
  return '<filter id="' + id + '" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">' +
    '<feComponentTransfer in="SourceAlpha"><feFuncA type="discrete" tableValues="0 1"/></feComponentTransfer>' +
    '<feGaussianBlur stdDeviation="' + String(SIGMA) + '"/>' +
    '<feComponentTransfer result="band"><feFuncA type="table" tableValues="' + v.map((x) => +x.toFixed(3)).join(' ') + '"/></feComponentTransfer>' +
    '<feFlood/><feComposite in2="band" operator="in"/>' +
    '<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>';
}

/** the two filters (dark, light), replacing any there; false when the tokens are not there yet */
function writeDefs(doc: Document): boolean {
  const dpr = doc.defaultView?.devicePixelRatio ?? 1;
  for (const theme of THEMES) {
    const id = 'k7-selmark-' + theme, old = doc.getElementById(id)?.closest('svg'), svg = doc.createElementNS(NS, 'svg');
    for (const [k, v] of [['class', 'k7-selmark__defs'], ['data-ui', 'v7'], ['data-theme', theme], ['aria-hidden', 'true']] as const) svg.setAttribute(k, v);
    doc.body.append(svg);
    const cs = getComputedStyle(svg), gap = parseFloat(cs.getPropertyValue('--sel-gap')), w = parseFloat(cs.getPropertyValue('--sel-w'));
    if (!(gap >= 0 && w > 0)) { svg.remove(); return false; }
    svg.innerHTML = contourFilter(id, gap, w, dpr);
    old?.remove();
  }
  return true;
}

const CHOSEN = '[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"], [aria-current]:not([aria-current="false"]), [data-selected]';
const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** a tile: it sits in its group's chosen item; when a choice is made (ui:change, not cancelled) it moves into the new item and slides
    there from where it was seen, by transform only. Reduced motion fades it in. Read once per choice, at the input, never in a frame */
function wireTile(tile: HTMLElement): void {
  const group = tile.parentElement;
  if (!group) return;
  const chosen = (): HTMLElement | null => group.querySelector<HTMLElement>(CHOSEN);
  chosen()?.append(tile);
  group.addEventListener('ui:change', (e) => {
    queueMicrotask(() => {
      const to = chosen();
      if (e.defaultPrevented || !to || to === tile.parentElement) return;
      const from = tile.getBoundingClientRect();
      for (const a of tile.getAnimations()) a.cancel();
      to.append(tile);
      if (reduced()) { tile.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokenMs('--dur-dip', 160), easing: 'linear' }); return; }
      const at = tile.getBoundingClientRect(), m = standardMotion(tile);
      tile.animate([{ transform: `translate(${String(from.left - at.left)}px, ${String(from.top - at.top)}px)` }, { transform: 'none' }], m);
    });
  });
}

/** a contour mark: its document gets the filters if it has none (a mark drawn before the stylesheet waits for the next one), and they
    follow the pixel ratio (another screen, the zoom) */
export function wireSelectedMark(el: HTMLElement): void {
  if (el.dataset['variant'] === 'tile') { wireTile(el); return; }
  if (el.dataset['variant'] !== 'contour' || el.hasAttribute('data-round')) return;
  /* a mark is wired before it is placed, often in a template's document, which has no window: the filters go to the page's */
  const doc = el.ownerDocument.defaultView ? el.ownerDocument : document, win = doc.defaultView;
  if (!doc.body || doc.querySelector('.k7-selmark__defs') || !writeDefs(doc) || !win?.matchMedia) return;
  const follow = (): void => {
    win.matchMedia('(resolution: ' + String(win.devicePixelRatio) + 'dppx)').addEventListener('change', () => { writeDefs(doc); follow(); }, { once: true });
  };
  follow();
}
