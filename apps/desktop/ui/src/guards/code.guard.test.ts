import { describe, expect, it } from 'vitest';
import { APP_TS, ast, isFn, isRef, kid, kids, lineAt, nameOf, propOf, read, redList, walk, WHOLE_TREE_MS } from './scan';
import type { Hit, Node } from './scan';
import { parseSync } from 'vite';

const EVENTS = new Set(['transitionend', 'transitioncancel', 'animationend', 'animationcancel', 'scroll', 'scrollend', 'resize', 'finish']);
const ON_PROPS = new Set(['onscroll', 'onscrollend', 'onresize', 'ontransitionend', 'onanimationend', 'onfinish']);
const OBSERVERS = new Set(['ResizeObserver', 'IntersectionObserver', 'MutationObserver']);
const CALL_READS = new Set(['getBoundingClientRect', 'getClientRects', 'getComputedStyle']);
const PROP_READS = new Set(['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft', 'offsetParent',
  'clientWidth', 'clientHeight', 'clientTop', 'clientLeft', 'scrollWidth', 'scrollHeight', 'scrollTop', 'scrollLeft']);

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
function readOf(n: Node, parent: Node | null, key: string): string {
  if (n.type === 'CallExpression') {
    const c = kid(n, 'callee'), name = c?.type === 'Identifier' ? nameOf(c) : propOf(c);
    return CALL_READS.has(name) ? name + '()' : '';
  }
  const written = parent?.type === 'AssignmentExpression' && key === 'left' && parent['operator'] === '=';
  return n.type === 'MemberExpression' && PROP_READS.has(propOf(n)) && !written ? propOf(n) : '';
}

const FRAME_SRC = /(^|\/)core\/frame$/;
function schedulerOf(root: Node, file: string): { local: Map<string, 'read' | 'write'>; spaces: Set<string> } {
  const local = new Map<string, 'read' | 'write'>(), spaces = new Set<string>();
  for (const d of kids(root, 'body')) {
    if (d.type !== 'ImportDeclaration') continue;
    const from = nameOf(kid(d, 'source'));
    if (!FRAME_SRC.test(from) && !(file.startsWith('src/core/') && from === './frame')) continue;
    for (const sp of kids(d, 'specifiers')) {
      const as = nameOf(kid(sp, 'local'));
      if (sp.type === 'ImportNamespaceSpecifier') spaces.add(as);
      else if (sp.type === 'ImportSpecifier') { const im = nameOf(kid(sp, 'imported')); if (im === 'read' || im === 'write') local.set(as, im); }
    }
  }
  return { local, spaces };
}
type Binding = ReturnType<typeof schedulerOf>;
function scheduledAs(n: Node, b: Binding): 'read' | 'write' | '' {
  if (n.type !== 'CallExpression') return '';
  const c = kid(n, 'callee');
  if (c?.type === 'Identifier') return b.local.get(nameOf(c)) ?? '';
  const p = propOf(c);
  return (p === 'read' || p === 'write') && b.spaces.has(nameOf(kid(c as Node, 'object'))) ? p : '';
}

function r6Of(file: string, root: Node, src: string, hits: Hit[]): void {
  const { fns, methods } = functionsOf(root), bind = schedulerOf(root, file);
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
    const scan = (fn: Node): void => { if (visited.has(fn)) return; visited.add(fn); scanNode(fn, fn); };
    const inRead = (fn: Node): void => {
      walk(fn, (n) => {
        if (scheduledAs(n, bind) !== 'write') return;
        for (const a of kids(n, 'arguments')) scanNode(a, null);
        return false;
      });
    };
    function scanNode(top: Node, self: Node | null): void {
      walk(top, (n, parent, key) => {
        if (scheduledAs(n, bind) === 'read') {
          for (const a of kids(n, 'arguments')) {
            if (a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression') inRead(a); else scanNode(a, null);
          }
          return false;
        }
        const r = readOf(n, parent, key);
        if (r && !seenRead.has(n.start)) {
          seenRead.add(n.start);
          hits.push({ file, line: lineAt(src, n.start), what: h.kind + ' handler reads ' + r });
        }
        if (n.type === 'Identifier' && isRef(parent, key) && n !== self) for (const f of fns.get(nameOf(n)) ?? []) if (f !== self) scan(f);
        if (n.type === 'CallExpression') for (const f of methods.get(propOf(kid(n, 'callee'))) ?? []) scan(f);
      });
    }
    scan(h.fn);
  }
}
function r6Hits(): Hit[] {
  const hits: Hit[] = [];
  for (const file of APP_TS) r6Of(file, ast(file), read(file), hits);
  return hits;
}
function r6Fixture(code: string): string[] {
  const hits: Hit[] = [];
  r6Of('src/modules/x/fixture.ts', parseSync('fixture.ts', code, { lang: 'ts' }).program as unknown as Node, code, hits);
  return hits.map((h) => h.what);
}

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

const MOVES = new Set(['flip']), SHOWS = new Set(['presence', 'dipFade', 'fade', 'fadeIn', 'fadeOver']);
function besideOf(file: string, root: Node, src: string): Hit[] {
  const calls: Array<{ at: number; name: string }> = [];
  walk(root, (n) => {
    if (n.type !== 'CallExpression') return;
    const c = kid(n, 'callee'), name = c?.type === 'Identifier' ? nameOf(c) : propOf(c);
    if (MOVES.has(name) || SHOWS.has(name)) calls.push({ at: n.start, name });
  });
  return calls.some((c) => MOVES.has(c.name)) ? calls.filter((c) => SHOWS.has(c.name)).map((c) => ({ file, line: lineAt(src, c.at), what: c.name + '() beside a flip()' })) : [];
}

describe('code guards (R3 with R4, R6, R7)', () => {
  it('what comes or goes beside what moves goes through kit.rearrange, so no two contents share a place', () => {
    const on = (src: string): string[] => besideOf('src/modules/x.ts', parseSync('x.ts', src, { lang: 'ts' }).program as unknown as Node, src).map((h) => h.what);
    expect(on('void kit.flip(rows, () => { list.append(n); kit.presence(n, true); });')).toEqual(['presence() beside a flip()']);
    expect(on('void kit.rearrange(list, () => { list.append(n); }); kit.presence(tip, true);')).toEqual([]);
    const hits = APP_TS.filter((f) => f.startsWith('src/modules/')).flatMap((f) => besideOf(f, ast(f), read(f)));
    expect(redList('R3-R4', hits)).toEqual({ unexpected: [], stale: [] });
  }, WHOLE_TREE_MS);
  it('parses the app (a sanity check on the walk)', () => {
    expect(APP_TS.length).toBeGreaterThan(200);
    expect(ast('src/main.ts').type).toBe('Program');
  });
  it('R6 exempts only a function written in place as the scheduler\'s read argument (fixtures)', () => {
    const on = (body: string, imp = "import { read, write } from '../../core/frame';"): string[] =>
      r6Fixture(imp + "\nconst el = document.body; const make = (x: unknown) => () => x;\nel.addEventListener('scroll', () => { " + body + ' });');
    expect(on('read(() => el.getBoundingClientRect());')).toEqual([]);
    expect(on('read(function () { void el.offsetWidth; });')).toEqual([]);
    expect(on('read(make(el.getBoundingClientRect()));')).toEqual(['scroll handler reads getBoundingClientRect()']);
    expect(on('read(() => write(() => el.offsetHeight));')).toEqual(['scroll handler reads offsetHeight']);
    expect(on('r(() => el.getBoundingClientRect());', "import { read as r } from '../../core/frame';")).toEqual([]);
    expect(on('f.read(() => el.clientWidth);', "import * as f from '../../core/frame';")).toEqual([]);
    expect(on('read(() => el.getBoundingClientRect());', "const read = (f: () => void) => f();")).toEqual(['scroll handler reads getBoundingClientRect()']);
  });
  it('R6: no layout reads in transition, scroll, resize or observer handlers', () => {
    expect(redList('R6', r6Hits())).toEqual({ unexpected: [], stale: [] });
  }, WHOLE_TREE_MS);
  it('R7: innerHTML only in builders', () => { expect(redList('R7', r7Hits())).toEqual({ unexpected: [], stale: [] }); }, WHOLE_TREE_MS);
});
