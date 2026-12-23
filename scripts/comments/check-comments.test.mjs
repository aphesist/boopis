import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { load, python, read, strip } from '../check-comments.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..');
const CHECK = join(HERE, '..', 'check-comments.mjs');

const fileOf = (path, text) => read(path, text, path.endsWith('.py') ? JSON.parse(python(['text'], text).stdout) : undefined);
const found = (path, text) => fileOf(path, text).comments.map((c) => c.text);
const kept = (path, text) => fileOf(path, text).comments.map((c) => c.keep);

describe('it finds comments, and only comments', () => {
  const cases = [
    ['nested block', 'a.rs', 'a /* x /* y */ z */ b // t', ['/* x /* y */ z */', '// t']],
    ['raw string with quotes and slashes', 'a.rs', 'let a = r#"no // "x" /* */"#; // yes', ['// yes']],
    ['raw string, two hashes, one inside', 'a.rs', 'r##"a"# // no"## // yes', ['// yes']],
    ['byte and C strings', 'a.rs', 'br"//"; cr#"//"#; b"//\\""; c"//"; // y', ['// y']],
    ['raw identifier', 'a.rs', 'r#type // y', ['// y']],
    ['identifier ending in r before a string', 'a.rs', 'foo_r"//" // y', ['// y']],
    ['quote and escape characters', 'a.rs', "let q = '\"'; let s = '\\''; let b = b'\\\\'; // y", ['// y']],
    ['slash characters', 'a.rs', "['/', '/'] // y", ['// y']],
    ['lifetimes', 'a.rs', "fn f<'a>(x: &'a str, y: &'static str) -> &'a str {} // y", ['// y']],
    ['loop label', 'a.rs', "'outer: loop { break 'outer; } // y", ['// y']],
    ['a character outside the BMP', 'a.rs', "'\u{1F600}' // y", ['// y']],
    ['unicode escape', 'a.rs', "'\\u{7f}' // y", ['// y']],
    ['string continued on the next line', 'a.rs', '"a \\\n // no" // y', ['// y']],
    ['URL in a string', 'a.rs', '"https://x.y" // y', ['// y']],
    ['inner attribute is no shebang', 'a.rs', '#![allow(x)] // y', ['// y']],
    ['regular expression and template', 'a.ts', 'const r = /\\/\\/ no/, t = `// no ${1 /* y */} // no`; // z', ['/* y */', '// z']],
    ['division is no regular expression', 'a.ts', 'const a = 4 / 2; // y', ['// y']],
    ['shebang of a script', 'a.mjs', '#!/usr/bin/env node\nlet a; // y', ['#!/usr/bin/env node', '// y']],
    ['CSS string and url', 'a.css', 'a{b:url(//x/*y);c:"/* no */"}/* y */', ['/* y */']],
    ['TOML strings', 'a.toml', 'a = "#no" # y\nb = \'#no\'\nc = """\n# no\n"""\n#z', ['# y', '#z']],
    ['shell parameters, quotes, here-document', 'a.sh', '#!/bin/sh\necho $# ${x#a} "a # b" \'#\' a#b # y\ncat <<\'E\' # z\n# no\nE\n# w', ['#!/bin/sh', '# y', '# z', '# w']],
    ['shell case in a substitution', 'a.sh', 'x=$(case a in a) echo ;; esac # y\n) # z', ['# y', '# z']],
    ['shell arithmetic', 'a.sh', 'a=$((16#ff)) # y', ['# y']],
    ['YAML and the script in it', 'a.yml', 'a: "x # no" # y\nb: x#no\nrun: |\n  # e\n  echo "#no"\n# z', ['# y', '# e', '# z']],
    ['YAML step in PowerShell', 'a.yml', 's:\n  - run: |\n      $a = "it`"s" # e\n      <# f #>\n    shell: pwsh\n', ['# e', '<# f #>']],
    ['YAML folded text is text', 'a.yml', 'run: >\n  # no\n', []],
    ['PowerShell', 'a.ps1', '<#\n.SYNOPSIS\n#>\n$a = "# no" # y\n$b = @"\n# no\n"@\n# z', ['<#\n.SYNOPSIS\n#>', '# y', '# z']],
    ['Python strings and docstrings', 'a.py', '"""m"""\nx = "# no"  # y\ndef f():\n    """d"""\n    return "s"\n', ['"""m"""', '# y', '"""d"""']],
    ['HTML with a script and a style', 'a.html', '<!-- a --><style>b{}/* c */</style><script>let d; // e\n</script>', ['<!-- a -->', '/* c */', '// e']],
    ['Scheme-like', 'a.scm', '(a "; no") ; y', ['; y']],
    ['ignore files', '.gitignore', '# y\na#no\n', ['# y']],
  ];
  for (const [name, path, text, want] of cases) test(name, () => assert.deepEqual(found(path, text), want));
});

describe('what may stay', () => {
  const cases = [
    ['shebang', 'a.sh', '#!/bin/sh\n', 'shebang'],
    ['noqa', 'a.py', 'import a  # noqa: F401\n', 'directive'],
    ['type ignore', 'a.py', 'a = b  # type: ignore[x]\n', 'directive'],
    ['pyright', 'a.py', 'a = b  # pyright: ignore[x]\n', 'directive'],
    ['fmt', 'a.py', 'a = b  # fmt: skip\n', 'directive'],
    ['vitest environment', 'a.test.ts', '// @vitest-environment node\nlet a;', 'directive'],
    ['ts-expect-error', 'a.ts', '// @ts-expect-error\nlet a;', 'directive'],
    ['vite-ignore', 'a.ts', 'import(/* @vite-ignore */ a);', 'directive'],
    ['shellcheck', 'a.sh', '# shellcheck disable=SC2016\necho\n', 'directive'],
    ['a pinned action', 'a.yml', 'uses: a@b # v2.90.13\n', 'directive'],
    ['generated block marker', 'a.sh', '# >>> brand (x)\n', 'directive'],
    ['PowerShell help', 'a.ps1', '<#\n.SYNOPSIS\na\n#>\n', 'directive'],
    ['help printed from the docstring', 'a.py', '"""Usage."""\nprint(__doc__)\n', 'help'],
    ['the maintainer line namcap asks a package for', 'PKGBUILD', '# Maintainer: a <b@c>\n', 'directive'],
    ['licence', 'a.rs', '// Ported from x, Copyright (c) 2021 Someone.\nfn a() {}', 'licence'],
    ['SAFETY on an unsafe block', 'a.rs', 'fn a() {\n    // SAFETY: b\n    unsafe { c() }\n}', 'safety'],
    ['SAFETY over a let', 'a.rs', '// SAFETY: b\nlet x =\n    unsafe { c() };', 'safety'],
    ['rustdoc of a command', 'a.rs', '/// b\n#[tauri::command]\npub fn a() {}', 'generated output'],
    ['rustdoc of a wire type', 'a.rs', '/// b\n#[derive(Debug, JsonSchema)]\npub struct A;', 'generated output'],
    ['rustdoc of its field', 'a.rs', '#[derive(Debug, Type)]\npub struct A {\n    /// b\n    pub c: u8,\n}', 'generated output'],
    ['rustdoc clippy asks for', 'a.rs', '/// # Safety\n/// b\npub unsafe fn a() {}', 'clippy section'],
    ['HAZARD', 'a.rs', '// HAZARD: Windows locks the file.\nfn a() {}', 'hazard'],
    ['HAZARD in CSS', 'a.css', '/* HAZARD: WebKitGTK paints this twice. */\na{}', 'hazard'],
  ];
  for (const [name, path, text, want] of cases) test(name, () => assert.equal(kept(path, text)[0], want));
});

describe('what may not', () => {
  const cases = [
    ['an ordinary comment', 'a.ts', '// b\nlet a;'],
    ['JSDoc', 'a.ts', '/** b */\nlet a;'],
    ['a docstring', 'a.py', 'def a():\n    """b"""\n    return 1\n'],
    ['a module docstring nothing prints', 'a.py', '"""b"""\n'],
    ['rustdoc that feeds nothing', 'a.rs', '/// b\npub fn a() {}'],
    ['a field of a plain type', 'a.rs', '#[derive(Debug)]\npub struct A {\n    /// b\n    pub c: u8,\n}'],
    ['SAFETY with nothing unsafe', 'a.rs', '// SAFETY: b\nlet x = 1;'],
    ['an eslint directive, since nothing runs eslint', 'a.ts', '// eslint-disable-next-line x\nlet a;'],
    ['a HAZARD on two lines', 'a.ts', '/* HAZARD: b\n   c */\nlet a;'],
    ['a HAZARD without a fact', 'a.ts', '// HAZARD:\nlet a;'],
  ];
  for (const [name, path, text] of cases) test(name, () => assert.equal(kept(path, text)[0], null));
  for (const source of ['the owner said so', '(lead, 5 Dec)', 'see ADR-0025', 'as board 12', 'L-code-56', 'since 2026-12-04', 'Q-11', 'REPASS rule 6']) {
    test('a HAZARD that cites: ' + source, () => assert.deepEqual(kept('a.ts', '// HAZARD: b, ' + source + '\nlet a;'), [null]));
  }
  test('a fourth HAZARD in a file', () => assert.deepEqual(kept('a.ts', '// HAZARD: b\n'.repeat(4) + 'let a;'), ['hazard', 'hazard', 'hazard', null]));
  test('a line under a HAZARD', () => assert.deepEqual(kept('a.ts', '// HAZARD: b\n// c\nlet a;'), ['hazard', null]));
});

describe('--strip', () => {
  const cases = [
    ['whole lines and trailing ones', 'a.ts', '/* a */\nlet b = 1; // c\n\n// d\n\nlet e;\n', 'let b = 1;\n\nlet e;\n'],
    ['between two words', 'a.rs', 'let/* a */b = 1;\n', 'let b = 1;\n'],
    ['text in strings stays', 'a.ts', 'const a = "// no"; // b\n', 'const a = "// no";\n'],
    ['an allowed comment stays', 'a.py', '# a\nimport b  # noqa: F401\n', 'import b  # noqa: F401\n'],
    ['a body that is only a docstring', 'a.py', 'class A(B):\n    """c"""\n', 'class A(B):\n    ...\n'],
    ['a docstring before code', 'a.py', 'def a():\n    """b"""\n\n    return 1\n', 'def a():\n    return 1\n'],
    ['a here-document stays', 'a.sh', '# a\ncat <<E\n# b\nE\n', 'cat <<E\n# b\nE\n'],
    ['a workflow script', 'a.yml', 'run: |\n  # a\n  echo b # c\n', 'run: |\n  echo b\n'],
    ['CSS', 'a.css', '/* a */\nb { c: d; /* e */ }\n', 'b { c: d; }\n'],
  ];
  for (const [name, path, text, want] of cases) test(name, () => assert.equal(strip(fileOf(path, text)), want));
  const refused = [
    ['PowerShell', 'a.ps1', '# a\n', /PowerShell/],
    ['awk', 'a.awk', '# a\n', /awk/],
    ['a comment that holds two selectors apart', 'a.css', '.a/* b */.c {}\n', /joins two CSS words/],
    ['a comment whose line break ends a statement', 'a.ts', 'function f(a) { return /*\n*/ a; }\n', /the code changed/],
    ['a docstring that shares its line', 'a.py', 'def a(): """b"""; return 1\n', /no longer parses/],
  ];
  for (const [name, path, text, why] of refused) test('refuses ' + name, () => assert.throws(() => strip(fileOf(path, text)), why));
});

describe('the red list', () => {
  const root = mkdtempSync(join(tmpdir(), 'comments-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  const run = (...args) => spawnSync(process.execPath, [CHECK, '--root', root, ...args], { encoding: 'utf8' });
  const list = () => JSON.parse(readFileSync(join(root, 'scripts/comments-red.json'), 'utf8'));
  execFileSync('git', ['init', '-q', root]);
  put('scripts/a.ts', '// one\n// two\nlet a;\n');
  put('crates/b.rs', '// one\nfn b() {}\n');

  test('--init writes it and the tree then passes', () => {
    assert.equal(run('--init').status, 0);
    assert.deepEqual(list(), { 'crates/b.rs': 1, 'scripts/a.ts': 2 });
    assert.equal(run().status, 0);
  });
  test('a new comment fails, in a listed file and in a new one, and --write does not raise the list', () => {
    put('scripts/a.ts', '// one\n// two\nlet a; // three\n');
    put('tests/c.py', '# one\n');
    const r = run();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /new: scripts\/a\.ts: 3 > 2 listed/);
    assert.match(r.stderr, /new: tests\/c\.py: 1 \(new\)/);
    const w = run('--write');
    assert.equal(w.status, 1);
    assert.match(w.stderr, /--write refused/);
    assert.deepEqual(list(), { 'crates/b.rs': 1, 'scripts/a.ts': 2 });
  });
  test('a removed comment fails until --write lowers the list', () => {
    put('scripts/a.ts', '// one\nlet a;\n');
    put('tests/c.py', 'c = 1\n');
    const r = run();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /stale: scripts\/a\.ts: 1 < 2 listed/);
    assert.equal(run('--write').status, 0);
    assert.deepEqual(list(), { 'crates/b.rs': 1, 'scripts/a.ts': 1 });
    assert.equal(run().status, 0);
  });
  test('a path checks and lowers that area alone', () => {
    put('crates/b.rs', 'fn b() {}\n');
    put('scripts/a.ts', 'let a;\n');
    assert.equal(run('crates', '--write').status, 0);
    assert.deepEqual(list(), { 'scripts/a.ts': 1 });
    assert.equal(run('crates').status, 0);
    assert.equal(run().status, 1);
  });
  test('--strip changes one area in place, and reports what it refuses', () => {
    put('crates/b.rs', '// one\nfn b() {}\n');
    put('scripts/a.ts', '// one\nlet a;\n');
    put('scripts/d.ps1', '# one\n');
    assert.equal(run('--strip', 'crates').status, 0);
    assert.equal(readFileSync(join(root, 'crates/b.rs'), 'utf8'), 'fn b() {}\n');
    assert.equal(readFileSync(join(root, 'scripts/a.ts'), 'utf8'), '// one\nlet a;\n');
    const r = run('--strip', 'scripts');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /refused: scripts\/d\.ps1/);
    assert.equal(readFileSync(join(root, 'scripts/d.ps1'), 'utf8'), '# one\n');
  });
  test('an unknown flag, a path with none of our files and a file that does not parse are errors, not passes', () => {
    assert.equal(run('--wrte').status, 2);
    assert.equal(run('nowhere').status, 2);
    put('scripts/e.ts', 'let = = ;\n');
    assert.equal(run().status, 2);
  });
});

test('every description in the generated schema and bindings comes from a rustdoc that stays', () => {
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  const stays = new Set(load(REPO, ['crates', 'apps/desktop/src-tauri']).filter((f) => f.lang === 'rust')
    .flatMap((f) => f.comments.filter((c) => c.head === c && c.keep === 'generated output').map((c) => squash(c.parts.map((x) => x.replace(/^\/\/\/ ?/, '')).join('\n')))));
  const wanted = new Set();
  const walk = (o) => { if (!o || typeof o !== 'object') return; if (typeof o.description === 'string') wanted.add(squash(o.description)); Object.values(o).forEach(walk); };
  walk(JSON.parse(readFileSync(join(REPO, 'crates/hx-proto/schema/hx-v1.schema.json'), 'utf8')));
  for (const m of readFileSync(join(REPO, 'apps/desktop/ui/src/host/bindings.ts'), 'utf8').matchAll(/\/\*\*([\s\S]*?)\*\//g)) wanted.add(squash(m[1].replace(/^\s*\*/gm, '')));
  assert.ok(wanted.size > 1000);
  assert.deepEqual([...wanted].filter((d) => !stays.has(d)), ['Commands', 'Events']);
});
