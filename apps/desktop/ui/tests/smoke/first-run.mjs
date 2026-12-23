/* The first run never dead-ends (QA on 0.1.10, G1 and G2): Skip, pressed at every step (the welcome, the model question, no engine, a
   model the engine refused), lands in the app. The real module over a scripted host (`?firstrun=`, the e2e build only). */
import { fileURLToPath } from 'node:url';
import { booted, check, scenario } from './harness.mjs';

const PROBE_V7 = fileURLToPath(new URL('../lab/probe-v7.js', import.meta.url));

export async function firstRun(env) {
  const s = scenario(env);
  for (const [script, before] of [['welcome', []], ['model', ['start']], ['noengine', ['start']], ['refused', ['start', 'use']]]) {
    await s.safe('first-run', async () => {
      const page = await s.fresh({ q: 'firstrun=' + script, settle: 300, ready: false });
      await page.waitForSelector('.hx-first-run [data-setup="skip"]', { timeout: 15000 });
      for (const b of before) { await page.click('.hx-first-run [data-setup="' + b + '"]'); await page.waitForTimeout(900); }
      const refusedNote = script === 'refused' ? await page.evaluate(() => document.querySelector('.hx-first-run .k7-setup__alert')?.textContent?.trim() ?? '') : '';
      await page.click('.hx-first-run [data-setup="skip"]');
      await page.waitForFunction(() => !document.querySelector('.hx-first-run') && !!window.__hx, null, { timeout: 15000 }).catch(() => undefined);
      const r = await page.evaluate(() => ({ gone: !document.querySelector('.hx-first-run'), app: !document.getElementById('hx-app')?.classList.contains('is-booting') }));
      check('first-run', `Skip at ${script} lands in the app` + (script === 'refused' ? ', after the refusal brought the model question back with one sentence' : ''), r.gone && r.app && (script !== 'refused' || refusedNote === 'This engine does not include the Claude subscription.'), { ...r, refusedNote });
    });
  }
  /* the Button's rule (docs/kit/RULES.md, section 8) on the model step the owner photographed: a refused key at 960 x 640 and at 1280 x 840,
     the error one line of plain red text under the actions */
  for (const [w, h] of [[960, 640], [1280, 840]]) {
    await s.safe('first-run', async () => {
      const page = await s.fresh({ q: 'firstrun=refused', settle: 300, ready: false, w, h });
      await page.waitForSelector('.hx-first-run [data-setup="start"]', { timeout: 15000 });
      await page.click('.hx-first-run [data-setup="start"]'); await page.waitForTimeout(900);
      await page.click('.hx-first-run [data-setup="use"]'); await page.waitForTimeout(900);
      await page.addScriptTag({ path: PROBE_V7 });
      const r = await page.evaluate(() => {
        const e = document.querySelector('.hx-first-run .k7-setup__alert'), cs = e && getComputedStyle(e);
        const found = window.__labProbeV7.run({ scope: '.hx-first-run', checks: ['button.rule'], targets: {} }).findings.map((f) => f.msg);
        return { text: e?.textContent?.trim() ?? '', plain: !!cs && cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.boxShadow === 'none' && cs.borderTopWidth === '0px' && e.children.length === 0, live: e?.getAttribute('role'), found };
      });
      check('first-run', `the refused key is one line of plain red text under the actions, and every button holds the rule, at ${w} x ${h}`, r.text.length > 0 && r.plain && r.live === 'alert' && r.found.length === 0, r);
    });
  }
  const record = (o) => { localStorage.setItem('hx.v7.onboarding', JSON.stringify({ v: 1, version: 4, ...o })); };
  const lockedNow = () => ({
    mode: document.getElementById('hx-app').getAttribute('data-first-run'),
    look: ['#hx-btn-new', '#hx-foot', '#hx-tab-session'].map((q) => { const e = document.querySelector(q); return [!!e.closest('[inert]'), Number(getComputedStyle(e).opacity)]; })
  });
  await s.safe('first-run', async () => {
    const page = await s.fresh();
    await page.evaluate(record, { sessions: 'done', bots: 'later' });
    const url = new URL(page.url()); url.searchParams.set('firstrun', 'journey');
    await page.goto(url.href); await booted(page);
    await page.click('#hx-tab-bots'); await page.waitForSelector('[data-ob="greet"] [data-value="yes"]', { timeout: 15000 }); await page.waitForTimeout(600);
    const back = await page.evaluate(lockedNow);
    await page.click('#hx-tab-session'); await page.click('#hx-btn-store'); await page.waitForSelector('dialog[open]', { timeout: 5000 }); await page.keyboard.press('Escape');
    check('first-run', 'after Later and a relaunch, Bots greets again and nothing in the app is locked', back.mode === null && back.look.every(([held, o]) => !held && o === 1), back);
    await page.waitForTimeout(400); await page.click('#hx-tab-bots'); await page.waitForTimeout(600); await page.click('[data-ob="greet"] [data-value="yes"]'); await page.waitForSelector('[data-ob="goals"]'); await page.waitForTimeout(500);
    const on = await page.evaluate(lockedNow);
    check('first-run', 'the part the person starts holds the rest', on.mode === 'bots' && on.look.every(([held]) => held), on);
  });
  await s.close();
}
