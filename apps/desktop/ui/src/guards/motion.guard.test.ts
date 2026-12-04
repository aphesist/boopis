/* R1 and R2 (PLAN §6, ledger L-code-1, L-code-2): only transform and opacity animate, and every duration and curve is a token.
   Today's hits are red.json's list (scan.ts): a new hit fails, and so does a fixed one until the list is lowered. */
import { describe, expect, it } from 'vitest';
import { APP_CSS, APP_TS, TOKEN_CSS, ast, parseCss, initOf, isNotMotion, isRef, kid, kids, lineAt, nameOf, propOf, read, redList, sheet, splitTop,
  subjects, transitioned, walk } from './scan';
import type { Hit, Node, Sheet } from './scan';

const COMPOSITOR = new Set(['transform', 'translate', 'scale', 'rotate', 'opacity']);
/* these switch at one moment and never interpolate, so they are not motion; nor is an item whose duration is 0 (scan.ts) */
const SWITCHES = new Set(['visibility', 'display', 'content-visibility', 'overlay']);
/* where filter may animate: a small leaf, by selector or keyframes name (none yet: the dictation words' blur goes with L-scroll-6) */
const FILTER_LEAVES: Record<string, string> = {};
const NOT_ANIMATED = new Set(['offset', 'easing', 'composite', 'animation-timing-function', 'animation-composition']);

/* a custom property passes only if every CSS property its var() is written into passes (transform, opacity, a switch, or another
   custom property that passes), so one that ends in width or left counts like width, and one never read counts (fail closed) */
const USES = new Map<string, Set<string>>();
for (const p of APP_CSS) for (const r of [...sheet(p).rules, ...sheet(p).keyframes]) for (const d of r.decls) {
  for (const m of d.value.matchAll(/var\(\s*(--[\w-]+)/g)) { const k = m[1] ?? ''; USES.set(k, (USES.get(k) ?? new Set()).add(d.prop)); }
}
function customOk(name: string, leaf: string, seen = new Set<string>()): boolean {
  if (seen.has(name)) return true;
  seen.add(name);
  const uses = USES.get(name);
  return !!uses && [...uses].every((u) => propOk(u, leaf, seen));
}
function propOk(prop: string, leaf: string, seen = new Set<string>()): boolean {
  const p = prop.replace(/^-webkit-/, '');
  if (COMPOSITOR.has(p) || SWITCHES.has(p) || NOT_ANIMATED.has(p)) return true;
  if (p === 'filter') return leaf in FILTER_LEAVES;
  return p.startsWith('--') ? customOk(p, leaf, seen) : false;
}

/* the named exception (owner Q-7, 4 Dec, "maintain today"; L-code-21): a kit control's hover, press or focus colour fades over the kit's
   100 or 120 ms (DESIGN-SYSTEM rule 11). It repaints a small box and moves nothing; any other property or time still fails */
const PAINT = new Set(['background-color', 'color', 'box-shadow']);
const PAINT_TIME = /^var\(--dur-(out|1)\)$/;
function paintFade(file: string, item: string): boolean {
  const toks = splitTop(item, ' ');
  return file.startsWith('src/components/v7/') && PAINT.has(toks[0] ?? '') && PAINT_TIME.test(toks[1] ?? '');
}

/* a rule with only transition-duration animates `all`, unless another rule on the same class names the properties */
const LISTED = new Set<string>();
for (const p of APP_CSS) for (const r of sheet(p).rules) if (r.decls.some((d) => /^transition(-property)?$/.test(d.prop))) {
  for (const keys of subjects(r.selector)) for (const k of keys) LISTED.add(k);
}
const durationOnly = (selector: string): boolean => subjects(selector).some((keys) => !keys.some((k) => LISTED.has(k)));

function cssR1(file: string, s: Sheet): Hit[] {
  const hits: Hit[] = [];
  for (const r of s.rules) {
    if (isNotMotion(r.selector)) continue;
    const names = r.decls.map((d) => d.prop), sel = r.selector.slice(0, 60);
    const bare = !names.includes('transition') && !names.includes('transition-property') && durationOnly(r.selector);
    for (const d of r.decls) {
      const items = d.prop === 'transition' ? splitTop(d.value, ',').filter((i) => !paintFade(file, i)).join(', ') : '';
      const props = d.prop === 'transition' ? transitioned(items) : d.prop === 'transition-property' ? splitTop(d.value, ',') :
        d.prop === 'transition-duration' && bare ? ['all'] : [];
      for (const p of props) if (!propOk(p, r.selector)) hits.push({ file, line: d.line, what: sel + ' transitions ' + p });
    }
  }
  for (const k of s.keyframes) for (const d of k.decls) {
    if (!propOk(d.prop, k.name)) hits.push({ file, line: d.line, what: '@keyframes ' + k.name + ' animates ' + d.prop });
  }
  return hits;
}

function r1Hits(): Hit[] {
  const hits: Hit[] = APP_CSS.flatMap((f) => cssR1(f, sheet(f)));
  for (const file of APP_TS) {
    const src = read(file);
    for (const c of animateCalls(file)) for (const p of keyframeProps(file, c.keyframes)) {
      if (!propOk(p, '')) hits.push({ file, line: lineAt(src, c.call.start), what: 'animate() keyframes move ' + p });
    }
    for (const v of styleValues(file)) {
      const props = v.prop === 'transition' ? transitioned(v.value) : v.prop === 'transition-property' ? splitTop(v.value, ',') : [];
      for (const p of props) if (!propOk(p, '')) hits.push({ file, line: lineAt(src, v.at), what: 'style ' + v.prop + ' moves ' + p });
    }
  }
  return hits;
}

/* `el.animate(keyframes, options)`, and the cards' wrapper `animate(el, keyframes, options)` */
interface Call { call: Node; keyframes: Node | null; options: Node | null }
function animateCalls(file: string): Call[] {
  const out: Call[] = [];
  walk(ast(file), (n) => {
    if (n.type !== 'CallExpression') return;
    const callee = kid(n, 'callee'), args = kids(n, 'arguments');
    if (propOf(callee) === 'animate') out.push({ call: n, keyframes: args[0] ?? null, options: args[1] ?? null });
    else if (callee?.type === 'Identifier' && nameOf(callee) === 'animate') {
      out.push({ call: n, keyframes: args[1] ?? null, options: args[2] ?? null });
    }
  });
  return out;
}
/* the keys of a keyframe list or a property-indexed keyframe object, held in place or in a same-file const */
function keyframeProps(file: string, at: Node | null): string[] {
  const kf = initOf(file, at);
  const objs = kf?.type === 'ArrayExpression' ? kids(kf, 'elements') : kf?.type === 'ObjectExpression' ? [kf] : [];
  const keys = objs.filter((o) => o.type === 'ObjectExpression').flatMap((o) => kids(o, 'properties').map((p) => nameOf(kid(p, 'key'))));
  return [...new Set(keys.filter(Boolean).map(kebab))];
}
const kebab = (k: string): string => (k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()));

/* CSS motion written from TS is still CSS motion: `prop: value` text in a string (cssText, a style attribute),
   `style.transitionDuration = …` and `style.setProperty('transition', …)`, each with the string pieces of its value */
const STYLE_PROP = /^(transition|animation)([A-Z]\w*)?$/;
function styleValues(file: string): Array<{ prop: string; value: string; at: number }> {
  const out: Array<{ prop: string; value: string; at: number }> = [];
  const textOf = (n: Node | null): string => strings(initOf(file, n)).map((s) => s.text).join(' ');
  for (const s of strings(ast(file))) for (const m of s.text.matchAll(/\b((?:transition|animation)(?:-[a-z-]+)?)\s*:([^;"']*)/g)) {
    out.push({ prop: m[1] ?? '', value: m[2] ?? '', at: s.at });
  }
  walk(ast(file), (n) => {
    if (n.type === 'AssignmentExpression' && STYLE_PROP.test(propOf(kid(n, 'left')))) {
      out.push({ prop: kebab(propOf(kid(n, 'left'))), value: textOf(kid(n, 'right')), at: n.start });
    }
    if (n.type === 'CallExpression' && propOf(kid(n, 'callee')) === 'setProperty') {
      const [name, value] = kids(n, 'arguments');
      const prop = nameOf(name ?? null);
      if (/^(transition|animation)/.test(prop)) out.push({ prop, value: textOf(value ?? null), at: n.start });
    }
  });
  return out;
}

/* R2: a non-zero ms or s, a curve function or an easing keyword outside the token sheets, in CSS, animate() options or a style
   string; and the v6 `--ease` anywhere in v7 code. `linear` is allowed: a spin or a hold is linear by nature, not a curve choice. */
const LIT_TIME = /(?:^|[\s,(*/+-])(\d*\.?\d+)(ms|s)\b/g;
const CURVE = /\b(cubic-bezier|steps|linear)\(/g;
const EASE_WORD = /^(ease|ease-in|ease-out|ease-in-out)$/;
const V6_EASE = /var\(\s*--ease\s*[,)]/g;
function literalsIn(value: string, words = true): string[] {
  const out: string[] = [];
  for (const m of value.matchAll(LIT_TIME)) if (parseFloat(m[1] ?? '0') !== 0) out.push((m[1] ?? '') + (m[2] ?? ''));
  for (const m of value.matchAll(CURVE)) out.push((m[1] ?? '') + '(');
  if (words) for (const item of splitTop(value, ',')) for (const t of splitTop(item, ' ')) if (EASE_WORD.test(t)) out.push(t);
  return out;
}
const isMotionProp = (p: string): boolean => /^(-webkit-)?(transition|animation)(-|$)/.test(p);

function r2Hits(): Hit[] {
  const hits: Hit[] = [];
  for (const file of APP_CSS) {
    if (TOKEN_CSS.has(file)) continue;
    const s = sheet(file);
    const decls = [...s.rules.filter((r) => !isNotMotion(r.selector)).flatMap((r) => r.decls), ...s.keyframes.flatMap((k) => k.decls)];
    for (const d of decls) {
      const lits = isMotionProp(d.prop) ? literalsIn(d.value) : d.prop.startsWith('--') ? literalsIn(d.value, false) : [];
      for (const lit of lits) hits.push({ file, line: d.line, what: d.prop + ': literal ' + lit });
      for (const _ of d.value.matchAll(V6_EASE)) hits.push({ file, line: d.line, what: d.prop + ': v6 --ease' });
    }
  }
  for (const file of APP_TS) {
    const src = read(file), hit = (at: number, what: string): void => { hits.push({ file, line: lineAt(src, at), what }); };
    for (const c of animateCalls(file)) {
      const o = initOf(file, c.options), opts = o?.type === 'ObjectExpression' ? kids(o, 'properties') : [];
      for (const p of opts) {
        const k = nameOf(kid(p, 'key')), v = kid(p, 'value');
        if (!v) continue;
        if (/^(duration|delay|endDelay)$/.test(k)) for (const n of numbers(file, v)) hit(n.at, 'animate() ' + k + ' literal ' + n.value);
        if (k === 'easing') for (const s of strings(v)) for (const lit of literalsIn(s.text)) hit(s.at, 'animate() easing literal ' + lit);
      }
    }
    for (const v of styleValues(file)) for (const lit of literalsIn(v.value)) hit(v.at, 'style ' + v.prop + ' literal ' + lit);
    for (const s of strings(ast(file), false)) if (s.text === '--ease' || /var\(\s*--ease\s*[,)]/.test(s.text)) hit(s.at, 'v6 --ease');
  }
  return hits;
}
/* a token read names its token first (tokenMs('--dur-2', 200)); its fallback, an argument or the right of `||` or `??`, is only for a
   missing sheet, so it is skipped */
const readsToken = (n: Node): boolean => n.type === 'CallExpression' && /^--/.test(nameOf(kids(n, 'arguments')[0] ?? null));
const isTokenRead = (n: Node): boolean => {
  if (readsToken(n)) return true;
  if (n.type !== 'LogicalExpression' || !/^(\|\||\?\?)$/.test(String(n['operator']))) return false;
  let found = false;
  walk(kid(n, 'left') as Node, (x) => { if (readsToken(x)) found = true; });
  return found;
};
/* non-zero numbers in an expression, and in a same-file const a name in it holds, since a const is a literal one step away */
function numbers(file: string, expr: Node): Array<{ at: number; value: string }> {
  const out: Array<{ at: number; value: string }> = [];
  walk(expr, (n, parent, key) => {
    if (isTokenRead(n)) return false;
    if (n.type === 'Literal' && typeof n['value'] === 'number' && n['value'] !== 0) out.push({ at: n.start, value: String(n['value']) });
    if (n.type === 'Identifier' && isRef(parent, key)) {
      const init = initOf(file, n);
      if (init?.type === 'Literal' && typeof init['value'] === 'number' && init['value'] !== 0) {
        out.push({ at: n.start, value: nameOf(n) + ' = ' + String(init['value']) });
      }
    }
  });
  return out;
}
function strings(root: Node | null, skipTokenReads = true): Array<{ text: string; at: number }> {
  const out: Array<{ text: string; at: number }> = [];
  if (root) walk(root, (n) => {
    if (skipTokenReads && isTokenRead(n)) return false;
    if (n.type === 'Literal' && typeof n['value'] === 'string') out.push({ text: n['value'], at: n.start });
    else if (n.type === 'TemplateElement') {
      out.push({ text: (n['value'] as { cooked?: string | null } | undefined)?.cooked ?? '', at: n.start });
    }
  });
  return out;
}

describe('motion guards (R1, R2)', () => {
  it('reads the app (a sanity check on the walk)', () => {
    expect(APP_CSS.length).toBeGreaterThan(60);
    expect(transitioned('opacity var(--dur-2) var(--ease-out), visibility 0s linear var(--dur-2), width 0s, var(--dur-1)'))
      .toEqual(['opacity', 'all']);
    expect(literalsIn('opacity 200ms cubic-bezier(.2,.8,.2,1), transform var(--dur-1) 0s ease-out, x 1s linear'))
      .toEqual(['200ms', '1s', 'cubic-bezier(', 'ease-out']);
  });
  it('R1 allows a kit control\'s colour fade over 100 or 120 ms, and nothing else (fixtures)', () => {
    const r1 = (css: string, file = 'src/components/v7/x/x.css'): string[] => cssR1(file, parseCss(css)).map((h) => h.what.split(' transitions ')[1] ?? '');
    expect(r1('.a { transition: background-color var(--dur-1) var(--ease-out), color var(--dur-out) var(--ease-out), box-shadow var(--dur-1); }')).toEqual([]);
    expect(r1('.a { transition: width var(--dur-1) var(--ease-out); }')).toEqual(['width']);
    expect(r1('.a { transition: background-color var(--dur-2) var(--ease-out); }')).toEqual(['background-color']);
    expect(r1('.a { transition: background-color var(--dur-1); }', 'src/modules/x.css')).toEqual(['background-color']);
  });
  it('R1: only transform and opacity animate', () => { expect(redList('R1', r1Hits())).toEqual({ unexpected: [], stale: [] }); });
  it('R2: durations and curves are tokens', () => { expect(redList('R2', r2Hits())).toEqual({ unexpected: [], stale: [] }); });
});
