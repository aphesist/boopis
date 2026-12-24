import { describe, expect, it } from 'vitest';
import type { Decl, Rule } from './scan';
import { ALL, APP_CSS, parseCss, read, sheet, splitTop, subjects } from './scan';

const V7 = 'src/components/v7/';
const KIT = APP_CSS.filter((p) => p.startsWith(V7));
const valueOf = (r: Rule, prop: string): string | undefined => r.decls.filter((d) => d.prop === prop).at(-1)?.value;
const pseudo = (selector: string): boolean => /::(before|after)\b/.test(selector);

function inMedia(css: string, query: RegExp): string {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let out = '';
  for (const m of src.matchAll(/@media([^{]*)\{/g)) {
    if (!query.test(m[1] ?? '')) continue;
    const from = m.index + m[0].length;
    let j = from, depth = 1;
    for (; j < src.length && depth; j++) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; }
    out += src.slice(from, j - 1) + '\n';
  }
  return out;
}

function clipsAContainer(r: Rule): boolean {
  const clip = valueOf(r, 'clip-path');
  if (!clip || clip === 'none') return false;
  const readersOnly = valueOf(r, 'position') === 'absolute' && valueOf(r, 'width') === '1px' && valueOf(r, 'height') === '1px';
  const picture = valueOf(r, 'object-fit') !== undefined;
  return !readersOnly && !picture && splitTop(r.selector, ',').some((s) => !pseudo(s) && !/data-sq-mode="?(clip|slab|concave)"?\]/.test(s));
}

const TAKES_AWAY = /^(none|transparent|0|0s|inherit|unset|initial)( !important)?$/;
function looseHovers(css: string): string[] {
  const key = (r: Rule): string => r.selector + '{' + r.decls.map((d) => d.prop + ':' + d.value).join(';') + '}';
  const waiting = parseCss(inMedia(css, /hover\s*:\s*hover/)).rules.map(key);
  return parseCss(css).rules.filter((r) => {
    const at = waiting.indexOf(key(r));
    if (at >= 0) { waiting.splice(at, 1); return false; }
    const sels = splitTop(r.selector, ',');
    const only = sels.filter((s) => /:hover/.test(s) && !sels.includes(s.replace(/:hover/g, '')));
    return only.length > 0 && !r.decls.every((d) => TAKES_AWAY.test(d.value));
  }).map((r) => r.decls.map((d) => d.prop).sort().join(', '));
}

describe('a box and what it holds', () => {
  it('no style sheet clips a container: only a leaf control, the dock\'s own shapes, a picture and words for a screen reader', () => {
    const bad = APP_CSS.flatMap((p) => sheet(p).rules.filter(clipsAContainer).map((r) => p + ' ' + r.selector));
    expect(bad).toEqual([]);
  });
  it('and the check sees one (fixtures)', () => {
    const hits = (css: string): number => parseCss(css).rules.filter(clipsAContainer).length;
    expect(hits('.card { clip-path: inset(0); }')).toBe(1);
    expect(hits('.card, .b::after { clip-path: path("M0 0"); }')).toBe(1);
    expect(hits('.b::after { clip-path: inset(0); } .c { clip-path: none; } .d[data-sq-mode="clip"] { clip-path: var(--x); } .img { object-fit: cover; clip-path: var(--x); }')).toBe(0);
  });
  it('no sheet blurs or filters a scrim or a dialog\'s backdrop: the whole window would be painted again under it', () => {
    const scrims = new Set(APP_CSS.flatMap((p) => sheet(p).rules.filter((r) => r.decls.some((d) => /^background/.test(d.prop) && d.value.includes('var(--scrim)'))).flatMap((r) => subjects(r.selector).flat())));
    expect(scrims.size).toBeGreaterThan(0);
    const blurred = APP_CSS.flatMap((p) => sheet(p).rules.filter((r) => r.decls.some((d: Decl) => /^(-webkit-)?(backdrop-)?filter$/.test(d.prop) && d.value !== 'none')
      && subjects(r.selector).flat().some((c) => scrims.has(c))).map((r) => p + ' ' + r.selector));
    expect(blurred).toEqual([]);
  });
});

describe('a hover look waits for a pointer that hovers (R-state-3)', () => {
  const KNOWN = [
    'base.css: --mc, color', 'base.css: --mark-dashes, --mc', 'queue/queue.css: opacity', 'window-chrome/window-chrome.css: background, color', 'hover-bar/hover-bar.css: opacity'
  ];
  it('in every sheet of the kit but for the rules named here, each still there', () => {
    expect(KIT.flatMap((p) => looseHovers(read(p)).map((what) => p.slice(V7.length) + ': ' + what)).sort()).toEqual([...KNOWN].sort());
  });
  it('and the check tells a look from a reset, and one place of a selector from another (fixtures)', () => {
    const at = '@media (hover: hover) and (pointer: fine)';
    expect(looseHovers('.a:hover { background: red; }')).toEqual(['background']);
    expect(looseHovers(at + ' { .a:hover { color: red; } } .a:hover { background: red; }')).toEqual(['background']);
    expect(looseHovers(at + ' { .a:hover { color: red; } } .a:hover { --fill: transparent; } .b, .b:hover { color: red; }')).toEqual([]);
  });
});

describe('the scrollbar', () => {
  it('the standard scrollbar properties are set only to hide a bar: anywhere else they turn the drawn bar off', () => {
    const set = APP_CSS.flatMap((p) => sheet(p).rules.flatMap((r) => r.decls.filter((d) => /^scrollbar-(width|color)$/.test(d.prop)).map((d) => d.prop + ': ' + d.value)));
    expect(set.length).toBeGreaterThan(0);
    expect(set.filter((x) => x !== 'scrollbar-width: none')).toEqual([]);
  });
});

describe('the order the sheets load in', () => {
  const imports = (p: string): string[] => [...read(p).matchAll(/^(?:@import|import) '([^']+\.css)'/gm)].map((m) => m[1] ?? '');
  it('the kit loads every part\'s sheet once, and a ScrollFrame\'s before those of the parts that place one, so theirs win', () => {
    const order = imports(V7 + 'kit-v7.css'), at = (part: string): number => order.findIndex((x) => x.startsWith('./' + part + '/'));
    const files = KIT.map((p) => './' + p.slice(V7.length)).filter((x) => x !== './kit-v7.css');
    expect(order.filter((x) => x.startsWith('./')).sort()).toEqual(files.sort());
    const placing = ALL.filter((p) => p.startsWith(V7) && /\/([^/]+)\/\1\.ts$/.test(p) && /\bscrollFrame\(/.test(read(p))).map((p) => p.split('/').at(-2) ?? '').filter((x) => x !== 'scroll-frame');
    expect(placing.length).toBeGreaterThan(2);
    for (const part of placing) expect(at('scroll-frame'), part).toBeLessThan(at(part));
  });
  it('the app loads the engines the kit draws with, then the kit, then what places it', () => {
    const order = imports('src/styles/index.ts'), kit = order.findIndex((x) => x.endsWith('kit-v7.css'));
    expect(kit).toBeGreaterThan(0);
    order.forEach((x, i) => { if (/\/(modules|host)\//.test(x)) expect(i, x).toBeGreaterThan(kit); else if (i !== kit) expect(i, x).toBeLessThan(kit); });
  });
});
