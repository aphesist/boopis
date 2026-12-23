/* The title pill (owner test 1, 17; QA on 0.1.10): its lead is the open bot's own orb, morphing in place bot to bot (the same element);
   New bot and New group show the glyph; at 960, 1000 and 1440 px it never meets Search or the other items at the chrome's ends. */
import { check, scenario } from './harness.mjs';

const overlap = () => {
  const p = document.querySelector('#hx-btn-title').getBoundingClientRect();
  return [...document.querySelectorAll('#hx-chrome .k7-chrome__end > *, #hx-chrome .k7-chrome__start > *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && p.left < b.right && p.right > b.left && p.top < b.bottom && p.bottom > b.top; }).map((e) => e.className || e.tagName);
};
export async function pill(env) {
  const s = scenario(env);
  await s.safe('pill', async () => {
    const page = await s.fresh({ settle: 600 });
    await page.keyboard.press('Alt+2'); await page.waitForTimeout(500);
    const ids = await page.evaluate(() => __hx.data().bots.snapshot().bots.map((b) => b.id));
    await page.evaluate((id) => __hx.emit('hx:bot-select', { id, from: 'smoke' }), ids[1]); await page.waitForTimeout(400);
    const first = await page.evaluate(() => { const o = document.querySelector('#hx-btn-title [data-layer="orb"] orb-avatar'); window.__pillOrb = o; return { shape: o?.getAttribute('shape'), bot: o?.closest('.ui-orb')?.getAttribute('data-bot') }; });
    await page.evaluate((id) => __hx.emit('hx:bot-select', { id, from: 'smoke' }), ids[2]); await page.waitForTimeout(400);
    const next = await page.evaluate(() => { const o = document.querySelector('#hx-btn-title [data-layer="orb"] orb-avatar'); return { same: o === window.__pillOrb, bot: o?.closest('.ui-orb')?.getAttribute('data-bot'), show: document.querySelector('#hx-btn-title .k7-title__lead')?.dataset.show }; });
    check('pill', 'a bot\'s chat leads with its own orb, and the next bot\'s look is written into the same orb', first.bot === ids[1] && next.same && next.bot === ids[2] && next.show === 'orb', { first, next });
    /* New bot is the new bot's chat: the pill wears its own orb, on the same element, in its look */
    await page.evaluate(() => __hx.emit('hx:new-bot', { from: 'smoke' })); await page.waitForTimeout(400); await page.click('#hx-new-bot [data-go]'); await page.waitForTimeout(1300);
    const nb = await page.evaluate(() => { const o = document.querySelector('#hx-btn-title [data-layer="orb"] orb-avatar'), h = document.querySelector('.bt-iv-head orb-avatar'); return { same: o === window.__pillOrb, show: document.querySelector('#hx-btn-title .k7-title__lead')?.dataset.show, look: o?.getAttribute('shape') + o?.getAttribute('color') === h?.getAttribute('shape') + h?.getAttribute('color') }; });
    check('pill', 'new-bot wears the new bot\'s orb in its look, on the same element', nb.show === 'orb' && nb.same && nb.look, nb);
    await page.evaluate(() => __hx.emit('hx:new-group', { from: 'smoke' })); await page.waitForTimeout(400);
    const show = await page.evaluate(() => document.querySelector('#hx-btn-title .k7-title__lead')?.dataset.show);
    check('pill', 'new-group shows the glyph, never another bot\'s orb', show === 'icon', show);
  });
  for (const w of [960, 1000, 1440]) {
    await s.safe('pill', async () => {
      const page = await s.fresh({ w, h: 800, settle: 600 });
      await page.evaluate(() => __hx.emit('hx:title', { tab: 'session', title: 'A very long session name that would run into the search hint at the top of the window' }));
      await page.waitForTimeout(400);
      const bad = await page.evaluate(overlap);
      check('pill', `${w} px: the pill never meets Search or the chrome's ends`, bad.length === 0, bad);
    });
  }
  for (const tab of ['session', 'bots']) {
    await s.safe('pill', async () => {
      const page = await s.fresh({ w: 960, h: 640, settle: 600 });
      await page.evaluate((t) => { __hx.setState({ tab: t, right: 'open' }); }, tab); await page.waitForTimeout(700);
      const at = await page.evaluate(() => { const p = document.querySelector('#hx-btn-title').getBoundingClientRect(), r = document.querySelector('.hx-right').getBoundingClientRect(), l = document.querySelector('.hx-side').getBoundingClientRect(); return { left: Math.round(p.left), right: Math.round(p.right), pane: Math.round(r.left), side: Math.round(l.right) }; });
      check('pill', `960 px, ${tab}: the pill stands clear of the open details and of the sidebar`, at.right <= at.pane && at.left >= at.side && at.right - at.left > 80, at);
      check('pill', `960 px, ${tab}: and clear of the chrome's ends`, (await page.evaluate(overlap)).length === 0);
    });
  }
  await s.close();
}
