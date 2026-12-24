// HAZARD: WebKitGTK 2.52 leaves a replaced Highlight's ranges painted, so one Highlight per name is kept and emptied.
type Marks = { clear(): void; add(r: Range): unknown };
const KEPT = new Map<string, Marks>();
const registry = (): { set(k: string, v: unknown): void } | null => (typeof CSS !== 'undefined' && 'highlights' in CSS ? (CSS as unknown as { highlights: { set(k: string, v: unknown): void } }).highlights : null);
export function wash(name: string, ranges: readonly Range[]): void {
  const all = registry(), Made = (globalThis as { Highlight?: new () => Marks }).Highlight;
  if (!all || !Made) return;
  let h = KEPT.get(name);
  if (!h) { h = new Made(); KEPT.set(name, h); all.set(name, h); }
  h.clear();
  for (const r of ranges) h.add(r);
}
export function findRanges(col: HTMLElement, q: string): Range[] {
  const out: Range[] = [], needle = q.toLowerCase();
  if (!needle) return out;
  const walk = document.createTreeWalker(col, NodeFilter.SHOW_TEXT, { acceptNode: (n) => ((n.parentElement?.closest('[aria-hidden="true"], .k7-sr, svg, button, [data-kit~="HoverBar"]')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = (n.nodeValue ?? '').toLowerCase();
    for (let i = t.indexOf(needle); i >= 0; i = t.indexOf(needle, i + needle.length)) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + needle.length); out.push(r); }
  }
  return out;
}
