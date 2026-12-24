import { wireTile } from './tile';

const NS = 'http://www.w3.org/2000/svg';
const THEMES = ['dark', 'light'] as const;
// HAZARD: under 2 device pixels an engine may draw feGaussianBlur as a true Gaussian, not the three box blurs edgeBlur models.
const SIGMA = 2;

function box(x: readonly number[], lo: number, hi: number): number[] {
  const c = [0];
  for (const v of x) c.push((c[c.length - 1] ?? 0) + v);
  return x.map((_, i) => ((c[Math.min(x.length, i + hi + 1)] ?? 0) - (c[Math.max(0, i + lo)] ?? 0)) / (hi - lo + 1));
}
export function edgeBlur(sigmaPx: number): number[] {
  const d = Math.floor(sigmaPx * 3 * Math.sqrt(2 * Math.PI) / 4 + 0.5), m = 3 * d;
  let x: number[] = Array.from({ length: 2 * m }, (_, i) => (i < m ? 1 : 0));
  const h = Math.floor(d / 2);
  if (d % 2) for (let k = 0; k < 3; k++) x = box(x, -h, h);
  else x = box(box(box(x, -h, h - 1), -h + 1, h), -h, h);
  return x.slice(m);
}

export function contourFilter(id: string, gap: number, w: number, dpr: number): string {
  const a = gap * dpr, b = (gap + w) * dpr, v = new Array<number>(256).fill(-1);
  v[0] = 0;
  edgeBlur(SIGMA * dpr).forEach((x, j) => { const k = Math.round(x * 255); if (k > 0 && v[k] === -1) v[k] = Math.max(0, Math.min(j + 1, b) - Math.max(j, a)); });
  for (let k = 128; k < 256; k++) v[k] = 0;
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

export function wireSelectedMark(el: HTMLElement): void {
  if (el.dataset['variant'] === 'tile') { wireTile(el); return; }
  if (el.dataset['variant'] !== 'contour' || el.hasAttribute('data-round')) return;
  const doc = el.ownerDocument.defaultView ? el.ownerDocument : document, win = doc.defaultView;
  if (!doc.body || doc.querySelector('.k7-selmark__defs') || !writeDefs(doc) || !win?.matchMedia) return;
  const follow = (): void => {
    win.matchMedia('(resolution: ' + String(win.devicePixelRatio) + 'dppx)').addEventListener('change', () => { writeDefs(doc); follow(); }, { once: true });
  };
  follow();
}
