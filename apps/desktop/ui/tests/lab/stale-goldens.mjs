#!/usr/bin/env node
/* A missed golden retake (docs/UI-LAB.md, "Stale goldens"; L-dock-7): `node tests/lab/stale-goldens.mjs [--base <sha>] [--summary <path>]
   [--base-summary <the base run's summary.json>]`. A CI note, always exit 0; the base is --base or $BASE, else HEAD^1. */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { areaOfPath } from './rules.mjs';

const UI_ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..');

/** the golden folder of a story, relative to apps/desktop/ui (check.mjs's GOLDEN) */
export const goldenDir = (story) => 'tests/lab-golden/' + story.replace(/\//g, '__') + '/';

/** whether a changed file (relative to apps/desktop/ui) is one of a story's sources: its own stories file, or a file under src/ (not a
    test or another story) that is module code of its area or shared (areaOfPath's 'components': the kit, tokens, core, lab fixtures) */
export function isSource(path, { area, file }) {
  if (path === file) return true;
  if (!path.startsWith('src/') || /\.(test|stories)\.ts$/.test(path)) return false;
  /* no dependency map: a shared change may move any story, so it counts for every one */
  const owner = areaOfPath(path);
  return owner === area || owner === 'components';
}

/** each story's visual findings in a summary: its area (check.mjs records a visual finding with the story's own area) and its states */
export function visualByStory(summary) {
  const out = new Map();
  for (const f of summary?.findings ?? []) {
    if (f.check !== 'visual' || !f.story) continue;
    const d = out.get(f.story) ?? { area: f.area, states: new Set() };
    d.states.add(f.state); out.set(f.story, d);
  }
  return out;
}

/** the stories to note: a visual finding, a source changed, its golden folder unchanged; with the base run's summary, only a story
    whose count of differing states rose against it (standing differences, such as the runner's rasteriser, are left out) */
export function staleStories({ changed, summary, files = {}, baseSummary = null }) {
  const base = baseSummary ? visualByStory(baseSummary) : null;
  const out = [];
  for (const [story, d] of visualByStory(summary)) {
    const golden = goldenDir(story);
    const before = base ? base.get(story)?.states.size ?? 0 : null;
    if (changed.some((p) => p.startsWith(golden)) || (before !== null && d.states.size <= before)) continue;
    const sources = changed.filter((p) => isSource(p, { area: d.area, file: files[story] }));
    if (sources.length) out.push({ story, area: d.area, golden, states: [...d.states].sort(), before, sources });
  }
  return out.sort((a, b) => a.story.localeCompare(b.story));
}

/** story id to the file that defines it, from the literal ids in the stories files (src/lab/registry.ts finds the same files) */
export function storyFiles(root = UI_ROOT) {
  const out = {};
  const walk = (dir) => { if (!existsSync(join(root, dir))) return; for (const d of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = dir + '/' + d.name;
    if (d.isDirectory()) walk(rel); else if (rel.endsWith('.stories.ts')) for (const m of readFileSync(join(root, rel), 'utf8').matchAll(/\bid: ['`]([\w-]+\/[\w/-]+)['`]/g)) out[m[1]] ??= rel;
  } };
  walk('src/lab/stories'); walk('src/components/v7');
  return out;
}

/** a workflow command, its data and properties escaped as the runner reads them */
const escData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escProp = (s) => escData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
export const command = (name, msg, props = {}) => '::' + name + (Object.keys(props).length ? ' ' + Object.entries(props).map(([k, v]) => k + '=' + escProp(v)).join(',') : '') + '::' + escData(msg);

/* GitHub shows at most 10 annotations of a kind per step */
const MAX_WARNINGS = 10;

/** the lines CI prints and the step summary. Against the base run: a warning per story, up to the cap. Without it: one warning that
    points to the summary, since standing differences would fill the annotations */
export function render(stale, base, { compared = false } = {}) {
  const title = { title: 'Golden not retaken?' };
  const one = (s) => s.story + ': ' + s.sources.length + ' source file(s) changed since ' + base.slice(0, 10) + ' (' + s.sources.slice(0, 3).join(', ') +
    (s.sources.length > 3 ? ', ...' : '') + ') but not ' + s.golden + ', and ' + s.states.length + ' state(s) differ from the golden' +
    (s.before !== null && s.before !== undefined ? ' (' + s.before + ' in the base run)' : '') + '. If the change was meant: pnpm lab:check --story ' + s.story + ' --update';
  let warnings = [];
  if (stale.length && compared) {
    const shown = stale.length > MAX_WARNINGS ? stale.slice(0, MAX_WARNINGS - 1) : stale;
    warnings = shown.map((s) => command('warning', one(s), title));
    if (shown.length < stale.length) warnings.push(command('warning', (stale.length - shown.length) + ' more stories: see the step summary', title));
  } else if (stale.length) {
    warnings = [command('warning', stale.length + ' stories with visual differences had sources changed but not their goldens since ' + base.slice(0, 10) + ' (no base run to compare with): see the step summary', title)];
  }
  const md = ['### Lab goldens that may need a retake', '', compared ? 'Compared with the lab report of the base commit\'s run: only stories with more differing states are listed.' : 'No lab report of the base commit\'s run: every story with a visual difference is listed.', ''];
  if (!stale.length) md.push('None since `' + base.slice(0, 10) + '`.');
  for (const s of stale) md.push('- `' + s.story + '` (' + s.area + '): ' + s.states.length + ' state(s) differ' + (s.before !== null && s.before !== undefined ? ', ' + s.before + ' in the base run' : '') + ' (' + s.states.slice(0, 4).join('; ') + (s.states.length > 4 ? '; ...' : '') + '); changed: ' + s.sources.slice(0, 5).map((p) => '`' + p + '`').join(', ') + (s.sources.length > 5 ? ', ...' : '') + '; `' + s.golden + '` unchanged');
  return { warnings, summary: md.join('\n') + '\n' };
}

const git = (...a) => execFileSync('git', a, { cwd: UI_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const isCommit = (sha) => { if (!sha || /^0+$/.test(sha)) return false; try { git('cat-file', '-e', sha + '^{commit}'); return true; } catch { return false; } };

function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
  const summaryPath = resolve(UI_ROOT, opt('summary', 'lab-report/summary.json'));
  const basePath = opt('base-summary', process.env.BASE_SUMMARY ?? '');
  const asked = opt('base', process.env.BASE ?? '');
  let base = isCommit(asked) ? git('rev-parse', asked + '^{commit}') : '';
  if (!base && isCommit('HEAD^1')) {
    if (asked && !/^0+$/.test(asked)) console.log(command('notice', 'stale goldens: the base ' + asked + ' is not in this checkout (a force-push?); compared with HEAD^1 instead'));
    base = git('rev-parse', 'HEAD^1');
  }
  if (!base) { console.log(command('notice', 'stale goldens: no base commit to compare with (a shallow checkout?); nothing checked')); return; }
  if (!existsSync(summaryPath)) { console.log(command('notice', 'stale goldens: no ' + summaryPath + ' (the lab did not finish); nothing checked')); return; }
  const baseSummary = basePath && existsSync(resolve(UI_ROOT, basePath)) ? JSON.parse(readFileSync(resolve(UI_ROOT, basePath), 'utf8')) : null;
  const changed = git('diff', '--name-only', '--relative', base, 'HEAD').split('\n').filter(Boolean);
  const stale = staleStories({ changed, summary: JSON.parse(readFileSync(summaryPath, 'utf8')), files: storyFiles(), baseSummary });
  const { warnings, summary } = render(stale, base, { compared: !!baseSummary });
  for (const w of warnings) console.log(w);
  console.log('stale goldens: ' + stale.length + ' since ' + base.slice(0, 10) + (baseSummary ? ', against the base run' : ', no base run to compare with'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(process.argv.slice(2)); } catch (e) { console.log(command('notice', 'stale goldens: not checked: ' + String(e?.message ?? e).split('\n')[0])); }
}
