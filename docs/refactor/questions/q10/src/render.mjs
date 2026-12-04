// node render.mjs [name...]   needs KIT_DIR (the built kit, see build-kit.sh) and TMP_DIR (scratch for frames).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium, clip, open, serve, OUT, HERE } from './lib.mjs';

const Q3 = JSON.parse(fs.readFileSync(path.resolve(HERE, '../../q3-springs.json'), 'utf8'));
const SPRINGS = {
  today: { easing: Q3.reference.easing, duration: Q3.reference.durationMs, name: 'today\'s --spring' },
  ...Object.fromEntries(Q3.options.map((o) => [o.id, { easing: o.linear, duration: o.durationMs, name: o.name.replace(/^[A-D] /, '') }]))
};
const MOVES = [0.3, 1.3, 2.3, 3.3];
const STILLS = { shapes: 'q10-shapes.png', swatches: 'q10-swatches.png', seg: 'q10-segmented.png', methods: 'q10-d-methods.png' };
const JOBS = {};
for (const [s, out] of Object.entries(STILLS)) JOBS[s] = { still: out, page: 'q10.html?s=' + s, w: s === 'methods' ? 900 : 1900, h: 900, scale: s === 'methods' ? 3 : 2 };
const OPTNAME = { c: 'option C (tile and scale)', d: 'option D (contour ring, fades)' };
for (const opt of ['d', 'c']) for (const id of Object.keys(SPRINGS)) {
  const sp = SPRINGS[id], tag = id === 'today' ? 'today' : 'spring-' + id;
  JOBS[opt + '-' + id] = { page: 'q10.html?clip=' + opt, w: 900, h: 600, spring: id, label: `Q-10 · ${OPTNAME[opt]} on ${id === 'today' ? '' : 'Q-3 spring ' + id + ', '}${sp.name}: ${Math.round(sp.duration)} ms`, clips: [
    { out: `q10-${opt}-${tag}.mp4`, from: 0.1, to: 4.3 },
    { out: `q10-${opt}-${tag}-slow.mp4`, from: 1.25, to: 1.3 + sp.duration / 1000 + 0.05, slow: 8 }] };
}
JOBS.opts = { page: 'q10.html?clip=opts', w: 1500, h: 600, spring: 'today', label: 'Q-10 · D, today, A, B and C, all on today\'s --spring (300 ms)', clips: [{ out: 'q10-options.mp4', from: 0.1, to: 4.3 }] };

// the orbs draw a still frame each once they load: wait for every face to have its canvas
async function settle(p) {
  await p.waitForFunction(() => [...document.querySelectorAll('orb-avatar')].every((o) => (o.shadowRoot ?? o).querySelector('canvas')), null, { timeout: 15000 }).catch(() => console.error('orbs: not all drew'));
  await p.waitForTimeout(800);
}

const { server, base } = await serve(process.env.KIT_DIR);
const browser = await chromium.launch();
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(JOBS)) {
  const j = JOBS[name];
  if (j.still) {
    const { p, ctx } = await open(browser, base, j.page, { width: j.w, height: j.h, scale: j.scale });
    await settle(p);
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const doc = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: doc.root.nodeId, selector: '[data-fv]' });
    for (const nodeId of nodeIds) await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
    const file = path.join(OUT, j.still);
    await p.locator('#shot').screenshot({ path: file, type: 'png' });
    spawnSync('python3', ['-I', path.join(HERE, 'shrink.py'), file], { stdio: 'inherit' });
    console.log(j.still, (fs.statSync(file).size / 1024).toFixed(0) + ' KB');
    await ctx.close();
  }
  for (const c of j.clips ?? []) {
    const { p, ctx } = await open(browser, base, j.page, { width: j.w, height: j.h });
    await settle(p);
    await p.evaluate(([cfg]) => window.setup(cfg), [{ ...SPRINGS[j.spring], title: j.label, moves: MOVES }]);
    await clip(p, { crf: 28, ...c, out: path.join(OUT, c.out), tmp: process.env.TMP_DIR });
    await ctx.close();
  }
}
await browser.close(); server.close();
