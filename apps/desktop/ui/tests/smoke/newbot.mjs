/* New bot (the owner, 29 November 2026: like the reference app; 4 December: a popup to name it and choose its look): + opens a small
   popup (the orb, the Name, the Look) and makes nothing; Cancel makes nothing; Create makes the bot with that name and look and opens
   its chat on its head, its greeting and the first card, the composer focused and its line the model alone; its row stands once, the
   pill wears the bot's orb; an answer collapses its card to the question and the answer and the next card follows; a press on the orb
   rolls another look on the same orb; left before any answer, the bot stays. */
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
    await page.evaluate(() => __hx.emit('hx:new-bot', { from: 'smoke' })); await page.waitForTimeout(500);
    const pop = await page.evaluate(() => {
      const d = document.querySelector('#hx-new-bot'), nm = d?.querySelector('[data-new-name]');
      return { open: !!d?.open, name: nm?.value ?? '', focus: document.activeElement === nm, orbs: d?.querySelectorAll('.bt-nb__orb orb-avatar').length ?? 0, look: !!d?.querySelector('[data-look] [role="radio"]'), text: !!d?.querySelector('textarea, [data-model-pick]'),
        buttons: [...(d?.querySelectorAll('.k7-dialog__foot .k7-btn') ?? [])].map((b) => b.textContent), made: __hx.data().bots.snapshot().bots.length, chat: !!document.querySelector('.bt-iv') };
    });
    check('newbot', 'the popup opens first: its orb, a rolled name in focus, the look, Cancel and Create; no description or model field; nothing made', pop.open && pop.name.length > 0 && pop.focus && pop.orbs === 1 && pop.look && !pop.text && pop.buttons.join() === 'Cancel,Create' && pop.made === before && !pop.chat, pop);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    const gone = await page.evaluate(() => ({ open: !!document.querySelector('#hx-new-bot')?.open, made: __hx.data().bots.snapshot().bots.length }));
    check('newbot', 'Esc closes the popup and makes nothing', !gone.open && gone.made === before, gone);
    await page.evaluate(() => __hx.emit('hx:new-bot', { from: 'smoke' })); await page.waitForTimeout(500);
    await page.fill('#hx-new-bot [data-new-name]', 'Maple'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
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
    check('newbot', 'Create makes the bot as named and opens its chat: no form, the head, the greeting and the first card; the model the line\'s one setting; the composer focused',
      r.made && r.name === 'Maple' && r.bots === before + 1 && !r.form && r.greet && r.q1 === 'What should I help with most?' && r.choices === 5 && r.line.join() === 'model' && r.focus, r);
    check('newbot', 'the bot has one row, the pill wears its orb and its name as shown', r.drafts === 0 && r.rows === 1 && r.title === r.name && r.pill === 'orb' && r.pillBot === r.id, r);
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
    await page.evaluate(() => __hx.emit('hx:new-bot', { from: 'smoke' })); await page.waitForTimeout(500);
    await page.click('#hx-new-bot [data-go]'); await page.waitForTimeout(1200);
    const id = await page.evaluate(() => { const n = document.querySelector('.bt-iv [data-iv-name]')?.textContent; return __hx.data().bots.snapshot().bots.find((b) => b.name === n)?.id ?? null; });
    await page.evaluate((x) => __hx.emit('hx:bot-select', { id: x, from: 'smoke' }), first); await page.waitForTimeout(600);
    const gone = await page.evaluate((x) => ({ bot: __hx.data().bots.snapshot().bots.some((b) => b.id === x), row: !!document.querySelector('.bt-rows [data-value="' + x + '"]'), archived: __hx.data().bots.archived.get().some((a) => a.was === x) }), id);
    check('newbot', 'left before any answer, the bot stays: its row, nothing archived', !!id && gone.bot && gone.row && !gone.archived, { id, ...gone });
  });
  await s.close();
}
