#!/usr/bin/env node
/* Stills, clip and idle CPU for L-scroll-7, from the same variant code the perf runs inject (tests/perf/edge-variants.mjs).
   Run from apps/desktop/ui: node ../../../docs/refactor/questions/scroll-edge/src/stills.mjs stills|clip|idle */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startServers } from '../../../../../apps/desktop/ui/tests/lib.mjs';
import { EDGE_VARIANTS } from '../../../../../apps/desktop/ui/tests/perf/edge-variants.mjs';

const SRC = dirname(fileURLToPath(import.meta.url)), OUT = join(SRC, '..');
const TMP = process.env.PE_TMP || join(OUT, '.tmp'); mkdirSync(TMP, { recursive: true });
const W = 1800, H = 1125, KINDS = ['strip', 'mask', 'blur'], WHERE = ['chat', 'settings', 'store'];
const STAGE = readFileSync(join(SRC, 'stage.js'), 'utf8');
const what = process.argv[2] || 'stills';
const srv = await startServers();
const url = srv.origin + '/index.html';
const booted = () => window.__hx && document.querySelector('#hx-dock .k7-dock__row') && !document.getElementById('hx-app').classList.contains('is-booting');
const pageScript = (kind, where, theme) => (kind === 'today' ? '' : EDGE_VARIANTS['edge-' + kind].js) + '\n' + STAGE + `\nreturn await window.__peStage(${JSON.stringify(where)}, ${JSON.stringify(theme || '')});`;

async function chromiumShot(browser, kind, where, theme, out) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(url); await page.waitForFunction(booted, null, { timeout: 30000 }); await page.waitForTimeout(800);
  const rect = await page.evaluate((s) => (0, eval)('(async () => {' + s + '})()'), pageScript(kind, where, theme));
  await page.waitForTimeout(600);
  await page.screenshot({ path: out + '.png' });
  await ctx.close();
  return rect;
}
function webkitRun(kind, where, theme, out, extra = []) {
  writeFileSync(out + '.js', pageScript(kind, where, theme));
  return new Promise((done, fail) => {
    const env = { ...process.env, GDK_SCALE: '2', GDK_DPI_SCALE: '1', NO_AT_BRIDGE: '1', WEBKIT_DISABLE_DMABUF_RENDERER: '1' };
    const p = spawn('xvfb-run', ['-a', '-s', `-screen 0 ${W * 2}x${H * 2}x24`, '/usr/bin/python3.12', join(SRC, 'wkshot.py'), url, out + '.js', out, String(W), String(H), ...extra], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', (d) => { err += d; });
    p.on('close', () => { try { const j = JSON.parse(readFileSync(out + '.json', 'utf8')); if (j.err) fail(new Error(j.err)); else done(j); } catch (e) { fail(new Error(err.slice(-800) || String(e))); } });
  });
}
/* crops of the two edges from a full 2x screenshot, labelled, one PNG (compose.py) */
function compose(shot, rect, label, out) {
  execFileSync('/usr/bin/python3.12', [join(SRC, 'compose.py'), shot, JSON.stringify(rect), label, out], { stdio: 'inherit' });
}

if (what === 'stills') {
  const browser = await chromium.launch();
  for (const where of WHERE) for (const kind of KINDS) {
    const tmp = join(TMP, `cr-${where}-${kind}`);
    const rect = await chromiumShot(browser, kind, where, 'dark', tmp);
    compose(tmp + '.png', rect, `${where}, ${kind}, dark, chromium`, join(OUT, `${where}-${kind}.png`));
  }
  for (const kind of ['blur']) {   /* one light still: the blur on the chat */
    const tmp = join(TMP, `cr-chat-${kind}-light`);
    const rect = await chromiumShot(browser, kind, 'chat', 'light', tmp);
    compose(tmp + '.png', rect, `chat, ${kind}, light, chromium`, join(OUT, `chat-${kind}-light.png`));
  }
  await browser.close();
  /* the owner's path: what WebKitGTK with the CPU painting draws for the blur */
  for (const where of WHERE) {
    const tmp = join(TMP, `wk-${where}-blur`);
    const { r } = await webkitRun('blur', where, 'dark', tmp);
    compose(tmp + '.png', r, `${where}, blur, dark, webkit-cpu (WebKitGTK 2.52, no GL)`, join(OUT, `${where}-blur-webkit-cpu.png`));
  }
}

if (what === 'idle') {
  /* CPU of the whole engine (every process under it) over 10 s, a still scroller mid-content with both edges showing, orbs still */
  const rows = [];
  for (const where of WHERE) for (const kind of ['today', ...KINDS]) {
    const tmp = join(TMP, `idle-${where}-${kind}`);
    const wk = [];
    for (let i = 0; i < 3; i++) wk.push((await webkitRun(kind, where, 'dark', tmp, ['--cpu', '10'])).cpuPct);
    const cr = [];
    for (let i = 0; i < 3; i++) cr.push(await chromiumIdle(kind, where));
    rows.push({ where, kind, webkitCpu: wk, chromium: cr });
    console.log(where, kind, 'webkit-cpu', wk, 'chromium', cr);
  }
  writeFileSync(join(OUT, 'idle.json'), JSON.stringify(rows, null, 1));
}
/* Chromium's processes under a fresh browser (the launcher's tree), the same 10 s window */
async function chromiumIdle(kind, where) {
  const server = await chromium.launchServer(), browser = await chromium.connect(server.wsEndpoint());
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(url); await page.waitForFunction(booted, null, { timeout: 30000 }); await page.waitForTimeout(800);
  await page.evaluate((s) => (0, eval)('(async () => {' + s + '})()'), pageScript(kind, where, 'dark'));
  await page.waitForTimeout(1500);
  const root = server.process().pid, c0 = ticksUnder(root), t0 = performance.now();
  await page.waitForTimeout(10000);
  const pct = +(100 * (ticksUnder(root) - c0) / 100 / ((performance.now() - t0) / 1000)).toFixed(2);   /* CLK_TCK is 100 on Linux */
  await browser.close(); await server.close();
  return pct;
}
function ticksUnder(root) {
  const kids = new Map();
  for (const line of execFileSync('ps', ['-e', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number); if (!kids.has(ppid)) kids.set(ppid, []); kids.get(ppid).push(pid);
  }
  let total = 0; const todo = [root];
  while (todo.length) {
    const p = todo.pop();
    try { const st = readFileSync(`/proc/${p}/stat`, 'utf8').split(')').pop().trim().split(/\s+/); total += +st[11] + +st[12]; } catch { /* gone */ }
    todo.push(...(kids.get(p) || []));
  }
  return total;
}

if (what === 'clip') {
  /* a fixed clock (scrollTop per 1/60 s, then a screenshot) so the clip shows the look while moving; Chromium, because the blur
     does not draw in webkit-cpu */
  const browser = await chromium.launch();
  const frames = {};
  for (const kind of ['blur', 'strip']) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(url); await page.waitForFunction(booted, null, { timeout: 30000 }); await page.waitForTimeout(800);
    const rect = await page.evaluate((s) => (0, eval)('(async () => {' + s + '})()'), pageScript(kind, 'chat', 'dark'));
    const dir = join(TMP, 'clip-' + kind); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    const N = 150, y0 = rect.scrollTop;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), e = 0.5 - 0.5 * Math.cos(2 * Math.PI * u);   /* 0 to 1 and back */
      await page.evaluate((y) => { const s = document.querySelector('#hx-view-session .ss-scroll'); s.scrollTop = y; s.dispatchEvent(new Event('scroll')); }, Math.round(y0 - 350 + 700 * e));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.screenshot({ path: join(dir, String(i).padStart(4, '0') + '.png'), clip: { x: rect.left, y: 0, width: rect.right - rect.left, height: H } });
    }
    frames[kind] = dir; frames.rect = rect;
    await ctx.close();
  }
  await browser.close();
  const out = join(OUT, 'chat-blur-vs-strip.mp4');
  const lab = (t) => `drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='${t}':x=16:y=12:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=6`;
  /* only the two edges matter: 140 px under the top edge and 140 px over the composer, at 1x, stacked; blur left, strip right */
  const r = frames.rect, B = 140, cut = (i, y, o) => `[${i}]crop=iw:${B * 2}:0:${Math.round(y * 2)},scale=iw/2:-2[${o}]`;
  const one = (i, t) => `[${i}]split[${i}a][${i}b];${cut(i + 'a', r.top, 't' + i)};${cut(i + 'b', r.bottom - B, 'b' + i)};[t${i}]pad=iw:ih+8:0:0:0x282828[tp${i}];[tp${i}][b${i}]vstack,${lab(t)}[v${i}]`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '60', '-i', join(frames.blur, '%04d.png'), '-framerate', '60', '-i', join(frames.strip, '%04d.png'),
    '-filter_complex', `${one(0, 'blur')};${one(1, 'strip')};[v0]pad=iw+8:ih:0:0:0x282828[v0p];[v0p][v1]hstack=inputs=2,format=yuv420p[v]`,
    '-map', '[v]', '-r', '60', '-c:v', 'libx264', '-preset', 'slow', '-crf', '34', '-movflags', '+faststart', out], { stdio: 'inherit' });
}
await srv.close();
