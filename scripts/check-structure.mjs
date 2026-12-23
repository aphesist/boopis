#!/usr/bin/env node
/* R12 file length (TS 400, Rust 600 lines) and R13 comment length (no block over two lines), PLAN §6; red lists in structure-red.json.
   A count may only go down: `--write` lowers the list after a fix, `--init` writes today's state (done once, at the start). */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const RED = join(REPO, 'scripts', 'structure-red.json');
/* shipping code only: design/ and docs/ are the owner's references, legacy/ goes whole in P5; vendored and built trees are not ours */
const ROOTS = /^(apps|crates|plugins|scripts|tests|packaging|skills)\//;
const SKIP = /(^|\/)(vendor|node_modules|target|dist)\//;
/* JavaScript is read like TS for comments; R12 names only TS and Rust, so it has no length limit */
const LANG = { '.ts': 'ts', '.tsx': 'ts', '.mts': 'ts', '.js': 'js', '.mjs': 'js', '.css': 'css', '.rs': 'rs', '.py': 'py' };
const LIMIT = { ts: 400, rs: 600 };
const GUIDE_BYTES = { 'AGENTS.md': 6144, 'apps/desktop/AGENTS.md': 10240 };
/* generated: a known path, a `.generated.` name, or a header (first five lines) that says so */
const GENERATED_PATHS = new Set(['apps/desktop/ui/src/host/bindings.ts']);
const isGenerated = (path, text) => {
  const head = text.split('\n').slice(0, 5).join('\n');
  return GENERATED_PATHS.has(path) || /\.generated\./.test(path) || /do not edit/i.test(head) || /@generated|\bGENERATED\b/.test(head);
};

const langOf = (p) => LANG[p.slice(p.lastIndexOf('.'))];
const lineCount = (t) => t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
const REGEX_AFTER = /\b(return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await)$/;

/* strings, templates and regular expressions are skipped so a `//` or `/*` inside one never reads as a comment; runs of whole-line
   comments count as one block, since three `//` lines say as much as a three-line block */
export function comments(text, lang) {
  const out = [], runs = [], n = text.length, tpl = [], cish = lang === 'ts' || lang === 'js';
  let i = 0, line = 1, lineStart = true, prev = '';
  const adv = () => { if (text[i] === '\n') { line++; lineStart = true; } i++; };
  const skipQuoted = (q) => {
    adv();
    while (i < n && text[i] !== q) { if (text[i] === '\\') adv(); if (text[i] === '\n') break; adv(); }
    adv();
  };
  const lineComment = () => { if (lineStart) runs.push(line); while (i < n && text[i] !== '\n') i++; };
  /* the rest of a template literal, up to its end or its next `${` */
  const templateRest = () => {
    while (i < n) {
      if (text[i] === '\\') { adv(); adv(); continue; }
      if (text[i] === '`') { i++; tpl.pop(); return; }
      if (text[i] === '$' && text[i + 1] === '{') { tpl[tpl.length - 1] = 0; i += 2; return; }
      adv();
    }
  };
  while (i < n) {
    const c = text[i], d = text[i + 1];
    if (c === '\n') { adv(); continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    const wasStart = lineStart;
    lineStart = false;
    if (lang === 'py') {
      if (c === '#') { lineStart = wasStart; lineComment(); continue; }
      const m = /^[rRbBuUfF]{0,2}('''|"""|'|")/.exec(text.slice(i, i + 5));
      if (!m) { i++; prev = c; continue; }
      i += m[0].length - m[1].length;
      if (m[1].length === 3) {
        const from = line;
        i += 3;
        while (i < n && text.slice(i, i + 3) !== m[1]) { if (text[i] === '\\') adv(); adv(); }
        i += 3;
        if (wasStart) out.push([from, line]);
      } else skipQuoted(m[1]);
      prev = 'x';
      continue;
    }
    if (c === '/' && d === '/' && lang !== 'css') { lineStart = wasStart; lineComment(); continue; }
    if (c === '/' && d === '*') {
      const from = line;
      let depth = 0;
      while (i < n) {
        if (text[i] === '/' && text[i + 1] === '*') { depth++; i += 2; continue; }
        if (text[i] === '*' && text[i + 1] === '/') { i += 2; if (--depth === 0 || lang !== 'rs') break; continue; }
        adv();
      }
      out.push([from, line]);
      continue;
    }
    if (lang === 'rs') {
      const raw = /^b?r(#*)"/.exec(text.slice(i, i + 12));
      if (raw) {
        const end = '"' + raw[1];
        i += raw[0].length;
        while (i < n && text.slice(i, i + end.length) !== end) adv();
        i += end.length;
      } else if (c === "'") {
        /* a char literal ('a', '\n'), else a lifetime ('a) */
        if (d === '\\') { i += 2; while (i < n && text[i] !== "'") i++; i++; } else if (text[i + 2] === "'") i += 3; else i++;
      } else if (c === '"') skipQuoted('"');
      else i++;
      continue;
    }
    if (c === '"' || c === "'") { skipQuoted(c); prev = 'x'; continue; }
    if (cish) {
      if (c === '`') { tpl.push(0); i++; templateRest(); prev = 'x'; continue; }
      if (tpl.length && c === '{') tpl[tpl.length - 1]++;
      if (tpl.length && c === '}' && tpl[tpl.length - 1]-- === 0) { i++; templateRest(); prev = 'x'; continue; }
      /* a slash after an operator, or after return and its kin, opens a regular expression */
      const before = text.slice(Math.max(0, i - 8), i).trimEnd();
      if (c === '/' && (/[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || prev === '' || REGEX_AFTER.test(before))) {
        i++;
        let cls = false;
        while (i < n && text[i] !== '\n') {
          if (text[i] === '\\') { i += 2; continue; }
          if (text[i] === '[') cls = true; else if (text[i] === ']') cls = false; else if (text[i] === '/' && !cls) break;
          i++;
        }
        i++;
        prev = 'x';
        continue;
      }
    }
    prev = c;
    i++;
  }
  for (let k = 0; k < runs.length; k++) { const from = runs[k]; while (runs[k + 1] === runs[k] + 1) k++; out.push([from, runs[k]]); }
  return out;
}

function scan() {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: REPO, encoding: 'utf8' }).split('\n')
    .filter((p) => ROOTS.test(p) && !SKIP.test(p) && langOf(p));
  const length = {}, long = {};
  for (const p of files) {
    let text;
    try { text = readFileSync(join(REPO, p), 'utf8'); } catch { continue; }
    if (isGenerated(p, text)) continue;
    const lang = langOf(p), lines = lineCount(text);
    if (LIMIT[lang] && lines > LIMIT[lang]) length[p] = lines;
    const over = comments(text, lang).filter(([a, b]) => b - a + 1 > 2).length;
    if (over) long[p] = over;
  }
  return { length, comments: long };
}

/* this compare is separate from the vitest guards' (src/guards/scan.ts): it runs on plain node in CI, with nothing installed */
export function compare(found, listed, limitOf) {
  const bad = [], stale = [];
  for (const [p, v] of Object.entries(found)) {
    const was = listed[p] ?? 0;
    if (v > was) bad.push(p + ': ' + v + (was ? ' > ' + was + ' listed' : ' (new)'));
  }
  for (const [p, was] of Object.entries(listed)) {
    const v = found[p] ?? 0;
    if (v < was) stale.push(p + ': ' + (v || limitOf(p)) + ' < ' + was + ' listed (run with --write)');
  }
  return { bad, stale };
}

export function overweight(sizeOf, limits = GUIDE_BYTES) {
  return Object.entries(limits).map(([p, max]) => [p, sizeOf(p), max]).filter(([, size, max]) => size > max)
    .map(([p, size, max]) => p + ': ' + size + ' bytes, at most ' + max + ': this file is loaded whole, so take something out');
}
export const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
const save = (red) => writeFileSync(RED, '{\n' + Object.entries(red).map(([k, v]) => '  ' + JSON.stringify(k) + ': {' +
  Object.entries(v).map(([p, n]) => '\n    ' + JSON.stringify(p) + ': ' + n).join(',') + '\n  }').join(',\n') + '\n}\n');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = scan(), mode = process.argv[2];
  if (mode === '--init') {
    save({ length: sorted(found.length), comments: sorted(found.comments) });
    console.log('structure: red lists written');
    process.exit(0);
  }
  const red = JSON.parse(readFileSync(RED, 'utf8'));
  const len = compare(found.length, red.length, (p) => 'at most ' + LIMIT[langOf(p)]);
  const com = compare(found.comments, red.comments, () => '0');
  const guides = overweight((p) => readFileSync(join(REPO, p)).length);
  const bad = [...len.bad.map((x) => 'R12 ' + x), ...com.bad.map((x) => 'R13 ' + x), ...guides];
  const stale = [...len.stale.map((x) => 'R12 ' + x), ...com.stale.map((x) => 'R13 ' + x)];
  if (mode === '--write' && !bad.length) {
    const lower = (f, l) => sorted(Object.fromEntries(Object.entries(l).filter(([p]) => f[p]).map(([p, n]) => [p, Math.min(n, f[p])])));
    save({ length: lower(found.length, red.length), comments: lower(found.comments, red.comments) });
    console.log('structure: red lists lowered');
    process.exit(0);
  }
  const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  console.log('structure: R12 ' + Object.keys(found.length).length + ' files over the limit; R13 ' + total(found.comments) +
    ' long comments in ' + Object.keys(found.comments).length + ' files');
  for (const x of bad) console.error('new: ' + x);
  for (const x of stale) console.error('stale: ' + x);
  process.exit(bad.length || stale.length ? 1 : 0);
}
