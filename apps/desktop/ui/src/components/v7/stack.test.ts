import { describe, expect, it } from 'vitest';
import { spans, stayedInOrder, woven } from './stack';
import type { Ends } from './stack';

const GAP = 8;
interface Case { before: string[]; after: string[]; gone: string[]; tall: Record<string, [number, number]>; pinned: boolean }
function layout(ids: readonly string[], h: (id: string) => number): Map<string, { y: number; h: number }> {
  const m = new Map<string, { y: number; h: number }>();
  let y = 0;
  for (const id of ids) { m.set(id, { y, h: h(id) }); y += h(id) + GAP; }
  return m;
}
function play(c: Case): { ids: string[]; at: (p: number) => Array<{ id: string; top: number; bottom: number }> } {
  const leaving = new Set(c.gone), kept = stayedInOrder(c.before.filter((x) => !leaving.has(x)), c.after), ids = woven(c.before, c.after, leaving, kept);
  const a = layout(c.before, (x) => c.tall[x]?.[0] ?? 0), b = layout(c.after, (x) => c.tall[x]?.[1] ?? 0);
  const up = c.pinned ? [...b.values()].reduce((n, s) => Math.max(n, s.y + s.h), 0) - [...a.values()].reduce((n, s) => Math.max(n, s.y + s.h), 0) : 0;
  const ends = ids.map((x): Ends => { const s = b.get(x); return { start: leaving.has(x) || kept.has(x) ? a.get(x) ?? null : null, end: leaving.has(x) || !s ? null : { y: s.y - up, h: s.h } }; });
  const runs = spans(ends);
  return { ids, at: (p) => runs.map((r, i) => { const top = r.from.y + (r.to.y - r.from.y) * p, h = Math.max(0, r.from.h + (r.to.h - r.from.h) * p); return { id: ids[i] ?? '', top, bottom: top + h }; }) };
}
let seed = 7;
const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
function random(): Case {
  const ids = Array.from({ length: 3 + rnd(7) }, (_, i) => 'n' + String(i)), before = ids.filter(() => rnd(4) > 0), gone = before.filter(() => rnd(4) === 0);
  const after = ids.filter((x) => !gone.includes(x) && (before.includes(x) || rnd(2) === 0));
  if (after.length > 1 && rnd(2)) after.push(after.splice(rnd(after.length), 1)[0] as string);
  return { before, after, gone, pinned: rnd(2) === 0, tall: Object.fromEntries(ids.map((x) => { const h = 16 + rnd(200); return [x, [h, rnd(3) ? h : 16 + rnd(200)]]; })) };
}

describe('children that change together', () => {
  it('never share a place: whatever comes, goes, grows and moves, in every frame of the way', () => {
    let wrong: string | undefined;
    for (let n = 0; n < 3000; n++) {
      const c = random(), { at } = play(c);
      for (let p = 0; p <= 1.0001; p += 0.05) {
        let floor = -Infinity;
        for (const b of at(p)) {
          if (b.bottom - b.top < 0.01) continue;
          if (b.top < floor - 0.01) wrong ??= JSON.stringify(c) + ' ' + b.id + ' at ' + p.toFixed(2);
          floor = b.bottom;
        }
      }
    }
    expect(wrong).toBeUndefined();
  });
  it('a thing taken from the top and put at the end is one that left and one that came: it crosses nothing', () => {
    expect([...stayedInOrder(['card', 'a', 'b'], ['a', 'b', 'card'])].sort()).toEqual(['a', 'b']);
  });
  it('what left stands after what stood before it', () => {
    expect(woven(['a', 'x', 'y', 'b'], ['a', 'new', 'b'], new Set(['x', 'y']), new Set(['a', 'b']))).toEqual(['a', 'x', 'y', 'new', 'b']);
    expect(woven(['x', 'a'], ['new', 'a'], new Set(['x']), new Set(['a']))).toEqual(['x', 'new', 'a']);
  });
});
