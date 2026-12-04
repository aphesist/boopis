/* R1 and R2 (PLAN §6, ledger L-code-1, L-code-2): only transform and opacity animate, and every duration and curve is a token.
   Today's hits are red.json's list (scan.ts): a new hit fails, and so does a fixed one until the list is lowered. */
import { describe, expect, it } from 'vitest';
import { APP_CSS, APP_TS, TOKEN_CSS, ast, kid, kids, lineAt, nameOf, propOf, read, redList, sheet, splitTop, transitioned, walk } from './scan';
import type { Hit, Node } from './scan';

const COMPOSITOR = new Set(['transform', 'translate', 'scale', 'rotate', 'opacity']);
/* these switch at one moment and never interpolate, so they are not motion; nor is an item whose duration is 0 (scan.ts) */
const SWITCHES = new Set(['visibility', 'display', 'content-visibility', 'overlay']);
/* where filter may animate: a small leaf, by selector or keyframes name (none yet: the dictation words' blur goes with L-scroll-6) */
const FILTER_LEAVES: Record<string, string> = {};
const NOT_ANIMATED = new Set(['offset', 'easing', 'composite', 'animation-timing-function', 'animation-composition']);

/* a transitioned custom property counts unless every var() of it feeds transform or opacity: a registered length that ends in
   width or left moves layout like width; one never read in the CSS counts too (fail closed) */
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

function r1Hits(): Hit[] {
  const hits: Hit[] = [];
  for (const file of APP_CSS) {
    const s = sheet(file);
    for (const r of s.rules) for (const d of r.decls) {
      const props = d.prop === 'transition' ? transitioned(d.value) : d.prop === 'transition-property' ? splitTop(d.value, ',') : [];
      for (const p of props) if (!propOk(p, r.selector)) hits.push({ file, line: d.line, what: r.selector.slice(0, 60) + ' transitions ' + p });
    }
    for (const k of s.keyframes) for (const d of k.decls) if (!propOk(d.prop, k.name)) hits.push({ file, line: d.line, what: '@keyframes ' + k.name + ' animates ' + d.prop });
  }
  for (const file of APP_TS) for (const c of animateCalls(file)) {
    for (const p of keyframeProps(file, c.keyframes)) if (!propOk(p, '')) hits.push({ file, line: lineAt(read(file), c.call.start), what: 'animate() keyframes move ' + p });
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
    else if (callee?.type === 'Identifier' && nameOf(callee) === 'animate') out.push({ call: n, keyframes: args[1] ?? null, options: args[2] ?? null });
  });
  return out;
}
/* the keys of a keyframe list or a property-indexed keyframe object; a name declared in the same file is followed once */
function keyframeProps(file: string, kf: Node | null): string[] {
  if (kf?.type === 'Identifier') {
    let init: Node | null = null;
    walk(ast(file), (n) => { if (n.type === 'VariableDeclarator' && nameOf(kid(n, 'id')) === nameOf(kf)) init = kid(n, 'init'); });
    kf = init;
  }
  const objs = kf?.type === 'ArrayExpression' ? kids(kf, 'elements') : kf?.type === 'ObjectExpression' ? [kf] : [];
  const keys = objs.filter((o) => o.type === 'ObjectExpression').flatMap((o) => kids(o, 'properties').map((p) => nameOf(kid(p, 'key'))));
  return [...new Set(keys.filter(Boolean).map((k) => (k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()))))];
}

/* R2: a non-zero ms or s, or cubic-bezier(, steps( or linear(, outside the token sheets, in a transition, an animation, a custom
   property, a keyframe, an animate() option or a style string; and the v6 `--ease` anywhere in v7 code */
const LIT_TIME = /(?:^|[\s,(*/+-])(\d*\.?\d+)(ms|s)\b/g;
const CURVE = /\b(cubic-bezier|steps|linear)\(/g;
const V6_EASE = /var\(\s*--ease\s*[,)]/g;
function literalsIn(value: string): string[] {
  const out: string[] = [];
  for (const m of value.matchAll(LIT_TIME)) if (parseFloat(m[1] ?? '0') !== 0) out.push((m[1] ?? '') + (m[2] ?? ''));
  for (const m of value.matchAll(CURVE)) out.push((m[1] ?? '') + '(');
  return out;
}
const isMotionProp = (p: string): boolean => /^(-webkit-)?(transition|animation)(-|$)/.test(p);

function r2Hits(): Hit[] {
  const hits: Hit[] = [];
  for (const file of APP_CSS) {
    if (TOKEN_CSS.has(file)) continue;
    const s = sheet(file);
    for (const d of [...s.rules.flatMap((r) => r.decls), ...s.keyframes.flatMap((k) => k.decls)]) {
      if (isMotionProp(d.prop) || d.prop.startsWith('--')) for (const lit of literalsIn(d.value)) hits.push({ file, line: d.line, what: d.prop + ': literal ' + lit });
      for (const _ of d.value.matchAll(V6_EASE)) hits.push({ file, line: d.line, what: d.prop + ': v6 --ease' });
    }
  }
  for (const file of APP_TS) {
    const src = read(file);
    for (const c of animateCalls(file)) {
      const opts = c.options?.type === 'ObjectExpression' ? kids(c.options, 'properties') : [];
      for (const p of opts) {
        const k = nameOf(kid(p, 'key')), v = kid(p, 'value');
        if (!v) continue;
        if (/^(duration|delay|endDelay)$/.test(k)) for (const n of numbers(v)) hits.push({ file, line: lineAt(src, n.start), what: 'animate() ' + k + ' literal ' + String(n['value']) });
        if (k === 'easing') for (const s of strings(v)) for (const lit of literalsIn(s.text)) hits.push({ file, line: lineAt(src, s.at), what: 'animate() easing literal ' + lit });
      }
    }
    for (const s of strings(ast(file))) {
      if (s.text === '--ease' || /var\(\s*--ease\s*[,)]/.test(s.text)) hits.push({ file, line: lineAt(src, s.at), what: 'v6 --ease' });
      for (const m of s.text.matchAll(/\b(?:transition|animation)(?:-[a-z-]+)?\s*:([^;]*)/g)) for (const lit of literalsIn(m[1] ?? '')) hits.push({ file, line: lineAt(src, s.at), what: 'style string literal ' + lit });
    }
  }
  return hits;
}
/* numeric literals in an expression, skipping a token read (a call whose first argument names a token, e.g. tokenMs('--dur-2', 200)) */
const isTokenRead = (n: Node): boolean => n.type === 'CallExpression' && /^--/.test(nameOf(kids(n, 'arguments')[0] ?? null));
function numbers(expr: Node): Node[] {
  const out: Node[] = [];
  walk(expr, (n) => { if (isTokenRead(n)) return false; if (n.type === 'Literal' && typeof n['value'] === 'number' && n['value'] !== 0) out.push(n); });
  return out;
}
function strings(root: Node): Array<{ text: string; at: number }> {
  const out: Array<{ text: string; at: number }> = [];
  walk(root, (n) => {
    if (n.type === 'Literal' && typeof n['value'] === 'string') out.push({ text: n['value'], at: n.start });
    else if (n.type === 'TemplateElement') out.push({ text: (n['value'] as { cooked?: string | null } | undefined)?.cooked ?? '', at: n.start });
  });
  return out;
}

describe('motion guards (R1, R2)', () => {
  it('reads the app (a sanity check on the walk)', () => {
    expect(APP_CSS.length).toBeGreaterThan(60);
    expect(transitioned('opacity var(--dur-2) var(--ease-out), visibility 0s linear var(--dur-2), width 0s')).toEqual(['opacity']);
    expect(literalsIn('opacity 200ms cubic-bezier(.2,.8,.2,1), transform var(--dur-1) 0s')).toEqual(['200ms', 'cubic-bezier(']);
  });
  it('R1: only transform and opacity animate', () => { expect(redList('R1', r1Hits())).toEqual({ unexpected: [], stale: [] }); });
  it('R2: durations and curves are tokens', () => { expect(redList('R2', r2Hits())).toEqual({ unexpected: [], stale: [] }); });
});
