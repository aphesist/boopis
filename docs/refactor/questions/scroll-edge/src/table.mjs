#!/usr/bin/env node
/* The numbers table: medians over the rounds of run.mjs output (one JSON per round and engine), plus idle.json.
   node table.mjs RUNS_DIR > table.md   (RUNS_DIR holds r<round>-<engine>.json) */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2], OUT = join(dirname(fileURLToPath(import.meta.url)), '..');
const med = (a) => { const s = a.filter((x) => typeof x === 'number').sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const runs = {};
for (const f of readdirSync(dir).filter((f) => /^r\d+-.+\.json$/.test(f))) {
  const eng = f.replace(/^r\d+-|\.json$/g, ''), j = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  for (const [v, js] of Object.entries(j.variants)) for (const [n, c] of Object.entries(js)) {
    const t = c.timing; if (!t || t.error) continue;
    ((runs[eng] ??= {})[n] ??= {})[v] ??= [];
    runs[eng][n][v].push(t);
  }
}
const idle = existsSync(join(OUT, 'idle.json')) ? JSON.parse(readFileSync(join(OUT, 'idle.json'), 'utf8')) : [];
const WHERE = { j4: 'chat', j8: 'settings', j13: 'store' };
/* V=edge-blur,edge-c for L-scroll-10's table */
const V = (process.env.V || 'baseline,edge-strip,edge-mask,edge-blur').split(',');
console.log('| Journey | Engine | Treatment | runs | p95 ms | max ms | % over budget | >20 ms | G3 % frames moved | G3 max/median step | idle CPU % |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const n of ['j4', 'j8', 'j13']) for (const eng of ['chromium', 'webkit-cpu']) for (const v of V) {
  const r = runs[eng]?.[n]?.[v]; if (!r) continue;
  const g = (k) => med(r.map((t) => t[k])), g3 = (k) => med(r.map((t) => t.g3 && t.g3[k]));
  const kind = v === 'baseline' ? 'today' : v.replace('edge-', ''), id = idle.find((x) => x.where === WHERE[n] && x.kind === kind);
  const cpu = id ? med(eng === 'chromium' ? id.chromium : id.webkitCpu) : null;
  console.log(`| ${n.toUpperCase()} | ${eng} | ${v === 'baseline' ? 'today' : kind} | ${r.length} | ${g('p95')} | ${g('max')} | ${g('pctOver')} | ${g('over20')} | ${g3('sharePct')} | ${g3('maxOverMedian')} (${g3('maxStep')}/${g3('medianStep')} px) | ${cpu ?? 'unknown'} |`);
}
