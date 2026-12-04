/* R6 and R7 (PLAN §6, ledger L-code-4, L-code-5), read from the TS syntax tree; today's hits are red.json's list (scan.ts).
   A builder writes into a node it holds fresh: one its function made (createElement, cloneNode, attachShadow, el()) or a <template>. */
import { describe, expect, it } from 'vitest';
import { APP_TS, ast, isFn, isRef, kid, kids, lineAt, nameOf, propOf, read, redList, walk } from './scan';
import type { Hit, Node } from './scan';

/* R6: a handler is followed into the same file's functions it names or calls (and `x.m()` to a class method), rAF and timers too:
   a deferred read still lands in a frame. A read handed to the layout scheduler (core/frame.ts `read`) is the one exempt. */
const EVENTS = new Set(['transitionend', 'transitioncancel', 'animationend', 'animationcancel', 'scroll', 'scrollend', 'resize', 'finish']);
const ON_PROPS = new Set(['onscroll', 'onscrollend', 'onresize', 'ontransitionend', 'onanimationend', 'onfinish']);
const OBSERVERS = new Set(['ResizeObserver', 'IntersectionObserver', 'MutationObserver']);
const CALL_READS = new Set(['getBoundingClientRect', 'getClientRects', 'getComputedStyle']);
const PROP_READS = new Set(['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft', 'offsetParent',
  'clientWidth', 'clientHeight', 'clientTop', 'clientLeft', 'scrollWidth', 'scrollHeight', 'scrollTop', 'scrollLeft']);

/* an event name: a literal, a const, or the variable of a `for (const t of ['a', 'b'])` */
function eventNames(arg: Node | null, up: readonly Node[], root: Node): string[] {
  if (!arg) return [];
  if (arg.type === 'Literal') return [nameOf(arg)];
  if (arg.type !== 'Identifier') return [];
  const name = nameOf(arg);
  for (const a of up) if (a.type === 'ForOfStatement') {
    const left = kid(a, 'left'), right = kid(a, 'right');
    const id = left?.type === 'VariableDeclaration' ? kid(kids(left, 'declarations')[0] ?? left, 'id') : left;
    if (nameOf(id) === name && right?.type === 'ArrayExpression') return kids(right, 'elements').map(nameOf);
  }
  let out: string[] = [];
  walk(root, (n) => {
    if (n.type === 'VariableDeclarator' && nameOf(kid(n, 'id')) === name && kid(n, 'init')?.type === 'Literal') out = [nameOf(kid(n, 'init'))];
  });
  return out;
}

/* the functions a file declares, by name: declarations and `const f = () => …`; and its class methods, reached as `x.name()` */
function functionsOf(root: Node): { fns: Map<string, Node[]>; methods: Map<string, Node[]> } {
  const fns = new Map<string, Node[]>(), methods = new Map<string, Node[]>();
  const add = (m: Map<string, Node[]>, k: string, f: Node | null): void => { if (k && f && isFn(f)) m.set(k, [...(m.get(k) ?? []), f]); };
  walk(root, (n) => {
    if (n.type === 'FunctionDeclaration') add(fns, nameOf(kid(n, 'id')), n);
    else if (n.type === 'VariableDeclarator') add(fns, nameOf(kid(n, 'id')), kid(n, 'init'));
    else if (n.type === 'MethodDefinition' || n.type === 'PropertyDefinition') add(methods, nameOf(kid(n, 'key')), kid(n, 'value'));
  });
  return { fns, methods };
}
/* the layout read a node makes, if any; a plain `=` to scrollTop is a write, `+=` reads first */
function readOf(n: Node, parent: Node | null, key: string): string {
  if (n.type === 'CallExpression') {
    const c = kid(n, 'callee'), name = c?.type === 'Identifier' ? nameOf(c) : propOf(c);
    return CALL_READS.has(name) ? name + '()' : '';
  }
  const written = parent?.type === 'AssignmentExpression' && key === 'left' && parent['operator'] === '=';
  return n.type === 'MemberExpression' && PROP_READS.has(propOf(n)) && !written ? propOf(n) : '';
}

/* `read(fn)` imported from the scheduler, or `frame.read(fn)`: what it is handed runs in a read pass, never in the handler */
const SCHEDULER = /from '(\.\.?\/)+(core\/)?frame'/;
function scheduled(n: Node, file: string): boolean {
  if (n.type !== 'CallExpression') return false;
  const c = kid(n, 'callee');
  if (c?.type === 'Identifier') return nameOf(c) === 'read' && SCHEDULER.test(read(file));
  return propOf(c) === 'read' && nameOf(kid(c as Node, 'object')) === 'frame';
}

function r6Hits(): Hit[] {
  const hits: Hit[] = [];
  for (const file of APP_TS) {
    const root = ast(file), src = read(file), { fns, methods } = functionsOf(root);
    const handlers: Array<{ fn: Node; kind: string }> = [];
    const resolve = (n: Node | null, kind: string): void => {
      if (!n) return;
      const named = isFn(n) ? [n] : n.type === 'Identifier' ? fns.get(nameOf(n)) :
        n.type === 'MemberExpression' && kid(n, 'object')?.type === 'ThisExpression' ? methods.get(propOf(n)) : [];
      for (const fn of named ?? []) handlers.push({ fn, kind });
    };
    walk(root, (n, _p, _k, up) => {
      if (n.type === 'CallExpression') {
        const callee = kid(n, 'callee'), args = kids(n, 'arguments');
        if (propOf(callee) === 'addEventListener' || (callee?.type === 'Identifier' && nameOf(callee) === 'addEventListener')) {
          const ev = eventNames(args[0] ?? null, up, root).filter((e) => EVENTS.has(e));
          if (ev.length) resolve(args[1] ?? null, ev.join('/'));
        }
        if (propOf(callee) === 'then' && propOf(kid(callee as Node, 'object')) === 'finished') resolve(args[0] ?? null, 'finished');
      } else if (n.type === 'NewExpression' && OBSERVERS.has(nameOf(kid(n, 'callee')))) {
        resolve(kids(n, 'arguments')[0] ?? null, nameOf(kid(n, 'callee')));
      } else if (n.type === 'AssignmentExpression' && ON_PROPS.has(propOf(kid(n, 'left')))) resolve(kid(n, 'right'), propOf(kid(n, 'left')));
    });
    const seenRead = new Set<number>();
    for (const h of handlers) {
      const visited = new Set<Node>();
      const scan = (fn: Node): void => {
        if (visited.has(fn)) return;
        visited.add(fn);
        walk(fn, (n, parent, key) => {
          if (scheduled(n, file)) return false;
          const r = readOf(n, parent, key);
          if (r && !seenRead.has(n.start)) {
            seenRead.add(n.start);
            hits.push({ file, line: lineAt(src, n.start), what: h.kind + ' handler reads ' + r });
          }
          if (n.type === 'Identifier' && isRef(parent, key) && n !== fn) for (const f of fns.get(nameOf(n)) ?? []) if (f !== fn) scan(f);
          if (n.type === 'CallExpression') for (const f of methods.get(propOf(kid(n, 'callee'))) ?? []) scan(f);
        });
      };
      scan(h.fn);
    }
  }
  return hits;
}

/* R7: innerHTML = or += and insertAdjacentHTML count outside a builder; outerHTML = always counts, since it replaces a mounted node */
const MAKERS = new Set(['createElement', 'createElementNS', 'createDocumentFragment', 'cloneNode', 'attachShadow']);
const makes = (init: Node | null): boolean => {
  let yes = false;
  if (init) walk(init, (n) => {
    if (isFn(n)) return false;
    const c = n.type === 'CallExpression' ? kid(n, 'callee') : null;
    if (c && (MAKERS.has(propOf(c)) || (c.type === 'Identifier' && nameOf(c) === 'el'))) yes = true;
  });
  return yes;
};
const makesTemplate = (init: Node | null): boolean => {
  let yes = false;
  if (init) walk(init, (n) => {
    if (n.type !== 'CallExpression' || propOf(kid(n, 'callee')) !== 'createElement') return;
    if (nameOf(kids(n, 'arguments')[0] ?? null) === 'template') yes = true;
  });
  return yes;
};
/* is `target` a node this function made, or a template made anywhere in the file (a template's content is never mounted) */
function isBuilt(target: Node | null, up: readonly Node[], root: Node): boolean {
  if (target?.type !== 'Identifier') return false;
  const name = nameOf(target), fn = [...up].reverse().find(isFn) ?? root;
  let built = false;
  walk(fn, (n) => {
    if (n.type === 'VariableDeclarator' && nameOf(kid(n, 'id')) === name && makes(kid(n, 'init'))) built = true;
    if (n.type === 'AssignmentExpression' && nameOf(kid(n, 'left')) === name && makes(kid(n, 'right'))) built = true;
  });
  walk(root, (n) => {
    if (n.type === 'VariableDeclarator' && nameOf(kid(n, 'id')) === name && makesTemplate(kid(n, 'init'))) built = true;
  });
  return built;
}

function r7Hits(): Hit[] {
  const hits: Hit[] = [];
  for (const file of APP_TS) {
    const root = ast(file), src = read(file);
    walk(root, (n, _p, _k, up) => {
      let target: Node | null = null, what = '';
      const left = n.type === 'AssignmentExpression' ? kid(n, 'left') : null;
      if (left && /^(innerHTML|outerHTML)$/.test(propOf(left)) && /^\+?=$/.test(String(n['operator']))) {
        what = propOf(left) + ' ' + String(n['operator']);
        if (what.startsWith('outerHTML')) { hits.push({ file, line: lineAt(src, n.start), what }); return; }
        target = kid(left, 'object');
      } else if (n.type === 'CallExpression' && propOf(kid(n, 'callee')) === 'insertAdjacentHTML') {
        what = 'insertAdjacentHTML';
        target = kid(kid(n, 'callee') as Node, 'object');
      }
      if (what && !isBuilt(target, up, root)) {
        hits.push({ file, line: lineAt(src, n.start), what: what + ' on ' + src.slice(target?.start ?? 0, target?.end ?? 0).slice(0, 40) });
      }
    });
  }
  return hits;
}

describe('code guards (R6, R7)', () => {
  it('parses the app (a sanity check on the walk)', () => {
    expect(APP_TS.length).toBeGreaterThan(200);
    expect(ast('src/main.ts').type).toBe('Program');
  });
  it('R6: no layout reads in transition, scroll, resize or observer handlers', () => {
    expect(redList('R6', r6Hits())).toEqual({ unexpected: [], stale: [] });
  });
  it('R7: innerHTML only in builders', () => { expect(redList('R7', r7Hits())).toEqual({ unexpected: [], stale: [] }); });
});
