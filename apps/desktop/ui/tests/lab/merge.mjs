#!/usr/bin/env node
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AREA_TITLES, CHECKS } from './rules.mjs';
import { writeReport } from './report.mjs';
import { sameComponent } from './same-component.mjs';

const USAGE = `node tests/lab/merge.mjs <folder of shard reports> <report folder to write>
node tests/lab/merge.mjs --goldens <folder of shard goldens> <golden folder to write>`;
const GOLDEN = join(fileURLToPath(import.meta.url), '..', '..', 'lab-golden');

const folders = (dir) => readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const same = (runs, pick, what) => { if (new Set(runs.map((r) => JSON.stringify(pick(r)))).size > 1) throw new Error('the shards disagree on ' + what); };

export function mergeRuns(runs) {
  if (!runs.length) throw new Error('no shard reports');
  same(runs, (r) => [r.of, r.selected], 'the number of shards or of states');
  same(runs, (r) => [r.themes, r.widths, r.area, r.story, r.update], 'the themes, widths or selection');
  const { of, selected, themes, widths, area, story, update } = runs[0];
  const got = runs.map((r) => r.shard).sort((a, b) => a - b);
  if (got.length !== of || got.some((s, i) => s !== i + 1)) throw new Error('shards ' + got.join(', ') + ' of ' + of + ' are here');
  const rows = runs.flatMap((r) => r.rows).sort((a, b) => a.k - b.k);
  if (rows.length !== selected || new Set(rows.map((r) => r.k)).size !== selected) throw new Error(rows.length + ' states in the shards, ' + selected + ' selected');
  const findings = runs.flatMap((r) => r.findings.map((f) => ({ ...f, ...Object.fromEntries(['crop', 'diff', 'boardShot'].filter((k) => f[k]).map((k) => [k, 'shard-' + r.shard + '/' + f[k]])) })));
  const key = (b) => b.url + '|' + (b.crop ?? '');
  const shots = new Map(findings.filter((f) => f.boardShot).map((f) => [key(f.board), f.boardShot]));
  const across = sameComponent(runs.flatMap((r) => r.drawn), themes[0]).filter((f) => !area || area.includes(f.area))
    .map((f) => ({ ...f, boardShot: f.board ? shots.get(key(f.board)) ?? null : null }));
  return {
    generated: runs.map((r) => r.generated).sort().at(-1), seconds: Math.max(...runs.map((r) => r.seconds)), themes, widths, area, story, update,
    states: rows.length, stories: new Set(rows.map((r) => r.story)).size, checks: CHECKS, areas: AREA_TITLES,
    findings: [...findings, ...across], static: runs.flatMap((r) => r.static)
  };
}

export function mergeReports(from, to) {
  const shards = folders(from).filter((d) => existsSync(join(from, d, 'shard.json'))).map((d) => ({ dir: join(from, d), run: json(join(from, d, 'shard.json')) }));
  const merged = mergeRuns(shards.map((s) => s.run));
  rmSync(to, { recursive: true, force: true });
  for (const { dir, run } of shards) for (const d of ['crops', 'diffs', 'board']) if (existsSync(join(dir, d))) cpSync(join(dir, d), join(to, 'shard-' + run.shard, d), { recursive: true });
  mkdirSync(to, { recursive: true });
  return writeReport(to, merged);
}

export function goldenShas(dir) {
  const out = new Map();
  if (existsSync(dir)) for (const story of folders(dir)) for (const [name, h] of Object.entries(json(join(dir, story, 'hashes.json')))) out.set(story + '/' + name, h.sha);
  return out;
}

export function mergeGoldens(from, to, before = GOLDEN) {
  const stories = new Map();
  for (const shard of folders(from)) for (const story of folders(join(from, shard))) {
    const dir = join(from, shard, story), all = stories.get(story) ?? {};
    for (const [name, h] of Object.entries(json(join(dir, 'hashes.json')))) {
      if (all[name]) throw new Error(story + '/' + name + ' is in two shards');
      all[name] = { ...h, png: join(dir, name + '.png') };
      if (!existsSync(all[name].png)) throw new Error('no picture for ' + story + '/' + name);
    }
    stories.set(story, all);
  }
  if (!stories.size) throw new Error('no goldens in ' + from);
  rmSync(to, { recursive: true, force: true });
  for (const [story, all] of stories) {
    mkdirSync(join(to, story), { recursive: true });
    const names = Object.keys(all).sort();
    for (const n of names) cpSync(all[n].png, join(to, story, n + '.png'));
    writeFileSync(join(to, story, 'hashes.json'), JSON.stringify(Object.fromEntries(names.map((n) => [n, { sha: all[n].sha, w: all[n].w, h: all[n].h }])), null, 1) + '\n');
  }
  const old = goldenShas(before), now = goldenShas(to);
  return {
    total: now.size,
    added: [...now.keys()].filter((k) => !old.has(k)),
    changed: [...now.keys()].filter((k) => old.has(k) && old.get(k) !== now.get(k)),
    gone: [...old.keys()].filter((k) => !now.has(k))
  };
}

function main(argv) {
  const goldens = argv[0] === '--goldens';
  const [from, to] = goldens ? argv.slice(1) : argv;
  if (!from || !to) { console.error(USAGE); process.exit(2); }
  if (!goldens) {
    const s = mergeReports(resolve(from), resolve(to));
    console.log(`lab: ${s.failures} failures, ${s.warnings} warnings in ${s.states} states, merged into ${join(resolve(to), 'index.html')}`);
    for (const [a, n] of Object.entries(s.byArea)) console.log('  ' + a.padEnd(11) + n);
    return;
  }
  const g = mergeGoldens(resolve(from), resolve(to));
  const list = (title, names) => (names.length ? ['', title + ' (' + names.length + '):', ...names.map((n) => '- `' + n + '`')] : []);
  const text = [`### ${g.total} goldens taken`, '', `${g.changed.length} differ from tests/lab-golden, ${g.added.length} are new, ${g.gone.length} are no longer drawn.`, ...list('New', g.added), ...list('No longer drawn', g.gone)].join('\n') + '\n';
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(process.argv.slice(2)); } catch (e) { console.error('lab merge: ' + e.message); process.exit(2); }
}
