const { readFileSync, existsSync } = await import('node:fs');
const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
const st = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? `${q(s, 0.5)} [${q(s, 0.25)}-${q(s, 0.75)}]` : '-'; };
const mw = (a, b) => { const all = [...a.map((v) => [v, 0]), ...b.map((v) => [v, 1])].sort((x, y) => x[0] - y[0]); const rk = []; for (let i = 0; i < all.length;) { let k = i; while (k + 1 < all.length && all[k + 1][0] === all[i][0]) k++; for (let m = i; m <= k; m++) rk[m] = (i + k) / 2 + 1; i = k + 1; } let R1 = 0; all.forEach((x, i) => { if (x[1] === 0) R1 += rk[i]; }); const n1 = a.length, n2 = b.length, U = R1 - n1 * (n1 + 1) / 2; return ((U - n1 * n2 / 2) / Math.sqrt(n1 * n2 * (n1 + n2 + 1) / 12)).toFixed(2); };
for (const j of ['j6', 'j7']) {
  const R = { base: [], head: [] };
  for (const s of ['base', 'head']) for (let r = 1; r <= 12; r++) { const f = new URL(`${s}-${r}/journeys-chromium.json`, import.meta.url); if (!existsSync(f)) continue; const v = JSON.parse(readFileSync(f)).variants.baseline[j]; if (v && v.timing && v.timing.runs) R[s].push(v.timing); }
  for (const [k, f] of [['long task', (x) => x.long?.max ?? 0], ['max frame', (x) => x.max], ['over20', (x) => x.over20], ['pctOver', (x) => x.pctOver], ['p95', (x) => x.p95]]) {
    const a = R.base.map(f), b = R.head.map(f);
    console.log(`${j} | ${k} | base ${st(a)} | head ${st(b)} | z ${mw(a, b)} | n ${a.length}/${b.length}`);
  }
}
