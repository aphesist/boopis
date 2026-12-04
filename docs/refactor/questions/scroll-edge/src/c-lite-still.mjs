#!/usr/bin/env node
/* L-scroll-10: the chat's edges with C, lighter C and A side by side, the same frame and scroll position, Chromium at 2x.
   Run from apps/desktop/ui: node ../../../docs/refactor/questions/scroll-edge/src/c-lite-still.mjs */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startServers } from '../../../../../apps/desktop/ui/tests/lib.mjs';
import { EDGE_VARIANTS } from '../../../../../apps/desktop/ui/tests/perf/edge-variants.mjs';

const SRC = dirname(fileURLToPath(import.meta.url)), OUT = join(SRC, '..');
const TMP = process.env.PE_TMP || join(OUT, '.tmp'); mkdirSync(TMP, { recursive: true });
const STAGE = readFileSync(join(SRC, 'stage.js'), 'utf8');
const KINDS = [['c', 'C: 1, 2, 4, 8 px masked'], ['c-lite', 'lighter C: 1, 2, 4 px masked'], ['blur', 'A: nested 1, 1.5, 2, 3 px']];
const srv = await startServers(), browser = await chromium.launch();
const booted = () => window.__hx && document.querySelector('#hx-dock .k7-dock__row') && !document.getElementById('hx-app').classList.contains('is-booting');
const shots = [];
let y = null;
for (const [kind] of KINDS) {
  const ctx = await browser.newContext({ viewport: { width: 1800, height: 1125 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(srv.origin + '/index.html'); await page.waitForFunction(booted, null, { timeout: 30000 }); await page.waitForTimeout(800);
  /* the first run finds a position where text crosses both edges; the others take the same one */
  const rect = await page.evaluate((s) => (0, eval)('(async () => {' + s + '})()'), EDGE_VARIANTS['edge-' + kind].js + '\n' + STAGE + `
    const r = await window.__peStage('chat', 'dark'); const sc = document.querySelector('#hx-view-session .ss-scroll');
    if (${JSON.stringify(y)} !== null) { sc.scrollTop = ${JSON.stringify(y)}; await new Promise((d) => setTimeout(d, 900)); }
    return { ...r, scrollTop: sc.scrollTop };`);
  y ??= rect.scrollTop;
  const png = join(TMP, `cl-${kind}.png`);
  await page.screenshot({ path: png });
  shots.push([png, rect]);
  await ctx.close();
}
await browser.close(); await srv.close();
const out = join(OUT, 'chat-c-lite-a.png');
execFileSync('/usr/bin/python3.12', [join(SRC, 'side.py'), out, JSON.stringify(shots.map(([png, r], i) => ({ png, r, label: KINDS[i][1] })))], { stdio: 'inherit' });
console.log(out, Math.round(statSync(out).size / 1024) + ' KB', 'scrollTop', y);
