#!/usr/bin/env node
/* P3 scroll: before and after stills of every migrated scroller, in Chromium and in webkit-cpu (WebKitGTK with the DMABUF renderer off),
   2x, the bar held showing. The before build is a dist-e2e of the base commit.
   Run from apps/desktop/ui: node ../../../docs/refactor/evidence/p3-scroll/src/stills.mjs --before /path/to/dist-before [--scenes a,b] [--engines chromium,webkit-cpu] */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildE2E, chromium, ROOT, serve, V6 } from '../../../../../apps/desktop/ui/tests/lib.mjs';

const SRC = dirname(fileURLToPath(import.meta.url)), OUT = join(SRC, '..');
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const BEFORE = opt('before', ''); if (!BEFORE) { console.error('--before DIR (a dist-e2e of the base commit)'); process.exit(2); }
const SCENES = opt('scenes', 'chat-start,chat-middle,chat-end,chatbar-middle,chatbar-end,settings-middle,store-middle,palette-middle,dock-middle').split(',');
const ENGINES = opt('engines', 'chromium,webkit-cpu').split(',');
const TMP = process.env.P3_TMP || join(OUT, '.tmp'); mkdirSync(TMP, { recursive: true });
const W = 1800, H = 1125, STAGE = readFileSync(join(SRC, 'stage.js'), 'utf8');
const WKSHOT = join(SRC, '..', '..', '..', 'questions', 'scroll-edge', 'src', 'wkshot.py');
buildE2E();
const fonts = join(ROOT, 'node_modules', '@fontsource');
const mounts = (dist) => ({ '/': dist, '/v6/': V6, '/__fonts/': fonts });
const servers = { before: await serve(mounts(BEFORE)), after: await serve(mounts(join(ROOT, 'dist-e2e'))) };
const booted = () => window.__hx && document.querySelector('#hx-dock .k7-dock__row') && !document.getElementById('hx-app').classList.contains('is-booting');
const body = (scene) => STAGE + `\nreturn await window.__p3Stage(${JSON.stringify(scene)});`;

async function chromiumShot(browser, url, scene, out) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(url); await page.waitForFunction(booted, null, { timeout: 30000 }); await page.waitForTimeout(800);
  const r = await page.evaluate((s) => (0, eval)('(async () => {' + s + '})()'), body(scene));
  await page.waitForTimeout(600);
  await page.screenshot({ path: out + '.png' });
  await ctx.close();
  return r;
}
function webkitShot(url, scene, out) {
  writeFileSync(out + '.js', body(scene));
  return new Promise((done, fail) => {
    const env = { ...process.env, GDK_SCALE: '2', GDK_DPI_SCALE: '1', NO_AT_BRIDGE: '1', WEBKIT_DISABLE_DMABUF_RENDERER: '1' };
    const p = spawn('xvfb-run', ['-a', '-s', `-screen 0 ${W * 2}x${H * 2}x24`, '/usr/bin/python3.12', WKSHOT, url, out + '.js', out, String(W), String(H)], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', (d) => { err += d; });
    p.on('close', () => { try { const j = JSON.parse(readFileSync(out + '.json', 'utf8')); if (j.err) fail(new Error(j.err)); else done(j.r); } catch (e) { fail(new Error(err.slice(-800) || String(e))); } });
  });
}
const browser = ENGINES.includes('chromium') ? await chromium.launch() : null;
for (const engine of ENGINES) for (const scene of SCENES) {
  const t = (k) => join(TMP, `${engine}-${scene}-${k}`), shots = {};
  for (const k of ['before', 'after']) {
    const url = servers[k].origin + '/index.html';
    try { shots[k] = engine === 'chromium' ? await chromiumShot(browser, url, scene, t(k)) : await webkitShot(url, scene, t(k)); }
    catch (e) { console.error(engine, scene, k, 'failed:', String(e.message).split('\n')[0]); shots[k] = null; }
  }
  if (!shots.before || !shots.after) continue;
  const reg = { ...shots.after, left: Math.min(shots.before.left, shots.after.left), right: Math.max(shots.before.right, shots.after.right), top: Math.min(shots.before.top, shots.after.top), bottom: Math.max(shots.before.bottom, shots.after.bottom) };
  const out = join(OUT, `${scene}-${engine}.png`);
  execFileSync('/usr/bin/python3.12', [join(SRC, 'side.py'), t('before') + '.png', t('after') + '.png', JSON.stringify(reg), `${scene}, dark, ${engine}, 2x`, out], { stdio: 'inherit' });
  console.log(engine, scene, JSON.stringify({ look: shots.after.look, overflowBefore: shots.before.overflow, overflowAfter: shots.after.overflow }));
}
await browser?.close(); await servers.before.close(); await servers.after.close();
