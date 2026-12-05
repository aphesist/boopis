/* A pane that is not shown is not rendered (L-code-39): content-visibility goes with visibility, after the same fade, and comes back at once.
   Read from shell.css itself, so a pane whose fade changes cannot empty before it has faded out. */
import { describe, expect, it } from 'vitest';
import { parseCss, read, splitTop } from '../../guards/scan';
import { HIDDEN_PANES } from '../../core/panes';

const css = parseCss(read('src/modules/shell/shell.css'));
const decl = (sel: string, prop: string): string =>
  css.rules.filter((r) => r.selector === sel).flatMap((r) => r.decls).find((d) => d.prop === prop)?.value ?? '';
/* the delay of one property's item in a transition list, or null when it is not listed */
const delayOf = (sel: string, prop: string): string | null => {
  const item = splitTop(decl(sel, 'transition'), ',').map((i) => splitTop(i, ' ')).find((t) => t[0] === prop);
  return item ? (item.filter((t) => t !== 'allow-discrete')[3] ?? '0s') : null;
};

/* [hiding rule, showing rule] for each pane: the rule that fades it out and the one that brings it back */
const PANES: [string, string][] = [
  ['.hx-view', '.hx-view.is-active'],
  ['.hx-list', '.hx-list.is-active'],
  ['.hx-rail', '.hx[data-left="rail"] .hx-rail'],
  ['.hx[data-left="rail"] .hx-side__inner', '.hx-side__inner']
];
const HIDDEN = ['.hx-list:not(.is-active)', '.hx[data-left="rail"] .hx-side__inner', '.hx:not([data-left="rail"]) .hx-rail', '.hx-view:not(.is-active)'];

describe('panes not shown are not rendered', () => {
  it('each pane that is not shown has content-visibility: hidden', () => {
    const r = css.rules.find((x) => x.decls.some((d) => d.prop === 'content-visibility' && d.value === 'hidden'));
    expect(r && splitTop(r.selector, ',')).toEqual(HIDDEN);
  });
  it('the code that skips an entrance in a hidden pane knows the same panes (core/panes.ts)', () => {
    expect(splitTop(HIDDEN_PANES, ',')).toEqual(HIDDEN);
  });
  it('a pane about to show settles with no transition, pseudo-elements too (index.ts land)', () => {
    const sel = '.hx [data-landing] *, .hx [data-landing] *::before, .hx [data-landing] *::after';
    expect(decl(sel, 'transition')).toBe('none !important');
  });
  it.each(PANES)('%s stops rendering when visibility goes, and %s renders again at once', (hide, show) => {
    expect(delayOf(hide, 'visibility')).not.toBeNull();
    expect(delayOf(hide, 'content-visibility')).toBe(delayOf(hide, 'visibility'));
    expect(decl(hide, 'transition')).toMatch(/content-visibility [^,]*allow-discrete/);
    expect(delayOf(show, 'content-visibility')).toBeNull();
  });
});
