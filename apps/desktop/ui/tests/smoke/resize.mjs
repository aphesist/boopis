/* A reader keeps their place through a resize (L-scroll-16): 1440 -> 390 -> 1200 -> 1440, a bot's chat and a room read to their end stay
   there, a room read part way keeps its message in view, the bot sheet keeps its section, and a keyboard-focused control's tip comes back. */
import { check, scenario } from './harness.mjs';

const SIZES = [[390, 844], [1200, 900], [1440, 900]];
async function through(page, measure, arg) {
  const seen = [];
  for (const [w, h] of SIZES) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(500); seen.push({ w, ...(await page.evaluate(measure, arg)) }); }
  return seen;
}
const END = (sel) => { const sc = document.querySelector(sel); return { gap: Math.round(sc.scrollHeight - sc.scrollTop - sc.clientHeight) }; };

export async function resizeAnchor(env) {
  const s = scenario(env);
  await s.safe('resize', async () => {
    const page = await s.fresh({ settle: 900 });
    await page.evaluate(() => { __hx.setState({ tab: 'bots' }); __hx.emit('hx:bot-select', { id: 'nina', from: 'smoke' }); });
    await page.waitForTimeout(700);
    await page.evaluate(() => { const sc = document.querySelector('#hx-view-bots .bt-room:not(.bt-group) .bt-scroll'); sc.scrollTop = sc.scrollHeight; });
    await page.waitForTimeout(300);
    const chat = await through(page, END, '#hx-view-bots .bt-room:not(.bt-group) .bt-scroll');
    check('resize', 'a bot\'s chat read to its end is at its end at 390, 1200 and back at 1440', chat.every((x) => x.gap <= 1), chat);
  });
  await s.safe('resize', async () => {
    const page = await s.fresh({ settle: 900, q: 'fixture=groups&fixture=paper-past' });
    await page.evaluate(() => { __hx.setState({ tab: 'bots' }); });
    await page.waitForTimeout(500);
    await page.click('.bt-group-rows > [data-kit~="ListRow"]');
    await page.waitForTimeout(700);
    const sel = '#hx-view-bots .bt-group .bt-scroll';
    await page.evaluate((sel) => { const sc = document.querySelector(sel); sc.scrollTop = sc.scrollHeight; }, sel);
    await page.waitForTimeout(300);
    const end = await through(page, END, sel);
    check('resize', 'a room read to its end is at its end at 390, 1200 and back at 1440', end.every((x) => x.gap <= 1), end);
    /* part way: a message near the view's top, read up to it by the reader (the end can stop it short of 40) */
    const start = await page.evaluate((sel) => {
      const sc = document.querySelector(sel), msgs = [...sc.querySelectorAll('[data-hx-turn]')], m = msgs[Math.floor(msgs.length / 2)];
      m.id = 'smoke-anchor';
      sc.scrollTop += m.getBoundingClientRect().top - sc.getBoundingClientRect().top - 40;
      return { msgs: msgs.length };
    }, sel);
    await page.waitForTimeout(300);
    const at = (s) => { const sc = document.querySelector(s), r = document.getElementById('smoke-anchor').getBoundingClientRect(), b = sc.getBoundingClientRect(); return { off: Math.round(r.top - b.top), inView: r.bottom > b.top && r.top < b.bottom }; };
    const was = await page.evaluate(at, sel);
    const part = await through(page, at, sel);
    check('resize', 'a room read part way keeps its message in view at every width, and where it stood back at 1440', start.msgs > 2 && was.inView && part.every((x) => x.inView) && Math.abs(part[part.length - 1].off - was.off) <= 1, { start, was, part });
  });
  await s.safe('resize', async () => {
    const page = await s.fresh({ settle: 900 });
    await page.evaluate(() => { __hx.setState({ tab: 'bots' }); __hx.emit('hx:bot-select', { id: 'kai', from: 'smoke' }); });
    await page.waitForTimeout(600);
    await page.evaluate(() => { __hx.emit('hx:bot-settings', { open: true, id: 'kai', section: 'approvals', from: 'smoke' }); });
    await page.waitForTimeout(1600);
    const sec = () => { const b = document.querySelector('#hx-view-bots .k7-pane__body'), r = document.querySelector('#hx-view-bots .bt-sec[data-name="approvals"]').getBoundingClientRect(), t = b.getBoundingClientRect(); return { off: Math.round(r.top - t.top), inView: r.bottom > t.top && r.top < t.bottom }; };
    const first = await page.evaluate(sec);
    const seen = await through(page, sec);
    check('resize', 'the bot sheet keeps the section it opened at in view at every width, and where it stood back at 1440', seen.every((x) => x.inView) && Math.abs(seen[seen.length - 1].off - first.off) <= 1, { first, seen });
  });
  await s.safe('resize', async () => {
    const page = await s.fresh({ settle: 900 });
    await page.keyboard.press('Shift');   /* the keyboard's modality: a tip opens on focus only from the keyboard */
    await page.evaluate(() => { document.getElementById('hx-btn-left').focus(); });
    await page.waitForTimeout(300);
    /* the tip shows the control's words at each size (narrow, the toggle says Show sidebar) */
    const tip = () => {
      const b = document.getElementById('hx-btn-left'), t = document.querySelector('.k7-tip.is-in'), cs = t && getComputedStyle(t), r = t?.getBoundingClientRect();
      const shown = !!t && cs.visibility === 'visible' && Number(cs.opacity) > 0.9 && r.width > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
      return { text: shown ? t.textContent : null, label: b.getAttribute('data-tip'), focused: document.activeElement === b };
    };
    const first = await page.evaluate(tip);
    const seen = await through(page, tip);
    check('resize', 'a control\'s tip held by the keyboard\'s focus comes back after each resize with its words', !!first.text && seen.every((x) => x.focused && !!x.text && x.text.startsWith(x.label)), { first, seen });
  });
  await s.close();
}
