/* New bot (owner test 1, 14 and 18): one view that fits the window with no scroll (1440 by 900, 1000 by 625), "Create bot" in sight; the
   name kept as typed; Create turns busy, then the new bot's chat opens with its composer focused, the draft row become the real bot
   (never both), the title pill naming it. */
import { check, scenario } from './harness.mjs';

export async function newBot(env) {
  const s = scenario(env);
  for (const [w, h] of [[1440, 900], [1000, 625]]) {
    await s.safe('newbot', async () => {
      const page = await s.fresh({ w, h, settle: 600 });
      await page.keyboard.press('Alt+2'); await page.waitForTimeout(400);
      await page.evaluate(() => __hx.emit('hx:new-bot', { from: 'smoke' })); await page.waitForTimeout(600);
      const r = await page.evaluate(() => {
        const sc = document.querySelector('.bt-new-scroll'), go = document.querySelector('[data-go]').getBoundingClientRect();
        return { scrolls: sc.scrollHeight > sc.clientHeight + 1, go: [Math.round(go.top), Math.round(go.bottom)], h: innerHeight, label: document.querySelector('[data-go]').textContent.trim(), confirm: !!document.querySelector('[data-confirm]') };
      });
      check('newbot', `${w}x${h}: one view, no scroll, "Create bot" in sight, no second stage`, !r.scrolls && r.go[1] <= r.h && r.label === 'Create bot' && !r.confirm, r);
    });
  }
  await s.safe('newbot', async () => {
    const page = await s.fresh({ settle: 600 });
    await page.keyboard.press('Alt+2'); await page.waitForTimeout(400);
    await page.evaluate(() => __hx.emit('hx:new-bot', { from: 'smoke' })); await page.waitForTimeout(600);
    await page.fill('[data-new-name]', 'Night shift');
    await page.evaluate(() => { const g = document.querySelector('[data-go]'); window.__busy = null; new MutationObserver(() => { if (g.getAttribute('aria-busy')) window.__busy = g.getAttribute('aria-busy'); }).observe(g, { attributes: true }); });
    await page.click('[data-go]');
    await page.waitForTimeout(50);
    const busy = await page.evaluate(() => window.__busy);
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({
      view: !document.querySelector('.bt-room').hidden, sel: __hx.data().bots.snapshot().bots.find((b) => b.name === 'Night shift')?.id ?? null,
      drafts: document.querySelectorAll('[data-value="__draft"]').length, rows: document.querySelectorAll('.bt-rows [data-value="night-shift"]').length,
      title: document.querySelector('#hx-btn-title .k7-title__name')?.textContent?.trim(), focus: !!document.activeElement?.closest('.bt-composer-zone')
    }));
    check('newbot', 'Create turns busy, then opens the new bot\'s chat, composer focused, the draft row become the bot, the name as typed', busy === 'true' && r.view && r.sel === 'night-shift' && r.drafts === 0 && r.rows === 1 && r.title === 'Night shift' && r.focus, { busy, ...r });
  });
  await s.close();
}
