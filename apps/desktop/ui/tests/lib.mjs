import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const { chromium } = require('playwright');
export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '..');
export const OUT = join(ROOT, 'test-results');
mkdirSync(OUT, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.map': 'application/json' };

/** build the app for the tests unless dist-e2e is newer than the sources */
export function buildE2E({ force = false } = {}) {
  const dist = join(ROOT, 'dist-e2e', 'index.html');
  const newest = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((m, d) => Math.max(m, d.isDirectory() ? newest(join(dir, d.name)) : statSync(join(dir, d.name)).mtimeMs), 0);
  if (!force && existsSync(dist) && statSync(dist).mtimeMs > Math.max(newest(join(ROOT, 'src')), statSync(join(ROOT, 'index.html')).mtimeMs)) return;
  execFileSync(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'e2e'], { cwd: ROOT, stdio: 'inherit' });
}

export function serve(mounts) {
  const server = createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    const m = Object.keys(mounts).sort((a, b) => b.length - a.length).find((k) => url.startsWith(k));
    if (!m) { res.writeHead(404); res.end(); return; }
    /* inside the mount or the mount itself: a sibling folder that shares its prefix is outside */
    const root = resolve(mounts[m]);
    let file = normalize(join(root, url.slice(m.length)));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, origin: 'http://127.0.0.1:' + server.address().port, close: () => new Promise((r) => server.close(r)) })));
}
export async function startServers() {
  buildE2E();
  return serve({ '/': join(ROOT, 'dist-e2e'), '/__frames/': join(ROOT, 'tests', 'fixtures', 'frames') });
}

export async function open(browser, o) {
  const ctx = await browser.newContext({ viewport: { width: o.w || 1440, height: o.h || 900 }, deviceScaleFactor: 1, reducedMotion: o.reduced ? 'reduce' : 'no-preference', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') page.errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => page.errors.push('pageerror: ' + e.message));
  const url = o.origin + '/index.html';
  const q = o.q ? '?' + o.q : '';
  await page.goto(url + q);
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* blocked */ } });
  await page.goto(url + q);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(o.settle || 700);
  /* the shell turns its motion off while it boots (`is-booting`, removed two frames after boot) and while the window resizes
     (`is-resizing`): a check that acts then sees no motion, so wait for both (a page still booting after 5 s is left as it is,
     for the boot check to report) */
  await page.waitForFunction(() => { const a = document.getElementById('hx-app'); return !a || !(a.classList.contains('is-booting') || a.classList.contains('is-resizing')); }, null, { timeout: 5000 }).catch(() => {});
  page.ctx = ctx;
  return page;
}
export const stateOf = (page) => page.evaluate(() => { const H = window.__hx; return { tab: H.state.tab, left: H.state.left, right: H.state.right, dock: H.state.dock }; });
