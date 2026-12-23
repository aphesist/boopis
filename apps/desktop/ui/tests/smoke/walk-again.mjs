import { booted, check, scenario } from './harness.mjs';

const SC = '#hx-view-bots .bt-room:not(.bt-group) .bt-scroll', ZONE = '#hx-view-bots .bt-room:not(.bt-group) .bt-composer-zone';
const card = (page, name) => page.evaluate(([sc, zone, n]) => {
  const c = document.querySelector(`${sc} [data-ob="${n}"]`), s = document.querySelector(sc), z = document.querySelector(zone).getBoundingClientRect(), j = document.querySelector(zone + ' [data-jump]');
  const r = c?.getBoundingClientRect(), v = s.getBoundingClientRect(), jr = j?.getBoundingClientRect(), hit = jr?.height ? document.elementFromPoint(jr.x + jr.width / 2, jr.y + jr.height / 2) : null;
  const said = [...s.querySelectorAll('[data-hx-turn]')].at(-1)?.getBoundingClientRect();
  return { there: !!c, inView: !!r && r.bottom <= z.top && r.top >= v.top, top: Math.round(r?.top ?? -1), bottom: Math.round(r?.bottom ?? -1), zone: Math.round(z.top), long: s.scrollHeight > s.clientHeight + 400, after: !!r && !!said && r.top >= said.bottom, jump: hit && j.contains(hit) ? j.textContent : null };
}, [SC, ZONE, name]);
const talk = (page, n) => page.evaluate(async (times) => {
  const b = __hx.data().bots;
  for (let i = 0; i < times; i++) { b.send('boopis', 'Round ' + i + '. ' + 'A line about the work that wraps in the column. '.repeat(8), 'bots'); await new Promise((ok) => { setTimeout(ok, 60); }); }
}, n);
const up = (page, by) => page.evaluate(([sc, d]) => { const s = document.querySelector(sc); s.dispatchEvent(new WheelEvent('wheel', { deltaY: -d, bubbles: true })); s.scrollTop -= d; }, [SC, by]);

export async function walkAgain(env) {
  const s = scenario(env);
  const open = async (o, w, h) => {
    const page = await s.fresh({ w, h });
    await page.evaluate((r) => { localStorage.setItem('hx.v7.onboarding', JSON.stringify({ v: 1, version: 4, met: true, ...r })); }, o);
    const url = new URL(page.url()); url.searchParams.set('firstrun', 'journey');
    await page.goto(url.href); await booted(page);
    await page.click('#hx-tab-bots'); await page.waitForTimeout(700);
    await page.evaluate(() => { __hx.emit('hx:bot-select', { id: 'boopis', from: 'smoke' }); }); await page.waitForTimeout(600);
    return page;
  };
  for (const [w, h] of [[1440, 900], [960, 640]]) {
    await s.safe('walk-again', async () => {
      const at = `${w}x${h}`, page = await open({ sessions: 'done', bots: 'later' }, w, h);
      await page.evaluate(() => { localStorage.setItem('hx.v7.onboarding', JSON.stringify({ v: 1, version: 4, met: true, sessions: 'done', bots: 'done' })); __hx.emit('hx:onboarding', {}); });
      await talk(page, 12); await page.waitForTimeout(2500);
      await page.click('#hx-btn-settings'); await page.waitForSelector('[data-start="bots"]', { timeout: 5000 }); await page.click('[data-start="bots"]');
      await page.waitForSelector(SC + ' [data-ob="greet"] [data-value="yes"]', { timeout: 15000 }); await page.waitForTimeout(1500);
      const asked = await card(page, 'greet');
      check('walk-again', `${at}: "Run it again" over a long chat asks its question at the thread's end, in view`, asked.long && asked.inView && asked.after, asked);
      await up(page, 900); await page.waitForTimeout(900);
      const away = await card(page, 'greet');
      check('walk-again', `${at}: scrolled away from it, the pointer says it waits`, !away.inView && away.jump === 'Waiting for you', away);
      await page.evaluate((z) => { document.querySelector(z + ' [data-jump]').click(); }, ZONE); await page.waitForTimeout(900);
      const back = await card(page, 'greet');
      check('walk-again', `${at}: and brings it back`, back.inView && !back.jump, back);
      await up(page, 1e6); await page.waitForTimeout(900);
      const paged = await page.evaluate((sc) => document.querySelector(sc).textContent.includes('Earlier 0'), SC);
      await up(page, -1e7); await page.waitForTimeout(900);
      const kept = await card(page, 'greet');
      check('walk-again', `${at}: the page before, read in above, leaves the question at the end`, paged && kept.inView && kept.after, { paged, kept });
      await page.click(SC + ' [data-ob="greet"] [data-value="yes"]'); await page.waitForSelector(SC + ' [data-ob="goals"]'); await page.waitForTimeout(1500);
      const next = await card(page, 'goals');
      check('walk-again', `${at}: the next question follows it in view`, next.inView && !next.jump, next);
      await talk(page, 5); await page.waitForTimeout(2500);
      const asides = await card(page, 'goals');
      check('walk-again', `${at}: talked past, a question that is not an ask card is pointed to as well`, !asides.inView && asides.jump === 'Waiting for you', asides);
      check('walk-again', `${at}: no page errors`, page.errors.length === 0, page.errors);
    });
  }
  await s.safe('walk-again', async () => {
    const page = await open({ sessions: 'done', bots: 'later' }, 960, 640);
    await page.waitForSelector(SC + ' [data-ob="greet"] [data-value="later"]', { timeout: 15000 }); await page.waitForTimeout(600);
    await page.click(SC + ' [data-ob="greet"] [data-value="later"]'); await page.waitForTimeout(600);
    await talk(page, 10); await page.waitForTimeout(2500);
    await page.click('#hx-btn-settings'); await page.waitForSelector('[data-start="bots"]', { timeout: 5000 }); await page.click('[data-start="bots"]');
    await page.waitForSelector(SC + ' [data-ob="greet"] [data-value="yes"]', { timeout: 8000 }); await page.waitForTimeout(1500);
    const asked = await card(page, 'greet');
    check('walk-again', 'Start after Later, with a chat in between, asks at the end of it', asked.inView && asked.after, asked);
  });
  await s.close();
}
