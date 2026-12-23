export const TEXT = '.k7-composer__text';
export const isChip = (n: Node | null | undefined): n is HTMLElement => !!n && n.nodeType === 1 && (n as HTMLElement).getAttribute('contenteditable') === 'false';

export function caretUnits(t: HTMLElement): number {
  const sel = typeof getSelection === 'function' ? getSelection() : null, at = sel && sel.rangeCount ? sel.anchorNode : null;
  if (!sel || !at || !t.contains(at)) return -1;
  const off = sel.anchorOffset;
  let units = 0, done = false;
  const walk = (p: Node): void => {
    if (p.nodeType === 3) { if (p === at) { units += off; done = true; } else units += (p.textContent ?? '').length; return; }
    if (isChip(p)) { units += 1; if (p.contains(at)) done = true; return; }
    const kids = p.childNodes;
    for (let i = 0; i < kids.length && !done; i++) { if (p === at && i === off) { done = true; return; } walk(kids[i] as Node); }
    if (p === at) done = true;
  };
  walk(t);
  return units;
}
export function placeCaret(t: HTMLElement, units: number): void {
  const sel = typeof getSelection === 'function' ? getSelection() : null;
  if (!sel) return;
  const r = document.createRange();
  let left = Math.max(0, units), set = false;
  const walk = (p: Node): void => {
    for (const k of [...p.childNodes]) {
      if (set) return;
      if (k.nodeType === 3) { const len = (k.textContent ?? '').length; if (left <= len) { r.setStart(k, left); set = true; } else left -= len; }
      else if (isChip(k)) { if (left === 0) { r.setStartBefore(k); set = true; } else if (--left === 0 && k.nextSibling?.nodeType !== 3) { r.setStartAfter(k); set = true; } }
      else walk(k);
    }
  };
  walk(t);
  if (set) r.collapse(true); else { r.selectNodeContents(t); r.collapse(false); }
  sel.removeAllRanges(); sel.addRange(r);
}
export function caretTo(t: HTMLElement, node: Node, at: number): void {
  t.focus({ preventScroll: true });
  getSelection()?.collapse(node, Math.min(at, (node.textContent ?? '').length));
}
const STOOD = new WeakMap<HTMLElement, number>();
if (typeof document !== 'undefined') document.addEventListener('selectionchange', () => {
  const at = getSelection()?.anchorNode, t = (at instanceof Element ? at : at?.parentElement)?.closest<HTMLElement>(TEXT);
  if (t) STOOD.set(t, caretUnits(t));
});
export function keepCaret(t: HTMLElement): void {
  t.addEventListener('focus', () => {
    if (t.hasChildNodes() && !t.contains(getSelection()?.anchorNode ?? null)) placeCaret(t, STOOD.get(t) ?? Number.MAX_SAFE_INTEGER);
  });
}
