// node webkit-still.mjs   needs KIT_DIR and TMP_DIR. Draws perf.html (?still=1: every shape selected) in WebKitGTK on the CPU path for
// each way of drawing D, grabs the screen, and writes ../q10-d-webkit.png (webkit-compose.py labels and joins the three).
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { serve, HERE, OUT } from './lib.mjs';
const TMP = process.env.TMP_DIR, MODES = ['shadow', 'morph', 'svg'];
const { server, base } = await serve(process.env.KIT_DIR);
for (const m of MODES) await new Promise((ok) => {
  const p = spawn('xvfb-run', ['-a', '-s', '-screen 0 2880x1800x24', '/usr/bin/python3.12', path.join(HERE, 'perf-webkit.py'), `${base}/perf.html?m=${m}&n=1&still=1`, path.join(TMP, `wk-${m}.json`), path.join(TMP, `wk-${m}.png`)],
    { env: { ...process.env, WEBKIT_DISABLE_DMABUF_RENDERER: '1', GDK_SCALE: '2' }, stdio: ['ignore', 'ignore', 'inherit'] });
  p.on('exit', ok);
});
server.close();
spawnSync('python3', ['-I', path.join(HERE, 'webkit-compose.py'), ...MODES.map((m) => path.join(TMP, `wk-${m}.png`)), path.join(OUT, 'q10-d-webkit.png')], { stdio: 'inherit' });
