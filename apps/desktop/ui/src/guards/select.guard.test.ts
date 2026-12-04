/* L-code-17: a chosen item is marked by the kit's SelectedMark (components/v7/selected-mark), not by an accent ring copied onto each picker.
   Flags a box-shadow, outline or border in an accent or focus colour on a chosen state's rule, outside that part; red.json lists today's. */
import { describe, expect, it } from 'vitest';
import { APP_CSS, redList, sheet, splitTop } from './scan';
import type { Hit } from './scan';

const CHOSEN = /\[(aria-(checked|selected|pressed)="true"|aria-current(=[^\]]*)?|aria-expanded="true"|data-(on|selected|chosen))\]/;
const RING = /^(box-shadow|outline(-color)?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?)$/;
const ACCENT = /var\(\s*--(accent[\w-]*|focus|tile-bot)\b/;
const PART = 'src/components/v7/selected-mark/';

/* a selector whose subject, the chosen item itself, says the choice (not focus or hover, which have looks of their own); a part inside a
   chosen item (a radio's dot) is the control's own drawing */
function last(sel: string): string {
  const s = sel.replace(/:(not|has)\((?:[^()]|\([^()]*\))*\)/g, '').trim();
  let depth = 0, cut = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i] ?? '';
    if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--; else if (depth === 0 && /[\s>+~]/.test(c)) cut = i + 1;
  }
  return s.slice(cut);
}
const chosen = (selector: string): boolean => splitTop(selector, ',').some((s) => CHOSEN.test(last(s)) && !/:(focus|focus-visible|hover)\b/.test(last(s)));

function selectHits(files: readonly string[] = APP_CSS): Hit[] {
  const hits: Hit[] = [];
  for (const file of files) {
    if (file.startsWith(PART)) continue;
    for (const r of sheet(file).rules) {
      if (!chosen(r.selector)) continue;
      for (const d of r.decls) if (RING.test(d.prop) && ACCENT.test(d.value)) hits.push({ file, line: d.line, what: r.selector.slice(0, 60) + ' ' + d.prop });
    }
  }
  return hits;
}

describe('selection guard (L-code-17)', () => {
  it('reads selectors (a sanity check)', () => {
    expect([chosen('.a[aria-checked="true"]'), chosen('.a[aria-checked="true"]:focus-visible'), chosen('.a:hover'), chosen('.b[data-on] .c'), chosen('.b .c[data-on]'), chosen('.d:is([aria-selected="true"], [x])')]).toEqual([true, false, false, false, true, true]);
  });
  it('no accent ring marks a choice outside SelectedMark', () => { expect(redList('SEL', selectHits())).toEqual({ unexpected: [], stale: [] }); });
});
