import { describe, expect, it } from 'vitest';
import type { Decl, Rule } from './scan';
import { APP_CSS, parseCss, read, sheet, splitTop, subjects } from './scan';

const V7 = 'src/components/v7/';
const KIT = APP_CSS.filter((p) => p.startsWith(V7));
const rulesOf = (file: string, has: string): Rule[] => sheet(file).rules.filter((r) => r.selector.includes(has));
const valueOf = (file: string, selector: string, prop: string): string | undefined =>
  sheet(file).rules.filter((r) => splitTop(r.selector, ',').includes(selector)).flatMap((r) => r.decls).filter((d) => d.prop === prop).at(-1)?.value;
const MASKS = /^(-webkit-)?(mask|clip-path|filter|backdrop-filter|opacity)/;
const inMedia = (file: string, query: string): string => {
  const src = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  let out = '';
  for (let i = src.indexOf(query); i >= 0; i = src.indexOf(query, i + 1)) {
    let j = src.indexOf('{', i), depth = 0; const from = j + 1;
    for (; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) break; }
    out += src.slice(from, j) + '\n';
  }
  return out;
};
const REDUCED = '(prefers-reduced-motion: reduce)';

describe('drawn corners (corners.css)', () => {
  const css = 'src/components/corners.css';
  it('only a leaf control and the dock\'s shapes are clipped, never a frame or a surface: what they hold may reach past the edge', () => {
    const own = sheet(css).rules.filter((r) => r.selector.includes('data-sq-on') && !/::(before|after)/.test(r.selector) && r.decls.some((d) => d.prop === 'clip-path'));
    expect(own.length).toBeGreaterThan(0);
    for (const r of own) expect(r.selector).toMatch(/data-sq-mode="(clip|slab|concave)"/);
  });
  it('a bound element starts with no line and no fill of its own and is positioned from the start, at no specificity, so any component\'s own wins', () => {
    const at = ':where([data-sq-mode])';
    expect([valueOf(css, at, '--sq-line'), valueOf(css, at, '--sq-bg'), valueOf(css, at, 'position')]).toEqual(['transparent', 'transparent', 'relative']);
    for (const p of APP_CSS) expect(read(p), p).not.toMatch(/@property\s+--sq-/);
  });
});

describe('scrollers (scroll.css)', () => {
  const css = 'src/components/scroll.css';
  it('a scroller keeps its scroll: a wheel at its end never moves what is behind it', () => { expect(valueOf(css, '.ui-scroll', 'overscroll-behavior')).toBe('contain'); });
  it('a hidden bar keeps no column, which would move what is centred beside it', () => {
    const bar = '.ui-scroll--bare::-webkit-scrollbar';
    expect([valueOf(css, bar, 'display'), valueOf(css, bar, 'width'), valueOf(css, bar, 'height')]).toEqual(['none', '0', '0']);
  });
  it('the standard scrollbar properties are set only to hide a bar: anywhere else they turn the drawn bar off', () => {
    const set = APP_CSS.flatMap((p) => sheet(p).rules.flatMap((r) => r.decls.filter((d) => /^scrollbar-(width|color)$/.test(d.prop)).map((d) => d.prop + ': ' + d.value)));
    expect(set.length).toBeGreaterThan(0);
    expect(set.filter((x) => x !== 'scrollbar-width: none')).toEqual([]);
  });
  it('the bar\'s fade stops at the scroller\'s own children, so it never restyles what they hold', () => { expect(valueOf(css, ':where(.ui-scroll) > *', '--sb-a')).toBe('0'); });
});

describe('the avatar stack (orb.css)', () => {
  const css = 'src/components/orb.css';
  it('an orb is drawn whole: no mask, clip or ring on it', () => {
    const cut = rulesOf(css, '.ui-stack__one').flatMap((r) => r.decls).filter((d) => MASKS.test(d.prop) || /^(box-shadow|border|outline|background)$/.test(d.prop));
    expect(cut).toEqual([]);
  });
  it('neighbours overlap by a third of an orb, and "+N" lies on the last one like one more member', () => {
    expect(valueOf(css, '.ui-stack', '--stack-step')).toBe('calc(var(--s) / -3)');
    expect(valueOf(css, '.ui-stack__more', 'position')).toBe('relative');
  });
});

describe('the kit\'s stylesheet', () => {
  it('imports every part\'s file once, its frame before the parts that place one, after the tokens and the foundations', () => {
    const order = [...read(V7 + 'kit-v7.css').matchAll(/@import '([^']+)'/g)].map((m) => m[1]);
    expect(order.slice(0, 3)).toEqual(['../../styles/tokens.v7.css', './base.css', './scroll-frame/scroll-frame.css']);
    const files = KIT.filter((p) => p !== V7 + 'kit-v7.css' && p !== V7 + 'base.css').map((p) => './' + p.slice(V7.length));
    expect(order.slice(2).sort()).toEqual(files.sort());
  });
  it('loads after the tokens and the engines the kit draws with, and before every screen', () => {
    const order = [...read('src/styles/index.ts').matchAll(/import '([^']+)'/g)].map((m) => m[1] ?? '');
    const kit = order.indexOf('../components/v7/kit-v7.css');
    expect(kit).toBeGreaterThan(0);
    expect(order.slice(0, kit).filter((x) => /modules|host/.test(x))).toEqual([]);
    expect(order.slice(kit + 1).filter((x) => /components|^\.\//.test(x))).toEqual([]);
  });
  it('a hover look waits for a pointer that hovers (R-state-3), but for the known few', () => {
    const KNOWN = ['.k7-mark', '.k7-queue__row', '.k7-search-hint', '.k7-hoverbar', '.k7-lrow'];
    const loose: string[] = [];
    for (const p of KIT) {
      const css = read(p), hover = inMedia(p, '(hover: hover) and (pointer: fine)');
      const inside = new Set(parseCss(hover).rules.map((r) => r.selector));
      for (const r of parseCss(css).rules) if (/:hover/.test(r.selector) && !/autofill/.test(r.selector) && !inside.has(r.selector) && !KNOWN.some((k) => r.selector.includes(k))) loose.push(p + ' ' + r.selector);
    }
    expect(loose).toEqual([]);
  });
  it('a control in a container\'s corner, or whose menu is open, presses without a scale', () => {
    const still = sheet(V7 + 'button/button.css').rules.filter((r) => r.decls.some((d) => d.prop === 'transform' && d.value === 'none')).map((r) => r.selector).join(' ');
    for (const box of ['.k7-block', '.k7-notice', '.k7-sys', '.k7-composer', '.k7-queue', '[data-kit~="Dock"]', '.k7-menu__foot', '[aria-expanded="true"]:active']) expect(still).toContain(box);
  });
  it('the ring of a control inside a track, a row or a clipping box stands inside it', () => {
    const INSIDE: ReadonlyArray<readonly [string, string]> = [
      ['segmented/segmented.css', '.k7-seg__item'], ['scroll-frame/scroll-frame.css', '.k7-sframe__scroller'], ['turn-foot/turn-foot.css', '.k7-foot__btn'],
      ['disclosure/disclosure.css', '.k7-disc__sum'], ['hover-bar/hover-bar.css', '.k7-hoverbar .k7-ib'], ['diff-view/diff-view.css', '.k7-well > .k7-diff > .k7-diff__body'],
      ['menu/menu.css', '.k7-menu__foot > :is(.k7-sel, .k7-btn)'], ['card/card.css', '.k7-row[data-action]']
    ];
    for (const [file, sel] of INSIDE) expect(valueOf(V7 + file, sel + ':focus-visible', 'outline-offset'), sel).toBe('calc(-1 * var(--focus-w))');
  });
  it('the kit\'s ring has no weight of its own, so a component\'s own ring wins', () => {
    const rings = sheet(V7 + 'base.css').rules.filter((r) => /:focus/.test(r.selector) && r.decls.some((d) => d.prop === 'outline'));
    expect(rings.length).toBeGreaterThan(0);
    for (const r of rings) expect(r.selector).toMatch(/^\[data-ui="v7"\] :where\(:focus/);
  });
});

describe('parts with a trap in their CSS', () => {
  it('ScrollFrame: no opacity, filter, mask or clip on the frame or its edges box, which would cut the blur off from what it sits over', () => {
    const bad: Decl[] = [];
    for (const r of sheet(V7 + 'scroll-frame/scroll-frame.css').rules) {
      if (subjects(r.selector).some((c) => c.includes('k7-sframe') || c.includes('k7-sframe__edges'))) bad.push(...r.decls.filter((d) => MASKS.test(d.prop)));
    }
    expect(bad).toEqual([]);
  });
  it('StatusLine: the words of a sweep are never masked, clipped or faded; only the copy over them is', () => {
    for (const p of APP_CSS) for (const r of sheet(p).rules) {
      if (!subjects(r.selector).some((c) => c.includes('k7-shimmer'))) continue;
      expect(r.decls.filter((d) => MASKS.test(d.prop) || /background-clip|text-fill-color/.test(d.prop)), p + ' ' + r.selector).toEqual([]);
    }
  });
  it('StatusLine: the window and its copy keep one clock and run against each other, so the copy stays on the words, over a bound ancestor\'s line', () => {
    const css = V7 + 'status-line/status-line.css';
    for (const p of [css, V7 + 'orbit/orbit.css']) for (const r of sheet(p).rules) {
      if (!r.selector.includes('k7-shimmer__glint') || !r.decls.some((d) => /^animation-(duration|delay|timing-function|iteration-count)$/.test(d.prop))) continue;
      expect(splitTop(r.selector, ',').filter((s) => s.endsWith('.k7-shimmer__glint::before')), r.selector).toHaveLength(1);
      expect(splitTop(r.selector, ',').filter((s) => s.endsWith('.k7-shimmer__glint'))).toHaveLength(1);
    }
    const run = (name: string): string[] => sheet(css).keyframes.filter((k) => k.name === name).flatMap((k) => k.decls.map((d) => d.value));
    expect(run('k7-sweep-copy')).toEqual([...run('k7-sweep')].reverse());
    expect(run('k7-sweep')).toHaveLength(2);
    expect(Number(valueOf(css, '[data-sq-on] .k7-shimmer', 'z-index'))).toBeGreaterThan(Number(valueOf('src/components/corners.css', '[data-sq-on]:not([data-sq-mode="slab"]):not([data-sq-mode="concave"])::after', 'z-index')));
  });
  it('SelectedMark: an outline\'s box grows past its ring, where the filter would be cut, and a circle\'s ring is a shadow, whose width is not rounded', () => {
    const css = V7 + 'selected-mark/selected-mark.css', box = '.k7-selmark[data-variant="contour"]:not([data-round])';
    expect([valueOf(css, box, 'padding'), valueOf(css, box, 'margin')]).toEqual(['var(--sel-pad)', 'calc(-1 * var(--sel-pad))']);
    const round = '.k7-selmark[data-variant="contour"][data-on][data-round]::after';
    expect(valueOf(css, round, 'box-shadow')).toContain('var(--sel-w)');
    expect([valueOf(css, round, 'outline'), valueOf(css, round, 'border')]).toEqual([undefined, undefined]);
  });
  it('InlineChip: a reference too long for its line is clipped, since a hidden overflow moves the capsule off the words\' baseline', () => {
    const cut = sheet(V7 + 'inline-chip/inline-chip.css').rules.filter((r) => r.decls.some((d) => d.prop === 'text-overflow') && r.selector === '.k7-ref');
    expect(cut.length).toBeGreaterThan(0);
    for (const r of cut) expect(r.decls.find((d) => d.prop === 'overflow')?.value).toBe('clip');
  });
  it('Avatar: the logomark\'s one track is its box, so a mark wider than the box stays centred on it', () => { expect(valueOf(V7 + 'avatar/avatar.css', '.k7-logomark', 'grid-template')).toBe('minmax(0, 1fr) / minmax(0, 1fr)'); });
  it('Rail: the "+N" chip takes the room it shows (zoom, not scale), so it stays centred beside the orbs', () => {
    expect(valueOf(V7 + 'rail/rail.css', '.k7-rail__more', 'zoom')).toContain('var(--more-h)');
    expect(valueOf(V7 + 'rail/rail.css', '.k7-rail__more', 'transform')).toBeUndefined();
  });
  it('ListRow: the head row itself never fills, whatever its state; its tile does', () => {
    for (const st of ['', '[data-current]', ':not([data-current]):hover', '[data-current]:hover']) expect(valueOf(V7 + 'list-row/list-row.css', '.k7-lrow[data-variant="head"]' + st, '--sq-bg'), st).toBe('transparent');
  });
  it('Field: while a shake swings its box the field clips it, and a search draws no clear button of the platform\'s', () => {
    const css = V7 + 'field/field.css';
    expect(valueOf(css, '.k7-field:has(> [data-shake])', 'overflow')).toBe('clip');
    expect(valueOf(css, '.k7-field__input::-webkit-search-cancel-button', 'appearance')).toBe('none');
  });
  it('Tiles: an open lab tile\'s shadows leave --shadow-inline out: it is none in dark, and none in a list voids the whole list', () => {
    const open = rulesOf(V7 + 'tiles/tiles.css', '.k7-tiles__lab[aria-expanded="true"]').flatMap((r) => r.decls).find((d) => d.prop === 'box-shadow');
    expect(open?.value).toContain('var(--accent)');
    expect(open?.value).not.toContain('--shadow-');
  });
  it('SetupPage: what went wrong stands out of the flow under actions that stand still, so nothing above it moves', () => {
    expect(sheet(V7 + 'setup-page/setup-page.css').rules.find((r) => r.selector === '.k7-setup__alert')?.decls.find((d) => d.prop === 'position')?.value).toBe('absolute');
  });
});

describe('reduced motion', () => {
  it('live things rest: the sweep and the breath stop', () => { expect(inMedia(V7 + 'base.css', REDUCED)).toMatch(/\[data-ui="v7"\] \[data-live\] \{ animation: none !important; \}/); });
  it('the loader breathes in place, it does not freeze', () => { expect(inMedia(V7 + 'orbit/orbit.css', REDUCED)).toMatch(/\.k7-orbit__mark \{ animation: k7-orbit-calm [^}]*infinite/); });
  it('the first run\'s pages fade in together: no travel, no stagger', () => {
    const r = inMedia(V7 + 'setup-page/setup-page.css', REDUCED);
    expect(r).toMatch(/animation: k7-setup-fade var\(--dur-dip\) [^;]*; animation-delay: 0s;/);
    for (const part of ['SetupMark', '__title', '__lede', '__notice', '__scene', '__body', '__acts', '__skip', '__wc']) expect(r).toContain(part);
    expect(sheet(V7 + 'setup-page/setup-page.css').keyframes.find((k) => k.name === 'k7-setup-fade')?.decls.map((d) => d.prop)).toEqual(['opacity']);
  });
});
