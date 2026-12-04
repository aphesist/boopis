// node perf.mjs   needs KIT_DIR. Runs perf.html in WebKitGTK (CPU painting: WEBKIT_DISABLE_DMABUF_RENDERER=1, 2x) for each mode, REPEAT
// times, for two loads (the selection moving in six grids; half of 90 faces marked anew each frame), and prints the medians of the frame intervals.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { serve, HERE } from './lib.mjs';
const REPEAT = +(process.env.REPEAT ?? 3), TMP = process.env.TMP_DIR ?? '/tmp';
const { server, base } = await serve(process.env.KIT_DIR);
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const rows = [];
for (const load of ['move', 'all']) for (const m of (process.env.MODES ?? 'none,today,svg,morph,shadow,part').split(',')) {
  const runs = [];
  for (const probe of [0]) for (let r = 0; r < REPEAT; r++) {
    const out = path.join(TMP, `perf-${load}-${m}-${r}.json`);
    await new Promise((ok) => {
      const env = { ...process.env, WEBKIT_DISABLE_DMABUF_RENDERER: '1', GDK_SCALE: '2' };
      // async: the page is served by this same process
      const p = spawn('xvfb-run', ['-a', '-s', '-screen 0 2880x1800x24', '/usr/bin/python3.12', path.join(HERE, 'perf-webkit.py'), `${base}/perf.html?m=${m}&probe=${probe ? 1 : ''}&all=${load === 'all' ? 1 : ''}`, out], { env, stdio: ['ignore', 'ignore', 'inherit'] });
      p.on('exit', ok);
    });
    const j = JSON.parse(fs.readFileSync(out, 'utf8')); if (j.error) console.error(m, j.error); runs.push({ probe, ...j });
  }
  const a = runs;
  rows.push({ load, mode: m, fps: med(a.map((x) => x.fps)), p50: med(a.map((x) => x.p50)), p95: med(a.map((x) => x.p95)), max: med(a.map((x) => x.max)), engine: a[0]?.engine, orbs: a[0]?.orbs, faces: a[0]?.faces, filter: a[0]?.filter });
  console.log(JSON.stringify(rows.at(-1)));
}
server.close();
