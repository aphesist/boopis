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
const BOX = 'position:absolute;left:200px;top:200px;width:240px;height:40px;background:#888;display:none';
/* shadow: the box lives in a shadow root under #host */
const page = (cover, attrs = '', shadow = false, inner = '') => `<!doctype html><body style="margin:0;background:#222">
<div id="app" style="position:relative;height:100vh">${shadow ? '<div id="host"></div>' : `<div id="box" style="${BOX}"></div>`}</div>
<div id="cover" style="position:fixed;z-index:10;${cover}" ${attrs}>${inner}</div>
${shadow ? `<script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<div id="box" style="${BOX}"></div>';</script>` : ''}</body>`;
const FULL = 'inset:0;background:#111';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/* one input: the box gets its place (under the cover), changes once there, then what `then` does; R9 and the sampler's cover frames */
async function run(cover, then, attrs, shadow, inner) {
  const p = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await p.route('http://fixture.test/', (r) => r.fulfill({ contentType: 'text/html', body: page(cover, attrs, shadow, inner) }));
  await p.addInitScript({ content: inpage });
  await p.goto('http://fixture.test/');
  const r = await p.evaluate(async (then) => {
    const P = window.__perf, J = P.J, cv = document.getElementById('cover'), host = document.getElementById('host');
    const box = host ? host.shadowRoot.getElementById('box') : document.getElementById('box');
    J.MOVERS.box = '#box'; P.mode = 'sample';
    if (host) { const qsa = document.querySelectorAll.bind(document); document.querySelectorAll = (q) => (q === '#box' ? [box] : qsa(q)); }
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

/* fail closed (review of L-code-36): each of these is not a cover, so the change under it is a settle and the entrance a late pop */
const CHILD = '<div style="position:absolute;left:0;top:0;width:900px;height:600px;background:#111"></div>';
const NOT_COVERS = {
  'a transparent gradient': 'inset:0;background:linear-gradient(transparent,transparent)',
  'a translucent gradient': 'inset:0;background:linear-gradient(rgba(0,0,0,.3),rgba(0,0,0,.3))',
  'a colour it cannot read': 'inset:0;background:color-mix(in oklch, #111 10%, transparent)',
  'filter: opacity()': FULL + ';filter:opacity(0.2)',
  'mix-blend-mode': FULL + ';mix-blend-mode:screen',
  'background-clip: text': FULL + ';background-clip:text;-webkit-background-clip:text',
  'a legacy clip': FULL + ';clip:rect(0px,1px,1px,0px)',
  'a hidden backface': FULL + ';transform:rotateY(180deg);backface-visibility:hidden',
  'a rotated box': 'left:100px;top:100px;width:600px;height:300px;background:#111;transform:rotate(45deg)',
  'a 50% radius': 'left:150px;top:150px;width:340px;height:140px;background:#111;border-radius:50%',
  'a child painter in a layer with a filter': ['inset:0;filter:blur(2px)', '<div style="position:absolute;inset:0;background:#111"></div>'],
  'a child painter outside a small layer with contain: paint': ['left:0;top:0;width:10px;height:10px;contain:paint', CHILD],
  'a child painter in a layer with content-visibility: hidden': ['inset:0;content-visibility:hidden', CHILD],
  'a child painter in a clipping layer whose radius leaves the box out': ['left:150px;top:150px;width:340px;height:140px;overflow:hidden;border-radius:70px', CHILD]
};
for (const [name, c] of Object.entries(NOT_COVERS)) {
  test(`not a cover: ${name}`, async () => {
    const [cover, inner] = Array.isArray(c) ? c : [c, ''];
    const { r9, covered } = await run(cover, 'entrance', '', false, inner);
    assert.equal(covered, 0);
    assert.equal(r9, 'fail');
  });
}
test('a mover in a shadow root is never covered: R9 fails', async () => {
  const { r9, covered } = await run(FULL, 'entrance', '', true);
  assert.equal(covered, 0);
  assert.equal(r9, 'fail');
});

async function shown(change) {
  const p = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await p.route('http://fixture.test/', (r) => r.fulfill({ contentType: 'text/html', body: page('display:none') }));
  await p.addInitScript({ content: inpage });
  await p.goto('http://fixture.test/');
  const r = await p.evaluate(async (change) => {
    const P = window.__perf, J = P.J, box = document.getElementById('box');
    J.MOVERS.box = '#box'; P.mode = 'sample'; box.style.display = 'block';
    const late = (fn) => requestAnimationFrame(() => {
      const probe = document.createElement('i'), ro = new ResizeObserver(() => { ro.disconnect(); fn(); });
      box.style.left = '420px'; document.body.append(probe); ro.observe(probe);
    });
    const steps = {
      flip: () => late(() => { box.animate([{ transform: 'translateX(-220px)' }, { transform: 'none' }], { duration: 500, easing: 'ease-in-out' }); }),
      snap: () => late(() => undefined),
      waits: () => { box.style.transition = 'left 300ms ease-in-out'; box.style.left = '901px'; setTimeout(() => { box.style.visibility = 'hidden'; }, 500); }
    };
    P.scenarios.fx = { query: 'fixture', movers: ['box'], run: () => J.act('use', async () => { steps[change](); await P.sleep(900); }) };
    return J.run('fx');
  }, change);
  await p.close();
  const j = { sample: summarizeSample(r) };
  return { r3: GOALS.R3(j), r9: GOALS.R9(j), first: j.sample.g2.maxFirst };
}
test('a new layout whose motion starts later in the same frame is read as a person sees it: no snap', async () => {
  assert.equal((await shown('flip')).r3, 'pass');
});
test('the same layout change with no motion is still a snap', async () => {
  const s = await shown('snap');
  assert.deepEqual([s.r3, s.first], ['fail', 1]);
});
test('a box put away past the window\'s edge is no late pop', async () => {
  assert.equal((await shown('waits')).r9, 'pass');
});
