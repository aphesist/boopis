import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { check, errorsAll, results, scenario, start } from './harness.mjs';
import { keyWalk } from './keys.mjs';
import { ownerDecisions } from './owner.mjs';
import { liveSessions } from './live.mjs';
import { formCards, liveForms, liveRequests } from './forms.mjs';
import { corners } from './corners.mjs';
import { dockEmpty } from './dock-empty.mjs';
import { dockMotion } from './dock-motion.mjs';
import { dockPresence } from './dock-presence.mjs';
import { concentric } from './concentric.mjs';
import { mods } from './mods.mjs';
import { controls } from './controls.mjs';
import { mentions } from './mention.mjs';
import { store } from './store.mjs';
import { labProbe } from './lab-probe.mjs';
import { changesTogether } from './changes.mjs';
import { detailsToggle, threadRoom } from './details.mjs';
import { newBot } from './newbot.mjs';
import { orbsStay } from './orbs-stay.mjs';
import { firstRun } from './first-run.mjs';
import { pill } from './pill.mjs';
import { focusRings } from './focus.mjs';
import { panes } from './panes.mjs';
import { firstNeed } from './first-need.mjs';
import { sweep } from './sweep.mjs';
import { resizeAnchor } from './resize.mjs';
import { follow } from './follow.mjs';
import { followResize } from './follow-resize.mjs';
import { walkAgain } from './walk-again.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const only = process.argv[2] || 'all';
const want = (n) => only === 'all' || only === n;
const env = await start();

if (want('boot')) {
  const s = scenario(env);
  for (const [w, h] of [[1440, 900], [1920, 1080], [390, 844]]) {
    const page = await s.fresh({ w, h });
    /* the Bots tab mounts on first need (shell/stages.ts): the app is whole once it is opened */
    const read = () => page.evaluate(() => ({ tab: __hx.state.tab, orbs: document.querySelectorAll('orb-avatar').length, dock: !!document.querySelector('#hx-dock .dk'), turns: document.querySelectorAll('[data-hx-turn]').length, booting: document.getElementById('hx-app').classList.contains('is-booting'), mounted: document.querySelectorAll('#hx-app [data-module]').length, botsView: !!document.getElementById('hx-view-bots').dataset.module }));
    const r0 = await read();
    await page.evaluate(() => { __hx.setState({ tab: 'bots' }); }); await page.waitForTimeout(400);
    const r = await read();
    check('boot', `boots at ${w}x${h} with no console errors, the Bots tab on first need`, page.errors.length === 0 && r0.dock && !r0.booting && !r0.botsView && r.botsView && r.turns === 3 && r.orbs > r0.orbs, { errors: page.errors, r0, r });
  }
  await s.close();
}

if (want('ground')) {
  const s = scenario(env);
  for (const [theme, ground] of [['dark', 'rgb(18, 18, 18)'], ['light', 'rgb(252, 252, 252)']]) {
    await s.safe('ground', async () => {
      const page = await s.fresh({ q: 'theme=' + theme });
      await page.addInitScript(() => {
        const seen = []; window.__grounds = seen;
        const look = () => {
          const app = document.getElementById('hx-app');
          if (document.body) { const a = app && getComputedStyle(app); seen.push(getComputedStyle(document.body).backgroundColor + (a && a.visibility !== 'hidden' ? ' | ' + a.backgroundColor : '')); }   /* a hidden root paints nothing */
          if (seen.length < 240) requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await page.reload();
      await page.waitForFunction(() => (window.__grounds || []).length >= 240, null, { timeout: 20000 });
      const frames = await page.evaluate(() => window.__grounds);
      /* before the script has themed it the page paints nothing (transparent: the window's own ground, which the host sets, shows) */
      const clear = 'rgba(0, 0, 0, 0)';
      const off = [...new Set(frames.flatMap((f) => f.split(' | ')).filter((c) => c !== ground && c !== clear))];
      const themed = frames.findIndex((f) => f.startsWith(ground)), late = frames.slice(Math.max(0, themed)).filter((f) => !f.startsWith(ground)).length;
      check('ground', `${theme}: every frame from the document's start to the shell's is the theme's ground (${ground}) or nothing, never the other theme's`, frames.length >= 240 && off.length === 0 && themed >= 0 && late === 0, { frames: frames.length, off, themed, late });
    });
  }
  await s.close();
}

if (want('themes')) {
  const s = scenario(env);
  const drawn = () => ({ theme: document.documentElement.dataset.hxTheme, scheme: __hx.theme.scheme(), body: document.body.dataset.theme, dockBlack: getComputedStyle(document.querySelector('#hx-dock .k7-dock__slab path')).fill });
  for (const theme of ['dark', 'light']) {
    const page = await s.fresh({ q: 'theme=' + theme });
    const r = await page.evaluate(drawn);
    check('themes', `${theme}: applies, and the dock stays black`, r.theme === theme && r.scheme === theme && r.body === theme && r.dockBlack === 'rgb(0, 0, 0)' && page.errors.length === 0, r);
  }
  for (const [preset, want] of [['catalog', 'dark'], ['graphite', 'dark'], ['typewriter', 'dark'], ['bone', 'light']]) {
    const page = await s.fresh();
    await page.evaluate((p) => { localStorage.removeItem('hx.theme'); localStorage.setItem('hx.v6.theme', JSON.stringify({ v: 1, preset: p, colors: {}, sans: null, mono: null, case: null, corners: null, density: null })); }, preset);
    await page.reload(); await page.waitForFunction(() => window.__hx && document.querySelector('#hx-dock .k7-dock__slab path'));
    const r = await page.evaluate(drawn), kept = await page.evaluate(() => [JSON.parse(localStorage.getItem('hx.theme') ?? '{}').theme, localStorage.getItem('hx.v6.theme')]);
    check('themes', `${preset}, saved by an earlier version, loads as ${want}`, r.theme === want && r.body === want && kept[0] === want && kept[1] === null, { r, kept });
  }
  const page = await s.fresh();
  const cycle = await page.evaluate(() => { const out = []; for (const id of ['light', 'dark']) { __hx.theme.use(id); out.push(document.documentElement.dataset.hxTheme + ':' + __hx.state.theme); } return out; });
  check('themes', 'switching themes live updates the scheme in the shared state', cycle.join() === 'light:light,dark:dark', cycle);
  await s.close();
}

if (want('keys')) await keyWalk(env);
if (want('owner')) await ownerDecisions(env);
if (want('live')) await liveSessions(env);
if (want('corners')) { await corners(env); await concentric(env); }
if (want('dock-empty')) await dockEmpty(env);
if (want('dock-motion')) await dockMotion(env);
if (want('dock-presence')) await dockPresence(env);
if (want('mods')) await mods(env, AXE);
if (want('controls')) await controls(env, AXE);
if (want('mention')) await mentions(env);
if (want('store')) await store(env);
if (want('lab-probe')) await labProbe(env);
if (want('details')) await detailsToggle(env);
if (want('changes')) await changesTogether(env);
if (want('thread')) await threadRoom(env);
if (want('newbot')) await newBot(env);
if (want('orbs')) await orbsStay(env);
if (want('first-run')) await firstRun(env);
if (want('pill')) await pill(env);
if (want('focus')) await focusRings(env);
if (want('panes')) await panes(env);
if (want('resize')) await resizeAnchor(env);
if (want('follow')) await follow(env);
if (want('follow-resize')) await followResize(env);
if (want('walk-again')) await walkAgain(env);
if (want('first-need')) await firstNeed(env);
if (want('sweep')) await sweep(env);
if (want('forms')) { await formCards(env); await liveForms(env); await liveRequests(env); }

if (want('axe')) {
  const s = scenario(env);
  const STATES = [
    ['session', {}, null], ['bots', {}, (p) => p.keyboard.press('Alt+2')], ['details panel', {}, (p) => p.keyboard.press('Control+i')],
    ['bot details', {}, async (p) => { await p.keyboard.press('Alt+2'); await p.waitForTimeout(500); await p.keyboard.press('Control+i'); }],
    ['bots settings sheet', {}, async (p) => { await p.keyboard.press('Alt+2'); await p.waitForTimeout(500); await p.evaluate(() => __hx.emit('hx:bot-settings', { open: true, from: 'keyboard' })); await p.waitForFunction(() => { const x = document.querySelector('.bt-sheet'); return !!x && !x.hidden; }); }],
    ['bots archived group expanded', { q: 'fixture=outside' }, async (p) => { await p.keyboard.press('Alt+2'); await p.waitForTimeout(500); await p.click('.bt-rows [data-kit~="ListRow"][data-value="sage"]'); await p.click('.bt-archived .k7-shead__btn'); await p.locator('.bt-archived [data-kit~="ListRow"]').first().hover(); }],
    ['bots rail with the archived group', {}, async (p) => { await p.keyboard.press('Alt+2'); await p.evaluate(() => __hx.setState({ left: 'rail' })); }],
    ['palette', {}, (p) => p.keyboard.press('Control+k')], ['settings', {}, (p) => p.keyboard.press('Control+Comma')],
    ['settings models', {}, async (p) => { await p.keyboard.press('Control+Comma'); await p.waitForTimeout(300); await p.click('#hx-set-nav-models'); }],
    ['appearance', {}, (p) => p.keyboard.press('Control+Shift+Comma')], ['keys sheet', {}, (p) => p.keyboard.press('Control+Slash')],
    ['store', {}, (p) => p.keyboard.press('Control+Shift+S')],
    ['store installed', {}, async (p) => { await p.keyboard.press('Control+Shift+S'); await p.waitForSelector('#hx-store [data-store-go="installed"]'); await p.click('#hx-store [data-store-go="installed"]'); }],
    ['account menu', {}, async (p) => { await p.keyboard.press('Alt+2'); await p.waitForTimeout(500); await p.click('#hx-btn-account'); }], ['model picker', {}, async (p) => { await p.keyboard.press('Control+g'); await p.keyboard.press('i'); await p.waitForTimeout(200); await p.keyboard.press('Alt+m'); }],
    ['blank popover', {}, async (p) => { await p.keyboard.press('Control+g'); await p.keyboard.press('m'); await p.waitForTimeout(200); await p.keyboard.press('b'); }],
    ['dock with no bots', { q: 'fixture=none' }, null],
    ['dock: a bot\'s card open over the session', {}, async (p) => { await p.keyboard.press('Control+g'); await p.keyboard.press('d'); await p.waitForTimeout(300); await p.keyboard.press('Space'); }],
    ['dock: the asks open', {}, (p) => p.evaluate(() => __hx.dock().openAsks())],
    ['rail', {}, (p) => p.evaluate(() => __hx.setState({ left: 'rail' }))],
    ['light', { q: 'theme=light' }, null],
    ['phone 390', { w: 390, h: 844 }, null]
  ];
  for (const [name, o, act] of STATES) {
    const p = await s.fresh(o);
    if (act) { await act(p); await p.waitForTimeout(900); }
    await p.addScriptTag({ content: AXE });
    const v = await p.evaluate(async () => { const res = await axe.run(document.getElementById('hx-app').parentElement, { resultTypes: ['violations'], preload: false, rules: { region: { enabled: false } } }); return res.violations.map((x) => ({ id: x.id, impact: x.impact, n: x.nodes.length, t: x.nodes.slice(0, 3).map((n) => n.target.join(' ') + (n.any[0] ? ' - ' + n.any[0].message.slice(0, 90) : '')) })); });
    check('axe', 'axe: ' + name, v.length === 0, v);
  }
  await s.close();
}

await env.browser.close(); await env.srv.close();
const fails = results.filter((r) => !r.pass);
for (const r of results) console.log((r.pass ? 'PASS ' : 'FAIL ') + r.sec.padEnd(7) + r.key.padEnd(70) + (r.pass ? '' : JSON.stringify(r.detail ?? '')));
console.log(`\n${results.length - fails.length}/${results.length} pass`);
const errs = errorsAll.filter((e) => !/Failed to load resource.*favicon/.test(e));
console.log('console errors:', errs.length ? errs : 'none');
process.exit(fails.length || errs.length ? 1 : 0);
