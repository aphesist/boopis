/* R5 (PLAN §6, ledger L-code-3): a mask or clip-path on a `.ui-scroll*`, or on a class that any rule scrolls, transitions or animates.
   Limits: CSS only, so a mask set from TS, a classless selector (the squircle's) or a moving ancestor is missed (P1's journeys). */
import { describe, expect, it } from 'vitest';
import { APP_CSS, redList, sheet, subjects, transitioned } from './scan';
import type { Hit, Rule } from './scan';

const MASK = /^(-webkit-)?(mask|mask-image)$|^clip-path$/;
/* the one accepted mask: sideways scrollers keep their fade (owner's R-scroll-9, 22 Nov; lead 4 Dec, Q-11) until a horizontal frame */
const ACCEPTED: Record<string, string> = { 'src/components/scroll-sideways.css': 'R-scroll-9, Q-11' };

const BY_KEY = new Map<string, Rule[]>();
for (const p of APP_CSS) for (const r of sheet(p).rules) for (const keys of subjects(r.selector)) {
  for (const k of keys) BY_KEY.set(k, [...(BY_KEY.get(k) ?? []), r]);
}

const scrolls = (r: Rule): boolean => r.decls.some((d) => /^overflow(-[xy])?$/.test(d.prop) && /\b(auto|scroll)\b/.test(d.value));
const moves = (r: Rule): boolean => r.decls.some((d) =>
  (d.prop === 'transition' && transitioned(d.value).some((p) => p !== 'visibility' && p !== 'display')) ||
  (/^animation(-name)?$/.test(d.prop) && !/^none\b/.test(d.value)));

function r5Hits(): Hit[] {
  const hits: Hit[] = [];
  for (const file of APP_CSS) for (const r of sheet(file).rules) {
    const mask = r.decls.find((d) => MASK.test(d.prop) && d.value !== 'none');
    if (!mask || ACCEPTED[file]) continue;
    const why = subjects(r.selector).flatMap((keys) => keys.flatMap((k) => {
      if (/^ui-scroll/.test(k) && !k.includes('::')) return ['a .ui-scroll'];
      const related = [r, ...(BY_KEY.get(k) ?? [])];
      return related.some(scrolls) ? ['.' + k + ' scrolls'] : related.some(moves) ? ['.' + k + ' moves'] : [];
    }));
    if (why.length) hits.push({ file, line: mask.line, what: mask.prop + ' on ' + [...new Set(why)].join(', ') });
  }
  return hits;
}

describe('mask guard (R5)', () => {
  it('reads selectors (a sanity check)', () => {
    expect(subjects('.a .b:not(.c)::after, .d > :is(.e, .f)')).toEqual([['b::after'], ['e', 'f']]);
  });
  it('R5: no mask or clip-path on a scroller or a moving element', () => {
    expect(redList('R5', r5Hits())).toEqual({ unexpected: [], stale: [] });
  });
});
