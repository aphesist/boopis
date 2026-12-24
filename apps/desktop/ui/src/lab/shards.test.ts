import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { manifest } from './registry';
import { goldenSlug, parseShard, takeShard } from '../../tests/lab/shard.mjs';
import { mergeGoldens, mergeReports, mergeRuns, type ShardRun } from '../../tests/lab/merge.mjs';
import { sameComponent, type Drawn, type Finding } from '../../tests/lab/same-component.mjs';

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lab-shards-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const finding = (story: string, check: string, over: Partial<Finding> = {}): Finding => ({ story, state: 'typical', area: 'components', kind: 'component', check, msg: 'x', severity: 'fail', el: '', crop: null, board: null, where: [], ...over });
const drawn = (k: number, geom: string, allowed = false): Drawn => ({ k, cls: 'kit dock', geom, el: '.dock', story: 'kit/s' + k, state: 'typical', area: 'components', kind: 'component', board: null, allowed });
const run = (shard: number, of: number, all: Drawn[], over: Partial<ShardRun> = {}): ShardRun => {
  const mine = takeShard(all, { shard, of });
  return { shard, of, selected: all.length, generated: '2026-12-23T00:00:0' + shard + 'Z', seconds: shard * 10, themes: ['dark', 'light'], widths: [1440], area: null, story: null, update: false, rows: mine.map(({ k, story, state }) => ({ k, story, state })), findings: [], static: [], drawn: mine, ...over };
};
const save = (r: ShardRun): void => { const d = join(dir, 'in', 'lab-shard-report-' + r.shard); mkdirSync(join(d, 'crops'), { recursive: true }); writeFileSync(join(d, 'crops', '1.png'), String(r.shard)); writeFileSync(join(d, 'shard.json'), JSON.stringify(r)); };

describe('the list the lab and the checker walk', () => {
  it('a kit component\'s stories sort as if they stood in stories/kit/, whatever folder holds them', () => {
    const areas = [...new Set(manifest().map((r) => r.story.split('/')[0]))];
    expect(areas.slice(areas.indexOf('kit') - 1, areas.indexOf('kit') + 2)).toEqual(['composer', 'kit', 'pages']);
    const runs = manifest().filter((r, i, all) => r.story.split('/')[0] !== all[i - 1]?.story.split('/')[0]).map((r) => r.story.split('/')[0]);
    expect(runs.filter((x) => x === 'kit')).toHaveLength(1);
  });
  it('the fixtures the kit\'s stories and its article share import nothing', () => {
    expect(readFileSync(join(__dirname, 'kit-fixtures.ts'), 'utf8')).not.toMatch(/^import\b/m);
  });
});

describe('the split', () => {
  it('gives every state of a story a golden name of its own', () => {
    const names = manifest().map((r) => r.story + ' ' + goldenSlug(r.state));
    const twice = names.filter((n, i) => names.indexOf(n) !== i);
    expect(twice).toEqual([]);
  });
  it('puts every state of the real manifest in exactly one shard, evenly, for 1 to 8 shards', () => {
    const keys = manifest().map((r) => r.story + '|' + r.state);
    expect(keys.length).toBeGreaterThan(100);
    expect(new Set(keys).size).toBe(keys.length);
    for (let of = 1; of <= 8; of++) {
      const shards = Array.from({ length: of }, (_, i) => takeShard(keys, { shard: i + 1, of }));
      expect(shards.flat().sort()).toEqual([...keys].sort());
      const sizes = shards.map((s) => s.length);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    }
  });
  it('takes i/n with 1 <= i <= n and nothing else', () => {
    expect(parseShard('2/4')).toEqual({ shard: 2, of: 4 });
    for (const bad of ['', '0/4', '5/4', '2', '2/', 'a/b', '1/0']) expect(parseShard(bad), bad).toBeNull();
  });
});

describe('the merged report', () => {
  const all = [drawn(0, 'A'), drawn(1, 'B'), drawn(2, 'A'), drawn(3, 'A'), drawn(4, 'A'), drawn(5, 'C', true)];

  it('compares components across shards as one run does, though no shard alone shows the odd one', () => {
    const whole = sameComponent(all, 'dark');
    expect(whole.map((f) => f.story)).toEqual(['kit/s1']);
    expect(mergeRuns([run(2, 3, all), run(1, 3, all), run(3, 3, all)]).findings).toEqual(whole.map((f) => ({ ...f, boardShot: null })));
  });
  it('recomputes the tables and keeps each shard\'s pictures apart', () => {
    save(run(1, 2, all, { findings: [finding('kit/s0', 'axe', { crop: 'crops/1.png' })], static: [{ area: 'dock', check: 'tokens.static', file: 'a.css', line: 1, msg: 'm', snippet: '' }] }));
    save(run(2, 2, all, { findings: [finding('kit/s1', 'axe', { crop: 'crops/1.png', area: 'dock' })] }));
    const s = mergeReports(join(dir, 'in'), join(dir, 'out'));
    expect([s.states, s.stories, s.seconds, s.failures]).toEqual([6, 6, 20, 4]);
    expect(s.byArea).toEqual({ components: 2, dock: 2 });
    expect(s.byCheck).toEqual({ axe: 2, 'same-component': 1, 'tokens.static': 1 });
    expect(s.byAreaCheck).toEqual({ components: { axe: 1, 'same-component': 1 }, dock: { axe: 1, 'tokens.static': 1 } });
    expect(s.findings.filter((f) => f.crop).map((f) => readFileSync(join(dir, 'out', f.crop ?? ''), 'utf8'))).toEqual(['1', '2']);
  });
  it('is refused when a shard or a state is missing, and leaves no report', () => {
    save(run(1, 2, all));
    expect(() => mergeReports(join(dir, 'in'), join(dir, 'out'))).toThrow('shards 1 of 2');
    expect(existsSync(join(dir, 'out'))).toBe(false);
    const short = run(2, 2, all);
    expect(() => mergeRuns([run(1, 2, all), { ...short, rows: short.rows.slice(1) }])).toThrow('5 states in the shards, 6 selected');
  });
});

describe('re-taken goldens', () => {
  const put = (root: string, story: string, shas: Record<string, string>): void => {
    mkdirSync(join(dir, root, story), { recursive: true });
    for (const n of Object.keys(shas)) writeFileSync(join(dir, root, story, n + '.png'), n);
    writeFileSync(join(dir, root, story, 'hashes.json'), JSON.stringify(Object.fromEntries(Object.entries(shas).map(([n, sha]) => [n, { sha, w: 8, h: 8 }]))));
  };
  it('joins a story whose states fell in different shards, and says what is new, changed and gone', () => {
    put('in/lab-goldens-1', 'kit__a', { 'z@dark': '1' });
    put('in/lab-goldens-2', 'kit__a', { 'b@dark': '2' });
    put('old', 'kit__a', { 'z@dark': '0', 'c@dark': '3' });
    expect(mergeGoldens(join(dir, 'in'), join(dir, 'out'), join(dir, 'old'))).toEqual({ total: 2, added: ['kit__a/b@dark'], changed: ['kit__a/z@dark'], gone: ['kit__a/c@dark'] });
    expect(Object.keys(JSON.parse(readFileSync(join(dir, 'out', 'kit__a', 'hashes.json'), 'utf8')) as object)).toEqual(['b@dark', 'z@dark']);
    expect(readdirSync(join(dir, 'out', 'kit__a')).sort()).toEqual(['b@dark.png', 'hashes.json', 'z@dark.png']);
  });
  it('refuses a state two shards took', () => {
    put('in/lab-goldens-1', 'kit__a', { 'z@dark': '1' });
    put('in/lab-goldens-2', 'kit__a', { 'z@dark': '1' });
    expect(() => mergeGoldens(join(dir, 'in'), join(dir, 'out'), join(dir, 'old'))).toThrow('in two shards');
  });
});
