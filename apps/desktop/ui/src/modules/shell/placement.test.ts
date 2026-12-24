import { describe, expect, it } from 'vitest';
import { APP_CSS, parseCss, read, splitTop } from '../../guards/scan';
import type { Rule } from '../../guards/scan';

const rules: Rule[] = APP_CSS.flatMap((p) => parseCss(read(p)).rules);
const subject = (sel: string): string => sel.trim().split(/\s+(?![^(]*\))|\s*[>+~]\s*(?![^(]*\))/).at(-1) ?? '';
const classes = (sel: string): string[] => subject(sel).match(/[.#][\w-]+(?:::[\w-]+)?/g) ?? [];
const value = (r: Rule, prop: string): string => r.decls.filter((d) => d.prop === prop).at(-1)?.value ?? '';

describe('where the shell puts things', () => {
  it('no view has a transform, a filter or will-change, in any sheet: what a module fixes to the window would be fixed to the view', () => {
    const views = [...read('index.html').matchAll(/<section class="([\w-]+)[^>]*role="tabpanel"/g)].map((m) => '.' + (m[1] ?? ''));
    expect(views.length).toBeGreaterThan(1);
    const bad = rules.filter((r) => splitTop(r.selector, ',').some((s) => views.some((v) => classes(s).includes(v)) && !s.includes('::')))
      .flatMap((r) => r.decls).filter((d) => /^(transform|translate|scale|rotate|filter|will-change|perspective)$/.test(d.prop) && d.value !== 'none');
    expect(bad).toEqual([]);
  });
  it('a length the layout animates is registered and not inherited: whoever reads one has its own copy of it', () => {
    const live = [...read('src/modules/shell/shell.css').matchAll(/@property (--[\w-]+)\s*\{[^}]*"<length>"[^}]*inherits: false/g)].map((m) => m[1] ?? '');
    expect(live.length).toBeGreaterThan(0);
    for (const prop of live) {
      const own = new Set(rules.filter((r) => value(r, prop)).flatMap((r) => splitTop(r.selector, ',').flatMap(classes)));
      const reads = rules.filter((r) => r.decls.some((d) => new RegExp('var\\(' + prop + '[,)]').test(d.value)) && !value(r, prop));
      const none = reads.flatMap((r) => splitTop(r.selector, ',')).filter((s) => !classes(s).some((c) => own.has(c)));
      expect(none, prop).toEqual([]);
    }
  });
  it('a size of the rail the person chose is the layout’s probe’s too', () => {
    const chosen = rules.filter((r) => /\[data-rail-size/.test(r.selector) && r.decls.some((d) => d.prop.endsWith('rail-w')));
    expect(chosen.length).toBeGreaterThan(0);
    for (const r of chosen) expect(splitTop(r.selector, ',').some((s) => /probe/.test(s)), r.selector).toBe(true);
  });
});
