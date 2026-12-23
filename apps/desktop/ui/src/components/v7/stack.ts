export interface Span { y: number; h: number }
export interface Ends { start: Span | null; end: Span | null }
export interface Run { from: Span; to: Span }

export function stayedInOrder<T>(before: readonly T[], after: readonly T[]): Set<T> {
  const at = new Map(before.map((x, i) => [x, i])), both = after.filter((x) => at.has(x));
  const place = (x: T | undefined): number => at.get(x as T) ?? -1;
  const tails: T[] = [], prev = new Map<T, T | undefined>();
  for (const x of both) {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (place(tails[mid]) < place(x)) lo = mid + 1; else hi = mid; }
    prev.set(x, tails[lo - 1]);
    tails[lo] = x;
  }
  const kept = new Set<T>();
  for (let x = tails.at(-1); x !== undefined; x = prev.get(x)) kept.add(x);
  return kept;
}

export function woven<T>(before: readonly T[], after: readonly T[], leaving: ReadonlySet<T>, kept: ReadonlySet<T>): T[] {
  const out = after.filter((x) => !leaving.has(x));
  let pred: T | undefined;
  for (const x of before) {
    if (leaving.has(x)) { out.splice(pred === undefined ? 0 : out.indexOf(pred) + 1, 0, x); pred = x; }
    else if (kept.has(x)) pred = x;
  }
  return out;
}

export function spans(items: readonly Ends[]): Run[] {
  const first = (k: keyof Ends): number | undefined => items.find((i) => i[k])?.[k]?.y;
  let b0 = first('start') ?? first('end') ?? 0, b1 = first('end') ?? b0;
  return items.map(({ start, end }) => {
    const from = start ?? { y: b0, h: 0 }, to = end ?? { y: b1, h: 0 };
    b0 = from.y + from.h; b1 = to.y + to.h;
    return { from, to };
  });
}
