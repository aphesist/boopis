/* L-code-36 on fixture pages in Chromium: the sampler (journeys.js) hides a mover under an opaque top layer, as j12's first-run page.
   node --test tests/perf/cover.test.mjs; needs Playwright's Chromium (snap.test.mjs holds the same rule without a browser). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, HERE } from '../lib.mjs';
import { GOALS } from './journey-goals.mjs';
import { summarizeSample } from './journey-run.mjs';

const inpage = ['scenarios.js', 'snap.js', 'journeys.js'].map((f) => readFileSync(join(HERE, 'perf', f), 'utf8')).join('\n');
const page = (cover, attrs = '') => `<!doctype html><body style="margin:0;background:#222">
<div id="app" style="position:relative;height:100vh"><div id="box" style="position:absolute;left:200px;top:200px;width:240px;height:40px;background:#888;display:none"></div></div>
<div id="cover" style="position:fixed;z-index:10;${cover}" ${attrs}></div></body>`;
const FULL = 'inset:0;background:#111';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/* one input: the box gets its place (under the cover), changes once there, then what `then` does; R9 and the sampler's cover frames */
async function run(cover, then, attrs) {
  const p = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await p.route('http://fixture.test/', (r) => r.fulfill({ contentType: 'text/html', body: page(cover, attrs) }));
  await p.addInitScript({ content: inpage });
  await p.goto('http://fixture.test/');
  const r = await p.evaluate(async (then) => {
    const P = window.__perf, J = P.J, box = document.getElementById('box'), cv = document.getElementById('cover');
    J.MOVERS.box = '#box'; P.mode = 'sample';
    const steps = {
      /* w33: the page goes, then the entrance (a fade and a slide) */
      entrance: async () => { box.style.opacity = '0'; cv.remove(); await P.sleep(50); box.animate([{ opacity: 0, transform: 'translateX(-16px)' }, { opacity: 1, transform: 'none' }], { duration: 300, fill: 'forwards' }); },
      /* w35: the page fades out, and after it the box's width jumps (the dock's font pop) */
      latePop: async () => { cv.style.transition = 'opacity 200ms'; cv.style.opacity = '0'; await P.sleep(400); box.style.width = '230px'; }
    };
    P.scenarios.fx = { query: 'fixture', movers: ['box'], run: () => J.act('use', async () => {
      box.style.display = 'block'; await P.sleep(300); box.style.width = '236px'; await P.sleep(300); await steps[then](); await P.sleep(600);
    }) };
    const res = await J.run('fx');
    return { r: res, covered: J.segs[0].s.box.filter((x) => x && x[5]).length };
  }, then);
  await p.close();
  return { r9: GOALS.R9({ sample: summarizeSample(r.r) }), covered: r.covered };
}

test('w33 shape: boxed in under a full-window opaque cover, the cover goes, then the entrance: R9 passes', async () => {
  const { r9, covered } = await run(FULL, 'entrance');
  assert.ok(covered > 10, `covered frames ${covered}`);
  assert.equal(r9, 'pass');
});
test('the cover is found when it is inert or pointer-events:none (j12\'s page is inert): R9 passes', async () => {
  assert.equal((await run(FULL, 'entrance', 'inert')).r9, 'pass');
  assert.equal((await run(FULL + ';pointer-events:none', 'entrance')).r9, 'pass');
});
test('a translucent cover hides nothing: the move under it is a settle and the entrance a late pop', async () => {
  const { r9, covered } = await run('inset:0;background:rgba(17,17,17,0.9)', 'entrance');
  assert.equal(covered, 0);
  assert.equal(r9, 'fail');
});
test('a cover over part of the box hides nothing: R9 fails', async () => {
  const { r9, covered } = await run('left:0;top:0;width:300px;height:100%;background:#111', 'entrance');
  assert.equal(covered, 0);
  assert.equal(r9, 'fail');
});
test('a cover under the app (lower z-index) hides nothing: R9 fails', async () => {
  const { r9, covered } = await run(FULL + ';z-index:-1', 'entrance');
  assert.equal(covered, 0);
  assert.equal(r9, 'fail');
});
test('w35 shape: a width jump after the cover has faded out is still a late pop', async () => {
  assert.equal((await run(FULL, 'latePop')).r9, 'fail');
});
