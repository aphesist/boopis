// Shared helpers for the q7-q9 renders: a static server, the browser, and a frame-stepped clip recorder.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

export const HERE = path.dirname(new URL(import.meta.url).pathname);
export const OUT = path.resolve(HERE, '..');
export const UI = path.resolve(HERE, '../../../../../apps/desktop/ui');
const require = createRequire(UI + '/package.json');
export const { chromium } = require('playwright');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.map': 'application/json', '.svg': 'image/svg+xml' };

// Serves /kit/ (the built kit), /fonts/ (@fontsource) and / (this folder).
export function serve(kitDir) {
  const roots = [['/kit/', kitDir], ['/fonts/', path.join(UI, 'node_modules/@fontsource')], ['/', HERE]];
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    for (const [prefix, dir] of roots) {
      if (!url.startsWith(prefix)) continue;
      const file = path.join(dir, url.slice(prefix.length));
      if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) continue;
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }
    res.writeHead(404); res.end('not found');
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, base: 'http://127.0.0.1:' + server.address().port })));
}

export async function open(browser, base, page, { width, height, scale = 2 }) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.error('pageerror', e.message));
  await p.goto(base + '/' + page);
  await p.waitForFunction(() => window.ready === true);
  await p.evaluate(() => document.fonts.ready);
  return { ctx, p };
}

export async function still(p, file, selector = '#shot') {
  await p.locator(selector).screenshot({ path: file, type: 'png' });
}

// Records a clip. The page gives window.frame(T) (set the DOM for sim time T seconds; returns
// {hover:[i], active:[i]} indexes into [data-hv]) and window.stepAnim(T) (pause every animation, seek it).
// Frames before `from` step at 1/60 s unseen; frames from `from` to `to` step at 1/(60*slow) s and are shot.
export async function clip(p, { out, from = 0, to, slow = 1, crf = 26, selector = '#shot', tmp }) {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const doc = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: doc.root.nodeId, selector: '[data-hv]' });
  const forced = new Map();
  const force = async (i, states) => {
    const key = states.join();
    if ((forced.get(i) ?? '') === key) return;
    forced.set(i, key);
    await cdp.send('CSS.forcePseudoState', { nodeId: nodeIds[i], forcedPseudoClasses: states });
  };
  const box = await p.locator(selector).boundingBox();
  const dir = fs.mkdtempSync(path.join(tmp, 'frames-'));
  const dt0 = 1 / 60, dt1 = 1 / (60 * slow);
  let n = 0, T = 0;
  const step = async (shoot) => {
    const r = await p.evaluate((t) => window.frame(t), T);
    for (let i = 0; i < nodeIds.length; i++) await force(i, [r.hover.includes(i) && 'hover', r.active.includes(i) && 'active'].filter(Boolean));
    await p.evaluate((t) => window.stepAnim(t), T);
    if (shoot) await p.screenshot({ path: path.join(dir, String(n++).padStart(5, '0') + '.png'), clip: box });
  };
  while (T < from - 1e-9) { await step(false); T += dt0; }
  T = from;
  while (T <= to + 1e-9) { await step(true); T += dt1; }
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '60', '-i', path.join(dir, '%05d.png'), '-c:v', 'libx264', '-preset', 'veryslow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out], { stdio: 'inherit' });
  if (r.status) throw new Error('ffmpeg failed');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(path.basename(out), n + ' frames', (fs.statSync(out).size / 1024).toFixed(0) + ' KB');
}

// Browser-side helpers, injected into a page by import: see shell.js.
