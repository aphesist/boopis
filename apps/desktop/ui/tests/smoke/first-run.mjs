/* The first run never dead-ends (QA on 0.1.10, G1 and G2): Skip, pressed at every step (the welcome, the model question, no engine, a
   model the engine refused), lands in the app. The real module over a scripted host (`?firstrun=`, the e2e build only). */
import { check, scenario } from './harness.mjs';

export async function firstRun(env) {
  const s = scenario(env);
  for (const [script, before] of [['welcome', []], ['model', ['start']], ['noengine', ['start']], ['refused', ['start', 'use']]]) {
    await s.safe('first-run', async () => {
      const page = await s.fresh({ q: 'firstrun=' + script, settle: 300, ready: false });
      await page.waitForSelector('.hx-first-run [data-setup="skip"]', { timeout: 15000 });
      for (const b of before) { await page.click('.hx-first-run [data-setup="' + b + '"]'); await page.waitForTimeout(900); }
      const refusedNote = script === 'refused' ? await page.evaluate(() => document.querySelector('.hx-first-run .k7-setup [data-kit~="Notice"]')?.textContent?.trim() ?? '') : '';
      await page.click('.hx-first-run [data-setup="skip"]');
      await page.waitForFunction(() => !document.querySelector('.hx-first-run') && !!window.__hx, null, { timeout: 15000 }).catch(() => undefined);
      const r = await page.evaluate(() => ({ gone: !document.querySelector('.hx-first-run'), app: !document.getElementById('hx-app')?.classList.contains('is-booting') }));
      check('first-run', `Skip at ${script} lands in the app` + (script === 'refused' ? ', after the refusal brought the model question back with one sentence' : ''), r.gone && r.app && (script !== 'refused' || refusedNote === 'This engine does not include the Claude subscription.'), { ...r, refusedNote });
    });
  }
  await s.close();
}
