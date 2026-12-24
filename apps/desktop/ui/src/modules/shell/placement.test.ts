import { describe, expect, it } from 'vitest';
import { APP_CSS, parseCss, read, splitTop } from '../../guards/scan';

const css = parseCss(read('src/modules/shell/shell.css'));
const decls = (sel: string): Map<string, string> => new Map(css.rules.filter((r) => splitTop(r.selector, ',').includes(sel)).flatMap((r) => r.decls).map((d) => [d.prop, d.value]));

describe('where the shell puts things', () => {
  it('no view has a transform, a filter or will-change, in any sheet: what a module fixes to the window would be fixed to the view', () => {
    const bad = APP_CSS.flatMap((p) => parseCss(read(p)).rules.filter((r) => splitTop(r.selector, ',').some((s) => /(^|\s)(\.hx-view|#hx-view-\w+)(\.[\w-]+|\[[^\]]*\]|:not\([^)]*\))*$/.test(s)))
      .flatMap((r) => r.decls).filter((d) => /^(transform|translate|scale|rotate|filter|will-change|perspective|contain)$/.test(d.prop) && d.value !== 'none').map((d) => p + ':' + String(d.line) + ' ' + d.prop));
    expect(bad).toEqual([]);
  });
  it('the Notice is placed from the layout’s target, never from the animated centre line', () => {
    const left = decls('.hx-notify > .k7-notify').get('left') ?? '';
    expect(left).toMatch(/--hx-center-x-to/);
    expect(left).not.toMatch(/--hx-center-x\b(?!-)/);
  });
  it('a rail size the person chose holds at every width: the window and the layout’s probe take the same, after the width’s own rule', () => {
    for (const size of ['a', 'b']) {
      const app = decls('.hx[data-rail-size="' + size + '"]'), probe = decls('.hx-probe[data-rail-size="' + size + '"]');
      expect(app.get('--sb-rail-w'), size).toBeTruthy();
      expect([...app], size).toEqual([...probe]);
      expect(app.get('--sb-rail-w'), size).toBe(app.get('--hx-rail-w'));
    }
    const src = read('src/modules/shell/shell.css');
    expect(src.indexOf('.hx[data-rail-size="a"]')).toBeGreaterThan(src.indexOf('@media (max-width: 1199px)'));
  });
  it('the details slot keeps its open width while the pane slides, and narrows after it closed', () => {
    expect(decls('.hx-right__slot').get('transition')).toBe('width 0s linear var(--dur-3)');
    expect(decls('.hx[data-right="open"] .hx-right__slot').get('transition')).toBe('width 0s');
  });
  it('the room’s ground strip animates its own copy of the dock’s lift: a registered length is not inherited', () => {
    const d = decls('.bt-room::after');
    expect(d.get('--hx-dock-space-to')).toBe('inherit');
    expect(d.get('--hx-dock-space')).toBe('var(--hx-dock-space-to)');
  });
});
