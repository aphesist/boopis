// node stills.mjs <ui dir> <out prefix>: Settings > Appearance from the lab story v7/settings, dark (catalog) and light (bone), 2x.
import { createServer } from 'node:http'; import { existsSync, statSync, readFileSync } from 'node:fs'; import { join, normalize } from 'node:path';
import { createRequire } from 'node:module';
const UI = process.argv[2], OUT = process.argv[3];
const { labRoute, typeOf } = await import(join(UI, 'tests/lab/serve.mjs'));
const { chromium } = createRequire(join(UI, 'package.json'))('playwright');
const DIST = join(UI, 'dist-e2e');
const srv = createServer((req, res) => { const r = labRoute(req.url); if (r) { res.writeHead(r[0], { 'content-type': r[1] }); res.end(r[2]); return; }
  let f = normalize(join(DIST, decodeURIComponent((req.url || '/').split('?')[0]))); if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': typeOf(f) }); res.end(readFileSync(f)); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const b = await chromium.launch();
for (const [name, preset] of [['dark', 'catalog'], ['light', 'bone']]) {
  const p = await b.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  await p.goto('http://127.0.0.1:' + srv.address().port + '/lab.html?frame=1&story=v7%2Fsettings&state=appearance&preset=' + preset);
  await p.waitForFunction(() => document.documentElement.dataset.labReady, null, { timeout: 60000 }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(800);
  await p.screenshot({ path: OUT + '-' + name + '.png' }); await p.close();
}
await b.close(); srv.close();
