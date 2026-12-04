/* R5 (PLAN §6, ledger L-code-3): a mask or clip-path on a `.ui-scroll*`, or on a class that any rule scrolls, transitions or animates.
   Limits: CSS only, so a mask set from TS, a classless selector (the squircle's) or a moving ancestor is missed; P1's journeys catch those. */
import { describe, expect, it } from 'vitest';
import { APP_CSS, redList, sheet, splitTop, transitioned } from './scan';
import type { Hit, Rule } from './scan';

const MASK = /^(-webkit-)?(mask|mask-image)$|^clip-path$/;

/* the classes of a selector's last compound, each with its pseudo-element (`.a::after` is not `.a`) */
function subjects(selector: string): string[][] {
  return splitTop(selector, ',').map((sel) => {
    const flat = sel.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
    let depth = 0, cut = 0;
    for (let i = 0; i < flat.length; i++) {
      const c = flat[i];
      if (c === '(') depth++; else if (c === ')') depth--;
      else if (depth === 0 && /[\s>+~]/.test(c ?? '')) cut = i + 1;
    }
    const last = flat.slice(cut), pseudo = /::?(before|after|backdrop|marker|placeholder)\b/.exec(last)?.[1] ?? '';
    return [...last.matchAll(/\.([\w-]+)/g)].map((m) => (m[1] ?? '') + (pseudo ? '::' + pseudo : ''));
  });
}

const BY_KEY = new Map<string, Rule[]>();
for (const p of APP_CSS) for (const r of sheet(p).rules) for (const keys of subjects(r.selector)) for (const k of keys) BY_KEY.set(k, [...(BY_KEY.get(k) ?? []), r]);

const scrolls = (r: Rule): boolean => r.decls.some((d) => /^overflow(-[xy])?$/.test(d.prop) && /\b(auto|scroll)\b/.test(d.value));
const moves = (r: Rule): boolean => r.decls.some((d) => (d.prop === 'transition' && transitioned(d.value).some((p) => p !== 'visibility' && p !== 'display')) ||
  (/^animation(-name)?$/.test(d.prop) && !/^none\b/.test(d.value)));

function r5Hits(): Hit[] {
  const hits: Hit[] = [];
  for (const file of APP_CSS) for (const r of sheet(file).rules) {
    const mask = r.decls.find((d) => MASK.test(d.prop) && d.value !== 'none');
    if (!mask) continue;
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
  it('R5: no mask or clip-path on a scroller or a moving element', () => { expect(redList('R5', r5Hits())).toEqual({ unexpected: [], stale: [] }); });
});
