import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KIT_V7, KIT_V7_EXTRA, RETIRED, kebab, retiredPattern } from './v7.mjs';

const UI_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SRC = join(UI_ROOT, 'src');
const KIT_DIR = join(SRC, 'components', 'v7');
const SKIP = [/^vendor\//, /^host\/bindings\.ts$/, /\.d\.ts$/, /^host\/fixtures\//, /^components\/squircle-golden\.json$/];
const TOKEN_FILES = [/^styles\/tokens\.css$/, /^styles\/tokens\.v7\.css$/];

function files(dir) {
  const out = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) out.push(...files(p)); else if (/\.(css|ts|html)$/.test(d.name)) out.push(p);
  }
  return out;
}
const blank = (m) => m.replace(/[^\n]/g, ' ');
const stripComments = (s, css) => (css ? s.replace(/\/\*[\s\S]*?\*\//g, blank) : s.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, a) => a + ' '.repeat(m.length - a.length)));
const area = (rel) => (/modules\/session|components\/composer/.test(rel) ? 'composer' : /modules\/shell|components\/(toast|tooltip|layer)/.test(rel) ? 'shell' : /modules\/bots/.test(rel) ? 'bots' : /modules\/(cards|mods)|components\/mod-/.test(rel) ? 'cards' : /modules\/dock/.test(rel) ? 'dock' : /modules\/store|host\/live\/store|host\/store-bridge/.test(rel) ? 'store' : /host\/|styles\/theme-panel/.test(rel) ? 'settings' : 'components');

const SPACE_PROP = /(?:^|[;{\s])(padding(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?|margin(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?|gap|row-gap|column-gap|inset(?:-(?:inline|block)(?:-(?:start|end))?)?)\s*:\s*([^;}]+)/g;
const LOOSE = /(?<![\w.-])(-?\d*\.?\d+)(px|rem)\b/g;

export function scanV7() {
  const findings = [];
  const at = (check, rel, line, msg, snippet) => findings.push({ check, area: area(rel), file: 'src/' + rel, line, msg, snippet: (snippet || '').trim().slice(0, 160), key: check + '|' + rel + '|' + msg });
  for (const f of files(SRC)) {
    const rel = relative(SRC, f).replace(/\\/g, '/');
    if (SKIP.some((r) => r.test(rel))) continue;
    if (statSync(f).size > 400000) continue;
    const css = f.endsWith('.css');
    const src = stripComments(readFileSync(f, 'utf8'), css);
    const lines = src.split('\n');
    for (const [name, into] of Object.entries(RETIRED)) {
      const re = retiredPattern(name);
      if (re.test(rel)) at('kit.single', rel, 0, `the file is named for ${name}, which section 21 merged into ${into}`, rel);
      lines.forEach((l, i) => {
        re.lastIndex = 0;
        for (const m of l.matchAll(re)) {
          const before = l.slice(Math.max(0, m.index - 12), m.index);
          if (name === 'Banner' && /role\s*[=:]\s*["'`]?$/.test(before)) continue;
          if (name === 'Toast' && /mod\.$/.test(before)) continue;
          at('kit.single', rel, i + 1, `uses ${name} ("${m[0]}"), which section 21 merged into ${into}`, l);
        }
      });
    }
    if (css && !TOKEN_FILES.some((r) => r.test(rel))) {
      lines.forEach((l, i) => {
        for (const m of l.matchAll(SPACE_PROP)) {
          const value = m[2].replace(/var\([^()]*(?:\([^()]*\)[^()]*)*\)/g, ' ');
          for (const v of value.matchAll(LOOSE)) {
            const n = Math.abs(parseFloat(v[1]));
            if (n === 0 || (v[2] === 'px' && n === 1)) continue;
            at('tokens.loose', rel, i + 1, `literal ${m[1]} ${v[1]}${v[2]}`, l);
          }
        }
      });
    }
  }
  for (const name of [...KIT_V7, ...KIT_V7_EXTRA]) {
    if (!existsSync(join(KIT_DIR, kebab(name), kebab(name) + '.stories.ts'))) findings.push({ check: 'kit.single', area: 'components', file: 'src/components/v7/' + kebab(name) + '/' + kebab(name) + '.stories.ts', line: 0, msg: `the kit component ${name} has no story file`, snippet: '', key: 'kit.single|stories|' + name });
  }
  const tokensCss = readFileSync(join(SRC, 'styles', 'tokens.v7.css'), 'utf8');
  for (const t of ['--accent-text', '--on-accent', '--focus']) if (!new RegExp(t + '\\s*:').test(tokensCss)) findings.push({ check: 'contrast.accent', area: 'components', file: 'src/styles/tokens.v7.css', line: 0, msg: `the theme defines no ${t} (section 18 derives it from the accent and checks it at 4.5:1)`, snippet: '', key: 'contrast.accent|token|' + t });
  return findings;
}

if (process.argv[1] && process.argv[1].endsWith('static-v7.mjs')) {
  const f = scanV7();
  const by = {};
  for (const x of f) { (by[x.check] ??= []).push(x); }
  for (const [c, xs] of Object.entries(by)) { console.log(c + ': ' + xs.length); for (const x of xs.slice(0, process.argv.includes('--all') ? 1e9 : 15)) console.log('  ' + x.file + ':' + x.line + '  ' + x.msg); }
  console.log('\n' + f.length + ' findings');
}
