#!/usr/bin/env node
/* Q1 dead code and duplication (PLAN §2 C2, C3, §6 R12): knip, jscpd, cargo-machete and vulture, with red lists in q1-red.json.
   Usage: check-q1.mjs [knip|jscpd|machete|vulture ...] [--write|--init]; a count may only go down, as in check-structure.mjs. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compare, sorted } from './check-structure.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const RED = join(REPO, 'scripts', 'q1-red.json');
const UI = 'apps/desktop/ui';
const PLUGIN = 'plugins/boopis';
/* knip and jscpd are exact devDependencies of the UI, so the lockfile pins them and an upgrade is a reviewed change */
const BIN = UI + '/node_modules/.bin/';
const NEEDS_UI = 'run pnpm install in ' + UI;
const JSCPD_LIMIT = 3;
const VULTURE_ARGS = ['.', '../../scripts/vulture-whitelist.py', '--min-confidence', '60', '--exclude', '_vendor,tests,hx/types.py'];

function run(cmd, args, cwd, install) {
  const r = spawnSync(cmd, args, { cwd: join(REPO, cwd), encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error) throw new Error(cmd + ' did not start (' + r.error.code + '); ' + install);
  return r;
}

/* knip: every issue it reports, per type and per file. exports and types are today's red lists; any other type starts at zero */
function knip() {
  const r = run(join(REPO, BIN, 'knip'), ['--no-progress', '--reporter', 'json'], UI, NEEDS_UI);
  let report;
  try { report = JSON.parse(r.stdout); } catch { throw new Error('knip gave no report:\n' + r.stderr + r.stdout); }
  const out = {};
  for (const issue of report.issues) {
    for (const [type, list] of Object.entries(issue)) {
      if (!Array.isArray(list) || !list.length) continue;
      const n = type === 'duplicates' ? list.length : list.flat().length;
      (out['knip-' + type] ??= {})[UI + '/' + issue.file] = n;
    }
  }
  return out;
}

/* a glob of .jscpd.json's ignore list as a regular expression over repo paths */
const globRe = (g) => new RegExp('(^|/)' + g.replace(/^\*\*\//, '').replace(/[.+^${}()|[\]\\]/g, '\\$&')
  .replace(/\*\*\//g, '(.*/)?').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*') + '$');
const EXT = { '.ts': 'typescript', '.tsx': 'typescript', '.mts': 'typescript', '.cts': 'typescript',
  '.css': 'css', '.rs': 'rust', '.py': 'python' };
const extOf = (p) => EXT[p.slice(p.lastIndexOf('.'))];

/* an area is a crate, the host, the plugin, a UI source folder, or a top-level folder; small enough to show where copies pile up */
export function areaOf(p) {
  const s = p.split('/');
  if (s[0] === 'crates' || s[0] === 'plugins' || (s[0] === 'apps' && s[1] === 'shared')) return s.slice(0, 2).join('/');
  if (p.startsWith('apps/desktop/src-tauri/')) return 'apps/desktop/src-tauri';
  if (p.startsWith(UI + '/src/')) return s.length > 5 ? s.slice(0, 5).join('/') : UI + '/src';
  if (p.startsWith(UI + '/')) return s.slice(0, 4).join('/');
  return s[0];
}

/* jscpd: the duplicated share per language (its own figures) and per language and area (each clone's lines counted once,
   under its second fragment; the area's lines are the physical lines of the files jscpd scans there) */
function jscpd() {
  const config = JSON.parse(readFileSync(join(REPO, '.jscpd.json'), 'utf8'));
  const out = mkdtempSync(join(tmpdir(), 'q1-jscpd-'));
  let report;
  try {
    const r = run(join(REPO, BIN, 'jscpd'), ['--config', '.jscpd.json', '--output', out], '.', NEEDS_UI);
    try {
      report = JSON.parse(readFileSync(join(out, 'jscpd-report.json'), 'utf8'));
    } catch { throw new Error('jscpd gave no report:\n' + r.stderr + r.stdout); }
  } finally { rmSync(out, { recursive: true, force: true }); }
  const found = {};
  const pct = (dup, lines) => Math.round((dup / lines) * 10000) / 100;
  for (const [lang, s] of Object.entries(report.statistics.formats)) {
    const v = pct(s.duplicatedLines, s.lines);
    if (v > JSCPD_LIMIT) found[lang] = v;
  }
  const ignore = config.ignore.map(globRe);
  const lines = {}, dup = {};
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', ...config.path], { cwd: REPO, encoding: 'utf8' })
    .split('\n').filter((p) => extOf(p) && !ignore.some((re) => re.test(p)));
  for (const p of files) {
    let text;
    try { text = readFileSync(join(REPO, p), 'utf8'); } catch { continue; }
    const key = extOf(p) + ' ' + areaOf(p);
    lines[key] = (lines[key] ?? 0) + text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  }
  for (const d of report.duplicates) {
    const key = d.format + ' ' + areaOf(relative(REPO, d.secondFile.name).split('\\').join('/'));
    dup[key] = (dup[key] ?? 0) + d.lines;
  }
  for (const [key, n] of Object.entries(dup)) {
    const v = lines[key] ? pct(n, lines[key]) : 100;
    if (v > JSCPD_LIMIT) found[key] = v;
  }
  return { jscpd: found };
}

/* cargo-machete prints "<crate> -- <path>/Cargo.toml:" and then one tab-indented line per unused dependency */
function machete() {
  const r = run('cargo-machete', ['crates', 'apps'], '.', 'cargo install cargo-machete@0.9.1 --locked');
  /* it exits 1 both for findings and for a manifest it could not read, so an exit 1 must come with findings */
  if ((r.status !== 0 && r.status !== 1) || /error when handling/.test(r.stderr)) {
    throw new Error('cargo-machete failed:\n' + r.stderr + r.stdout);
  }
  const found = {};
  let manifest = null;
  for (const line of r.stdout.split('\n')) {
    const head = /^\S+ -- (\S+Cargo\.toml):$/.exec(line);
    if (head) { manifest = head[1].replace(/^\.\//, ''); continue; }
    const dep = /^\t(\S+)$/.exec(line);
    if (dep && manifest) found[manifest + ': ' + dep[1]] = 1;
    else if (!line.startsWith('\t')) manifest = null;
  }
  if (r.status === 1 && !Object.keys(found).length) {
    throw new Error('cargo-machete exited 1 with no finding read:\n' + r.stderr + r.stdout);
  }
  return { machete: found };
}

/* vulture: findings per file and name, without line numbers or confidence, so moving code is not a change */
function vulture() {
  const r = run('vulture', VULTURE_ARGS, PLUGIN, 'pip install vulture==2.16');
  if (r.status !== 0 && r.status !== 3) throw new Error('vulture failed:\n' + r.stderr + r.stdout);
  const found = {};
  for (const line of r.stdout.split('\n')) {
    const m = /^(.+?):\d+: (.+?) \(\d+% confidence/.exec(line);
    if (m) { const key = PLUGIN + '/' + m[1] + ': ' + m[2]; found[key] = (found[key] ?? 0) + 1; }
  }
  if (r.status === 3 && !Object.keys(found).length) throw new Error('vulture exited 3 with no finding read:\n' + r.stderr + r.stdout);
  return { vulture: found };
}

const TOOLS = { knip, jscpd, machete, vulture };
const ownedBy = (section, tool) => section === tool || section.startsWith(tool + '-');
const limitOf = (section) => (section === 'jscpd' ? 'at most ' + JSCPD_LIMIT + '%' : '0');
const save = (red) => writeFileSync(RED, '{\n' + Object.entries(sorted(red)).map(([k, v]) => '  ' + JSON.stringify(k) + ': {' +
  Object.entries(sorted(v)).map(([p, n]) => '\n    ' + JSON.stringify(p) + ': ' + n).join(',') +
  (Object.keys(v).length ? '\n  }' : '}'))
  .join(',\n') + '\n}\n');
const total = (o) => Math.round(Object.values(o ?? {}).reduce((a, b) => a + b, 0) * 100) / 100;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), flags = args.filter((a) => a.startsWith('-')), mode = flags[0];
  const names = args.filter((a) => !a.startsWith('-'));
  if (flags.length > 1 || (mode && mode !== '--write' && mode !== '--init')) {
    console.error('unknown or extra flag: ' + flags.join(' ') + ' (use at most one of --write, --init)');
    process.exit(2);
  }
  for (const n of names) {
    if (!TOOLS[n]) { console.error('unknown tool: ' + n + ' (one of ' + Object.keys(TOOLS).join(', ') + ')'); process.exit(2); }
  }
  const tools = names.length ? names : Object.keys(TOOLS);
  let red = {};
  try { red = JSON.parse(readFileSync(RED, 'utf8')); } catch {
    if (mode !== '--init') throw new Error('no ' + RED + '; run with --init');
  }
  const found = {};
  for (const t of tools) {
    try { Object.assign(found, TOOLS[t]()); } catch (e) { console.error('q1 ' + t + ': ' + e.message); process.exit(2); }
    if (t === 'jscpd' || t === 'machete' || t === 'vulture') found[t] ??= {};
  }
  const sections = (all) => Object.keys(all).filter((s) => tools.some((t) => ownedBy(s, t)));
  const mine = [...new Set([...sections(found), ...sections(red)])].sort();
  const keep = Object.fromEntries(Object.entries(red).filter(([s]) => !tools.some((t) => ownedBy(s, t))));
  if (mode === '--init') {
    save({ ...keep, ...Object.fromEntries(sections(found).map((s) => [s, found[s]])) });
    console.log('q1: red lists written for ' + tools.join(', '));
    process.exit(0);
  }
  const bad = [], stale = [];
  for (const s of mine) {
    const c = compare(found[s] ?? {}, red[s] ?? {}, () => limitOf(s));
    bad.push(...c.bad.map((x) => s + ' ' + x));
    stale.push(...c.stale.map((x) => s + ' ' + x));
  }
  if (mode === '--write' && !bad.length) {
    const lower = (f = {}, l = {}) =>
      Object.fromEntries(Object.entries(l).filter(([p]) => f[p]).map(([p, n]) => [p, Math.min(n, f[p])]));
    save({ ...keep, ...Object.fromEntries(mine.filter((s) => red[s]).map((s) => [s, lower(found[s], red[s])])) });
    console.log('q1: red lists lowered for ' + tools.join(', '));
    process.exit(0);
  }
  for (const s of mine) {
    const n = Object.keys(found[s] ?? {}).length;
    const over = Object.entries(found[s] ?? {}).map(([k, v]) => k + ' ' + v + '%').join(', ');
    const what = s === 'jscpd' ? n + ' over ' + JSCPD_LIMIT + '% (' + over + ')' : total(found[s]) + ' in ' + n + ' entries';
    console.log('q1 ' + s + ': ' + what);
  }
  for (const x of bad) console.error('new: ' + x);
  for (const x of stale) console.error('stale: ' + x);
  if (mode === '--write') console.error('q1: --write refused: ' + bad.length + ' new or grown entries; fix them, nothing was written');
  process.exit(bad.length || stale.length ? 1 : 0);
}
