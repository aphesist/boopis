// A press clip: each control forced :active at 0.15 s and released at 0.55 s, every CSS transition paused and stepped at 60 fps; then the
// same press at 1/4 speed. node press.mjs <kit dir> <out.mp4>
import { serve } from './serve.mjs'; import { createRequire } from 'node:module'; import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const require = createRequire(new URL('../../../../../apps/desktop/ui/package.json', import.meta.url).pathname); const { chromium } = require('playwright');
const { s, base } = await serve(process.argv[2], new URL('.', import.meta.url).pathname);
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 720, height: 130 }, deviceScaleFactor: 1 })).newPage();
await p.goto(base + '/press.html'); await p.waitForFunction(() => window.ready); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
const cdp = await p.context().newCDPSession(p); await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
const doc = await cdp.send('DOM.getDocument', { depth: -1 });
const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: doc.root.nodeId, selector: '#s .k7-btn, #s .k7-chip, #s .k7-ib, #s .k7-tiles__lab' });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'press-')); let n = 0;
async function pass(slow, label) {
  let pressed = false, t0 = 0;
  for (let T = 0; T <= 0.9 + 1e-9; T += 1 / (60 * slow)) {
    const want = T >= 0.15 && T < 0.55;
    if (want !== pressed) {
      pressed = want; t0 = T;
      for (const id of nodeIds) await cdp.send('CSS.forcePseudoState', { nodeId: id, forcedPseudoClasses: want ? ['active'] : [] });
      await p.evaluate(() => { for (const a of document.getAnimations()) a.pause(); });
    }
    await p.evaluate(([dt, label]) => { for (const a of document.getAnimations()) a.currentTime = dt; document.getElementById('t').textContent = label; }, [(T - t0) * 1000, label + '  t ' + (T * 1000).toFixed(0) + ' ms']);
    await p.screenshot({ path: dir + '/' + String(n++).padStart(5, '0') + '.png' });
  }
}
await pass(1, 'press .96 over 120 ms (--dur-1), any input; real time'); await pass(4, 'the same press at 1/4 speed');
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '60', '-i', dir + '/%05d.png', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '28', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', process.argv[3]], { stdio: 'inherit' });
fs.rmSync(dir, { recursive: true }); await b.close(); s.close();
console.log(n, 'frames', (fs.statSync(process.argv[3]).size / 1024).toFixed(0) + ' KB', r.status);
