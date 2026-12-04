#!/usr/bin/env node
/* L-scroll-11's before and after: today's edges, then the kit's ScrollFrame put around the same scroller (variant edge-frame), in
   webkit-cpu at 2x, the bar held showing. Run from apps/desktop/ui: node ../../../docs/refactor/questions/scroll-edge/src/frame-shots.mjs */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServers } from '../../../../../apps/desktop/ui/tests/lib.mjs';
import { EDGE_VARIANTS } from '../../../../../apps/desktop/ui/tests/perf/edge-variants.mjs';

const SRC = dirname(fileURLToPath(import.meta.url)), OUT = join(SRC, '..');
const TMP = process.env.PE_TMP || join(OUT, '.tmp'); mkdirSync(TMP, { recursive: true });
const W = 1800, H = 1125, STAGE = readFileSync(join(SRC, 'stage.js'), 'utf8');
const SEL = { chat: '#hx-view-session .ss-scroll', settings: '#hx-settings-page', store: '#hx-store .k7-dialog__body' };
const srv = await startServers();
const url = srv.origin + '/index.html';
/* the stage (the middle, or the start or end), the bar held showing, then the scroller's whole width and what the frame reports */
const script = (kind, where, pos) => (kind === 'frame' ? EDGE_VARIANTS['edge-frame'].js : '') + '\n' + STAGE + `
const res = await window.__peStage(${JSON.stringify(where)}, 'dark');
const sc = document.querySelector(${JSON.stringify(SEL[where])});
if (${JSON.stringify(pos)} !== 'middle') { sc.scrollTop = ${JSON.stringify(pos)} === 'start' ? 0 : sc.scrollHeight; await new Promise((d) => setTimeout(d, 1000)); }
sc.setAttribute('data-scrolling', ''); sc.style.setProperty('--sb-a', '1');
await new Promise((d) => setTimeout(d, 600));
const r = sc.getBoundingClientRect();
const f = document.querySelector(${JSON.stringify(SEL[where])}).parentElement.closest('.k7-sframe');
return { ...res, left: r.left, right: r.right, sbottom: r.bottom, look: document.documentElement.dataset.edgeLook || null,
  flags: f ? [f.hasAttribute('data-more-top'), f.hasAttribute('data-more-bottom')] : null };`;

function webkitRun(kind, where, out, pos = 'middle') {
  writeFileSync(out + '.js', script(kind, where, pos));
  return new Promise((done, fail) => {
    const env = { ...process.env, GDK_SCALE: '2', GDK_DPI_SCALE: '1', NO_AT_BRIDGE: '1', WEBKIT_DISABLE_DMABUF_RENDERER: '1' };
    const p = spawn('xvfb-run', ['-a', '-s', `-screen 0 ${W * 2}x${H * 2}x24`, '/usr/bin/python3.12', join(SRC, 'wkshot.py'), url, out + '.js', out, String(W), String(H)], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', (d) => { err += d; });
    p.on('close', () => { try { const j = JSON.parse(readFileSync(out + '.json', 'utf8')); if (j.err) fail(new Error(j.err)); else done(j); } catch (e) { fail(new Error(err.slice(-800) || String(e))); } });
  });
}
const LABEL = { today: 'before: today', frame: 'after: ScrollFrame' };
/* the chat's start and end, after only: an edge shows only where content lies beyond */
const ENDS = process.env.ENDS === '0' ? [] : ['start', 'end'];
for (const where of (process.env.WHERE !== undefined ? process.env.WHERE.split(',').filter(Boolean) : Object.keys(SEL))) for (const kind of (process.env.KINDS ? process.env.KINDS.split(',') : ['today', 'frame'])) {
  const tmp = join(TMP, `fs-${where}-${kind}`), out = join(OUT, `${where}-${kind === 'today' ? 'before' : 'after'}.png`);
  const { r } = await webkitRun(kind, where, tmp);
  const look = kind === 'frame' ? `, ${r.look} look` : '';
  execFileSync('/usr/bin/python3.12', [join(SRC, 'compose.py'), tmp + '.png', JSON.stringify(r), `${where}, ${LABEL[kind]}${look}, webkit-cpu, 2x`, out], { stdio: 'inherit' });
  console.log(where, kind, JSON.stringify({ look: r.look, flags: r.flags }), Math.round(statSync(out).size / 1024) + ' KB');
}
/* the bar's column, before beside after, the scroller's right 160 px at full height */
if (process.env.WHERE === undefined && !process.env.KINDS) for (const where of Object.keys(SEL)) {
  const t = (k) => join(TMP, `fs-${where}-${k}`), out = join(OUT, `${where}-bar.png`);
  execFileSync('/usr/bin/python3.12', [join(SRC, 'bars.py'), t('today') + '.png', t('today') + '.json', t('frame') + '.png', t('frame') + '.json', `${where}: the bar's column, webkit-cpu, 2x`, out], { stdio: 'inherit' });
  console.log(where, 'bar', Math.round(statSync(out).size / 1024) + ' KB');
}
for (const pos of ENDS) {
  for (const kind of ['today', 'frame']) {
    const tmp = join(TMP, `fs-chat-${pos}-${kind}`), out = join(OUT, `chat-after-${pos}.png`);
    const { r } = await webkitRun(kind, 'chat', tmp, pos);
    if (kind === 'today') continue;   /* kept for the bar's column below */
    execFileSync('/usr/bin/python3.12', [join(SRC, 'compose.py'), tmp + '.png', JSON.stringify(r), `chat at its ${pos}, after: ScrollFrame, ${r.look} look, webkit-cpu, 2x`, out], { stdio: 'inherit' });
    console.log('chat', pos, JSON.stringify({ look: r.look, flags: r.flags }), Math.round(statSync(out).size / 1024) + ' KB');
  }
  const t = (k) => join(TMP, `fs-chat-${pos}-${k}`), out = join(OUT, `chat-${pos}-bar.png`);
  execFileSync('/usr/bin/python3.12', [join(SRC, 'bars.py'), t('today') + '.png', t('today') + '.json', t('frame') + '.png', t('frame') + '.json', `chat at its ${pos}: the bar's column, webkit-cpu, 2x`, out], { stdio: 'inherit' });
}
await srv.close();
