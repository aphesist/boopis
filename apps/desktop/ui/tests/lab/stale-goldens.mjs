#!/usr/bin/env node
/* A missed golden retake (docs/UI-LAB.md, "Stale goldens"; L-dock-7): `node tests/lab/stale-goldens.mjs [--base <sha>] [--summary <path>]`.
   A note for CI, always exit 0; the base is --base or $BASE (the push's before, a pull request's base), else HEAD^1. */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { areaOfPath } from './rules.mjs';

const UI_ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..');

/** the golden folder of a story, relative to apps/desktop/ui (check.mjs's GOLDEN) */
export const goldenDir = (story) => 'tests/lab-golden/' + story.replace(/\//g, '__') + '/';

/** whether a changed file (relative to apps/desktop/ui) is one of a story's sources: its own stories file; a file under src/ that is
    not a test or another story and whose area (rules.mjs areaOfPath) is the story's; the kit folder named after its area or its kit id */
export function isSource(path, { story, area, file }) {
  if (path === file) return true;
  if (!path.startsWith('src/') || /\.(test|stories)\.ts$/.test(path)) return false;
  const kit = story.startsWith('kit/') ? story.slice(4) : null;
  if (path.startsWith('src/components/v7/' + area + '/') || (kit && path.startsWith('src/components/v7/' + kit + '/'))) return true;
  return areaOfPath(path) === area;
}

/** the stories to note: a visual finding in the summary, a source changed, its golden folder unchanged */
export function staleStories({ changed, summary, files = {} }) {
  const diffs = new Map();
  /* a visual finding carries its story's own area (check.mjs records it without a page region) */
  for (const f of summary.findings ?? []) {
    if (f.check !== 'visual' || !f.story) continue;
    const d = diffs.get(f.story) ?? { area: f.area, states: new Set() };
    d.states.add(f.state); diffs.set(f.story, d);
  }
  const out = [];
  for (const [story, d] of diffs) {
    const golden = goldenDir(story);
    if (changed.some((p) => p.startsWith(golden))) continue;
    const sources = changed.filter((p) => isSource(p, { story, area: d.area, file: files[story] }));
    if (sources.length) out.push({ story, area: d.area, golden, states: [...d.states].sort(), sources });
  }
  return out.sort((a, b) => a.story.localeCompare(b.story));
}

/** story id to the file that defines it, from the literal ids in the stories files (src/lab/registry.ts finds the same files) */
export function storyFiles(root = UI_ROOT) {
  const out = {};
  const walk = (dir) => { for (const d of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = dir + '/' + d.name;
    if (d.isDirectory()) walk(rel); else if (rel.endsWith('.stories.ts')) for (const m of readFileSync(join(root, rel), 'utf8').matchAll(/\bid: ['`]([\w-]+\/[\w/-]+)['`]/g)) out[m[1]] ??= rel;
  } };
  walk('src/lab/stories'); walk('src/components/v7');
  return out;
}

/** the lines CI prints: a warning per story, and the step summary's text */
export function render(stale, base) {
  const warnings = stale.map((s) => '::warning title=Golden not retaken?::' + s.story + ': ' + s.sources.length + ' source file(s) changed since ' + base.slice(0, 10) +
    ' (' + s.sources.slice(0, 3).join(', ') + (s.sources.length > 3 ? ', ...' : '') + ') but not ' + s.golden + ', and ' + s.states.length +
    ' state(s) differ from the golden. If the change was meant: pnpm lab:check --story ' + s.story + ' --update');
  const md = ['### Lab goldens that may need a retake', ''];
  if (!stale.length) md.push('None: no story with a visual difference had its sources changed without its goldens since `' + base.slice(0, 10) + '`.');
  for (const s of stale) md.push('- `' + s.story + '` (' + s.area + '): ' + s.states.length + ' state(s) differ (' + s.states.slice(0, 4).join('; ') + (s.states.length > 4 ? '; ...' : '') + '); changed: ' + s.sources.slice(0, 5).map((p) => '`' + p + '`').join(', ') + (s.sources.length > 5 ? ', ...' : '') + '; `' + s.golden + '` unchanged');
  return { warnings, summary: md.join('\n') + '\n' };
}

const git = (...a) => execFileSync('git', a, { cwd: UI_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const isCommit = (sha) => { if (!sha || /^0+$/.test(sha)) return false; try { git('cat-file', '-e', sha + '^{commit}'); return true; } catch { return false; } };

function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
  const summaryPath = resolve(UI_ROOT, opt('summary', 'lab-report/summary.json'));
  const asked = opt('base', process.env.BASE ?? '');
  const base = isCommit(asked) ? git('rev-parse', asked + '^{commit}') : isCommit('HEAD^1') ? git('rev-parse', 'HEAD^1') : '';
  if (!base) { console.log('::notice::stale goldens: no base commit to compare with (a shallow checkout?); nothing checked'); return; }
  if (!existsSync(summaryPath)) { console.log('::notice::stale goldens: no ' + summaryPath + ' (the lab did not finish); nothing checked'); return; }
  const changed = git('diff', '--name-only', '--relative', base, 'HEAD').split('\n').filter(Boolean);
  const { warnings, summary } = render(staleStories({ changed, summary: JSON.parse(readFileSync(summaryPath, 'utf8')), files: storyFiles() }), base);
  for (const w of warnings) console.log(w);
  if (!warnings.length) console.log('stale goldens: none since ' + base.slice(0, 10));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(process.argv.slice(2)); } catch (e) { console.log('::notice::stale goldens: not checked: ' + String(e?.message ?? e).split('\n')[0]); }
}
