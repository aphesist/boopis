/* The shared half of the static guards (PLAN §6 R1, R2, R5, R6, R7) and of kit.guard: one walk, one CSS reader, one TS parser.
   red.json holds today's hits per file, so a new hit fails and so does a fixed one until the list is lowered. */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseSync } from 'vite';

export const ROOT = join(__dirname, '..', '..');
const walkDir = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walkDir(p) : [p]; });
export const rel = (p: string): string => relative(ROOT, p).split('\\').join('/');
export const ALL = walkDir(join(ROOT, 'src')).map(rel);
const cache = new Map<string, string>();
export const read = (p: string): string => {
  let s = cache.get(p);
  if (s === undefined) { s = readFileSync(join(ROOT, p), 'utf8'); cache.set(p, s); }
  return s;
};

/* tests, stories, the lab, vendored code, generated bindings and these guards never ship, so their motion is not the app's */
const notApp = (p: string): boolean =>
  /\.(test|stories)\.ts$/.test(p) || /^src\/(lab|vendor|guards|test)\//.test(p) || p === 'src/host/bindings.ts';
export const APP_TS = ALL.filter((p) => p.endsWith('.ts') && !notApp(p));
export const APP_CSS = ALL.filter((p) => p.endsWith('.css') && !notApp(p));
/* the token sheets are where durations and curves are defined, so literals there are the point */
export const TOKEN_CSS = new Set(['src/styles/tokens.css', 'src/styles/tokens.v7.css']);
/* rules that use a transition for something that is not motion, for R1 and R2 alike. The autofill hold: a 9999s colour
   transition on :-webkit-autofill keeps WebKit's yellow from ever showing, so nothing moves. */
export const NOT_MOTION: RegExp[] = [/:-webkit-autofill/];
export const isNotMotion = (selector: string): boolean => NOT_MOTION.some((x) => x.test(selector));

export const lineAt = (src: string, at: number): number => {
  let n = 1;
  for (let i = 0; i < at && i < src.length; i++) if (src.charCodeAt(i) === 10) n++;
  return n;
};

/* ---- CSS: rules and keyframes, read with comments blanked so offsets keep their lines ---- */
export interface Decl { prop: string; value: string; line: number }
export interface Rule { selector: string; decls: Decl[]; line: number }
export interface Keyframes { name: string; decls: Decl[]; line: number }
export interface Sheet { rules: Rule[]; keyframes: Keyframes[] }
type Item = { decl: Decl } | { prelude: string; line: number; items: Item[] };

/* strings and brackets are skipped so a `;` in url() or a quoted content does not end a declaration */
function nextStop(s: string, i: number, end: number): number {
  let depth = 0;
  for (; i < end; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { const q = c; i++; while (i < end && s[i] !== q) { if (s[i] === '\\') i++; i++; } continue; }
    if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && (c === ';' || c === '{' || c === '}')) return i;
  }
  return end;
}
function closing(s: string, open: number, end: number): number {
  let depth = 0;
  for (let i = open; i < end; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { const q = c; i++; while (i < end && s[i] !== q) { if (s[i] === '\\') i++; i++; } continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return i;
  }
  return end;
}
function items(s: string, start: number, end: number, line: (at: number) => number): Item[] {
  const out: Item[] = [];
  let i = start;
  while (i < end) {
    const j = nextStop(s, i, end), text = s.slice(i, j).trim(), at = line(i + s.slice(i, j).search(/\S/));
    if (s[j] === '{') {
      const k = closing(s, j, end);
      out.push({ prelude: text, line: at, items: items(s, j + 1, k, line) });
      i = k + 1;
      continue;
    }
    const colon = text.indexOf(':');
    if (text && colon > 0) {
      out.push({ decl: { prop: text.slice(0, colon).trim().toLowerCase(), value: text.slice(colon + 1).trim(), line: at } });
    }
    i = j + 1;
  }
  return out;
}
const declsOf = (xs: Item[]): Decl[] => xs.flatMap((x) => ('decl' in x ? [x.decl] : declsOf(x.items)));
const own = (xs: Item[]): Decl[] => xs.flatMap((x) => ('decl' in x ? [x.decl] : []));
/* a nested rule's selector, roughly: `&` stands for the parent, otherwise it is a descendant */
const nest = (parent: string, child: string): string =>
  (child.includes('&') ? child.split('&').join(':is(' + parent + ')') : ':is(' + parent + ') ' + child);

export function parseCss(src: string): Sheet {
  const s = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const nl: number[] = [];
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) nl.push(i);
  const line = (at: number): number => {
    let lo = 0, hi = nl.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if ((nl[m] ?? 0) < at) lo = m + 1; else hi = m; }
    return lo + 1;
  };
  const sheet: Sheet = { rules: [], keyframes: [] };
  const visit = (xs: Item[], parent: string | null): void => {
    for (const x of xs) {
      if ('decl' in x) continue;
      const p = x.prelude, kf = /^@(?:-webkit-)?keyframes\s+([\w-]+)/.exec(p);
      if (kf) { sheet.keyframes.push({ name: kf[1] ?? '', decls: declsOf(x.items), line: x.line }); continue; }
      if (/^@(media|supports|layer|container|scope|starting-style)\b/.test(p)) {
        if (parent !== null) sheet.rules.push({ selector: parent, decls: own(x.items), line: x.line });
        visit(x.items, parent);
        continue;
      }
      if (p.startsWith('@')) continue;
      const selector = parent === null ? p : nest(parent, p);
      sheet.rules.push({ selector, decls: own(x.items), line: x.line });
      visit(x.items, selector);
    }
  };
  visit(items(s, 0, s.length, line), null);
  return sheet;
}
const sheets = new Map<string, Sheet>();
export const sheet = (p: string): Sheet => { let x = sheets.get(p); if (!x) { x = parseCss(read(p)); sheets.set(p, x); } return x; };

/* brackets are skipped so the commas inside cubic-bezier() or var(--x, y) do not split a transition list */
export function splitTop(v: string, sep: ',' | ' '): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const c of v) {
    if (c === '(') depth++; else if (c === ')') depth--;
    if (depth === 0 && (sep === ' ' ? /\s/.test(c) : c === sep)) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/* the classes of each selector's last compound, with its pseudo-element, since `.a::after` is a different box from `.a` */
export function subjects(selector: string): string[][] {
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

const TIME = /^-?(\d*\.)?\d+(ms|s)$/;
const EASE_WORDS = /^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end|allow-discrete|normal|initial|inherit|unset)$/;
/* an item that names no property animates `all`; one whose duration is a literal 0 only switches, so it is not motion.
   A CSS-wide keyword (`inherit`) takes another rule's list, which that rule is judged by. */
export function transitioned(value: string): string[] {
  const out: string[] = [];
  for (const item of splitTop(value, ',')) {
    const toks = splitTop(item, ' ');
    if (/^(none|inherit|initial|unset|revert|revert-layer)$/.test(item.trim())) continue;
    const prop = toks.find((t) => !TIME.test(t) && !EASE_WORDS.test(t) && !t.includes('(')) ?? 'all';
    if (prop === 'none') continue;
    const timing = toks.find((t) => TIME.test(t) || /^(var|calc)\(/.test(t));
    if (timing && TIME.test(timing) && parseFloat(timing) === 0) continue;
    out.push(prop.toLowerCase());
  }
  return out;
}

/* ---- TS: oxc's ESTree, from the vite already installed (TypeScript 7 has no JS parser API) ---- */
export interface Node { type: string; start: number; end: number; [k: string]: unknown }
export const isNode = (x: unknown): x is Node => typeof x === 'object' && x !== null && typeof (x as Node).type === 'string';
export const kid = (n: Node, k: string): Node | null => { const v = n[k]; return isNode(v) ? v : null; };
export const kids = (n: Node, k: string): Node[] => { const v = n[k]; return Array.isArray(v) ? v.filter(isNode) : []; };
export const nameOf = (n: Node | null): string =>
  (n && n.type === 'Identifier' ? String(n['name']) : n && n.type === 'Literal' && typeof n['value'] === 'string' ? n['value'] : '');
/* the property a member expression names, when it is written as `.name` or `['name']` */
export const propOf = (n: Node | null): string => {
  if (n?.type !== 'MemberExpression') return '';
  const p = kid(n, 'property');
  return n['computed'] ? (p?.type === 'Literal' ? nameOf(p) : '') : nameOf(p);
};
export const isFn = (n: Node | null): boolean => !!n && /^(ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(n.type);

const asts = new Map<string, Node>();
export function ast(p: string): Node {
  let a = asts.get(p);
  if (!a) { a = parseSync(p, read(p), { lang: 'ts' }).program as unknown as Node; asts.set(p, a); }
  return a;
}
/* depth-first; `visit` gets the node, its parent, the key it hangs from and the ancestors, and returns false to skip the subtree */
export type Visit = (n: Node, parent: Node | null, key: string, up: readonly Node[]) => boolean | void;
export function walk(root: Node, visit: Visit): void {
  const up: Node[] = [];
  const go = (n: Node, parent: Node | null, key: string): void => {
    if (visit(n, parent, key, up) === false) return;
    up.push(n);
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (Array.isArray(v)) { for (const c of v) if (isNode(c)) go(c, n, k); } else if (isNode(v)) go(v, n, k);
    }
    up.pop();
  };
  go(root, null, '');
}
/* an identifier that names something, not a `.prop` or an object key */
export const isRef = (parent: Node | null, key: string): boolean => !(parent && (
  (parent.type === 'MemberExpression' && key === 'property' && !parent['computed']) ||
  (parent.type === 'Property' && key === 'key' && !parent['computed']) ||
  (/^(MethodDefinition|PropertyDefinition)$/.test(parent.type) && key === 'key')));
/* the initialiser of a same-file `const name = …`, so a value held in a variable is judged like one written in place */
export function initOf(file: string, n: Node | null): Node | null {
  if (n?.type !== 'Identifier') return n;
  let init: Node | null = null;
  walk(ast(file), (x) => { if (x.type === 'VariableDeclarator' && nameOf(kid(x, 'id')) === nameOf(n)) init = kid(x, 'init'); });
  return init;
}

/* ---- the red list ---- */
export interface Hit { file: string; line: number; what: string }
type Red = Record<string, Record<string, [number, string]>>;
const RED_PATH = join(ROOT, 'src', 'guards', 'red.json');
const loadRed = (): Red => JSON.parse(readFileSync(RED_PATH, 'utf8')) as Red;
/* one entry per line, as the file is committed, so a shrink shows in a diff as only the lines that changed */
const format = (red: Red): string => '{\n' + Object.entries(red).map(([r, fs]) => '  ' + JSON.stringify(r) + ': {' +
  Object.entries(fs).map(([f, [n, why]]) => '\n    ' + JSON.stringify(f) + ': [' + String(n) + ', ' + JSON.stringify(why) + ']').join(',') +
  '\n  }').join(',\n') + '\n}\n';

/* scripts/check-structure.mjs has its own compare: it runs in CI with plain node, before any install, so it cannot import this.
   GUARD_WRITE=shrink lowers counts and drops fixed files; GUARD_WRITE=init writes today's state (once, at the start). */
export function redList(rule: string, hits: readonly Hit[]): { unexpected: string[]; stale: string[] } {
  const red = loadRed(), listed = red[rule] ?? {}, by = new Map<string, Hit[]>();
  for (const h of hits) by.set(h.file, [...(by.get(h.file) ?? []), h]);
  const unexpected: string[] = [], stale: string[] = [];
  for (const [f, hs] of by) {
    const n = listed[f]?.[0] ?? 0;
    const where = hs.map((h) => String(h.line) + ' ' + h.what).join('; ');
    if (hs.length > n) unexpected.push(f + ': ' + String(hs.length) + ' > ' + String(n) + ' listed; ' + where);
  }
  for (const [f, [n]] of Object.entries(listed)) {
    const got = by.get(f)?.length ?? 0;
    if (got < n) stale.push(f + ': ' + String(got) + ' < ' + String(n) + ' listed (lower it)');
  }
  const mode = process.env['GUARD_WRITE'];
  if (mode === 'init' || (mode === 'shrink' && !unexpected.length)) {
    const next: Record<string, [number, string]> = {};
    for (const f of [...by.keys()].sort()) {
      const n = by.get(f)?.length ?? 0;
      next[f] = [mode === 'init' ? n : Math.min(n, listed[f]?.[0] ?? 0), listed[f]?.[1] ?? ''];
    }
    red[rule] = next;
    writeFileSync(RED_PATH, format(red));
    return { unexpected: [], stale: [] };
  }
  return { unexpected, stale };
}
