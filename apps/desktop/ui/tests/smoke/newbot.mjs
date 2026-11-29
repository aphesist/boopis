/* New bot (the owner, 29 November 2026: no form, like the reference app): + makes the bot at once and opens its chat on its head, its
   greeting and the first card, the composer focused and its line the model alone; the draft row becomes the bot's row in place (never
   both), the pill wears the bot's orb; an answer collapses its card to the question and the answer and the next card follows; a press on
   the orb rolls another look on the same orb; left before any answer, the bot is gone. */
import { check, scenario } from './harness.mjs';

const card = (page, label) => page.evaluate((l) => {
  const cards = [...document.querySelectorAll('.bt-iv [data-iv]:not([data-state="answered"])')];
  const c = [...(cards.at(-1)?.querySelectorAll('.k7-ask__choice') ?? [])].find((x) => x.querySelector('.k7-ask__label')?.textContent === l);
  c?.click(); return !!c;
}, label);

export async function newBot(env) {
  const s = scenario(env);
  await s.safe('newbot', async () => {
    const page = await s.fresh({ settle: 600 });
    await page.keyboard.press('Alt+2'); await page.waitForTimeout(400);
    const before = await page.evaluate(() => __hx.data().bots.snapshot().bots.length);
    await page.evaluate(() => __hx.emit('hx:new-bot', { from: 'smoke' })); await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const name = document.querySelector('.bt-iv [data-iv-name]')?.textContent ?? '', bots = __hx.data().bots.snapshot().bots, b = bots.find((x) => x.name === name);
      return {
        name, made: !!b, id: b?.id ?? null, bots: bots.length, form: !!document.querySelector('[data-new-name], [data-go], [data-templates]'),
        greet: document.querySelector('.bt-iv')?.textContent?.includes('Hi, I’m ' + name + '. Let’s figure out how I can help.'),
        q1: document.querySelector('.bt-iv [data-iv="0"] .k7-ask__title')?.textContent, choices: document.querySelectorAll('.bt-iv [data-iv="0"] .k7-ask__choice').length,
        line: [...document.querySelectorAll('.bt-composer .k7-composer__item')].map((x) => x.dataset.line), focus: !!document.activeElement?.closest('.bt-composer'),
        drafts: document.querySelectorAll('[data-value="__draft"]').length, rows: b ? document.querySelectorAll('.bt-rows [data-value="' + b.id + '"]').length : 0,
        title: document.querySelector('#hx-btn-title .k7-title__name')?.textContent?.trim(), pill: document.querySelector('#hx-btn-title .k7-title__lead')?.dataset.show,
        pillBot: document.querySelector('#hx-btn-title [data-layer="orb"] .ui-orb')?.getAttribute('data-bot')
      };
    });
    check('newbot', '+ makes the bot and opens its chat: no form, the head, the greeting and the first card; the model the line\'s one setting; the composer focused',
      r.made && r.bots === before + 1 && !r.form && r.greet && r.q1 === 'What should I help with most?' && r.choices === 5 && r.line.join() === 'model' && r.focus, r);
    check('newbot', 'the draft row became the bot\'s row in place (never both), the pill wears its orb and its name as shown', r.drafts === 0 && r.rows === 1 && r.title === r.name && r.pill === 'orb' && r.pillBot === r.id, r);
    /* the look rolled again: the same orb element, another look */
    const roll = await page.evaluate(() => { const o = document.querySelector('.bt-iv-head orb-avatar'); window.__ivOrb = o; const was = o.getAttribute('shape') + o.getAttribute('color'); document.querySelector('[data-iv-roll]').click(); return was; });
    await page.waitForTimeout(400);
    const rolled = await page.evaluate((was) => { const o = document.querySelector('.bt-iv-head orb-avatar'); return { same: o === window.__ivOrb, changed: o.getAttribute('shape') + o.getAttribute('color') !== was }; }, roll);
    check('newbot', 'a press on its orb rolls another look on the same orb', rolled.same && rolled.changed, rolled);
    await card(page, 'Writing and drafting'); await page.waitForTimeout(900);
    const a = await page.evaluate(() => ({ state: document.querySelector('.bt-iv [data-iv="0"]')?.dataset.state, text: document.querySelector('.bt-iv [data-iv="0"]')?.textContent, q2: document.querySelector('.bt-iv [data-iv="1"] .k7-ask__title')?.textContent }));
    check('newbot', 'an answer collapses its card to the question and the answer; the next card follows', a.state === 'answered' && /What should I help with most\?/.test(a.text) && /Writing and drafting/.test(a.text) && !!a.q2, a);
  });
  await s.safe('newbot', async () => {
    const page = await s.fresh({ settle: 600 });
    await page.keyboard.press('Alt+2'); await page.waitForTimeout(400);
    const first = await page.evaluate(() => __hx.data().bots.snapshot().bots[0]?.id);
    await page.evaluate(() => __hx.emit('hx:new-bot', { from: 'smoke' })); await page.waitForTimeout(900);
    const id = await page.evaluate(() => { const n = document.querySelector('.bt-iv [data-iv-name]')?.textContent; return __hx.data().bots.snapshot().bots.find((b) => b.name === n)?.id ?? null; });
    await page.evaluate((x) => __hx.emit('hx:bot-select', { id: x, from: 'smoke' }), first); await page.waitForTimeout(600);
    const gone = await page.evaluate((x) => ({ bot: __hx.data().bots.snapshot().bots.some((b) => b.id === x), row: !!document.querySelector('.bt-rows [data-value="' + x + '"], [data-value="__draft"]'), archived: __hx.data().bots.archived.get().some((a) => a.was === x) }), id);
    check('newbot', 'left before any answer, the bot is gone: no row, no draft row, nothing archived', !!id && !gone.bot && !gone.row && !gone.archived, { id, ...gone });
  });
  await s.close();
}
