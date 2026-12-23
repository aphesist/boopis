import { readFileSync } from 'node:fs';
import { check, scenario } from './harness.mjs';

const PAGE = readFileSync(new URL('./follow-page.js', import.meta.url), 'utf8');
const LATE = 12;
const OPEN = {
  chat: () => { __hx.setState({ tab: 'bots' }); __hx.emit('hx:bot-select', { id: 'atlas', from: 'smoke' }); },
  room: () => { __hx.setState({ tab: 'bots' }); document.querySelector('.bt-group-rows > [data-kit~="ListRow"]').click(); },
  session: () => { const x = __hx.data().sessions.list.get().find((r) => !r.draft && r.id !== 's1'); __hx.emit('hx:session-select', { id: x.id, from: 'smoke' }); }
};
const REPLIED = { chat: 9500, room: 9000, session: 5500 };
const clear = (x) => x.overflow && x.seen && x.under <= 0 && x.left <= 2 && !x.jump;

export async function follow(env) {
  const s = scenario(env);
  for (const [k, theme, w, h] of [['chat', 'dark', 1440, 900], ['chat', 'light', 960, 640], ['room', 'dark', 960, 640], ['session', 'light', 960, 640]]) {
    await s.safe('follow', async () => {
      const page = await s.fresh({ w, h, settle: 900, q: 'fixture=groups&theme=' + theme });
      const at = `${k}, ${theme}, ${w}x${h}`, look = () => page.evaluate((v) => window.__follow.look(v), k);
      await page.evaluate(PAGE);
      await page.evaluate(OPEN[k]); await page.waitForTimeout(700);
      await page.evaluate((v) => window.__follow.long(v), k); await page.waitForTimeout(300);
      const opened = await look();
      check('follow', `${at}: a thread longer than the window stands at its end`, clear(opened), opened);

      await page.evaluate((v) => window.__follow.watch(v), k);
      await page.locator({ chat: '.bt-room:not(.bt-group) .k7-composer__text', room: '.bt-group .k7-composer__text', session: '#hx-view-session .ss-composer .k7-composer__text' }[k]).click();
      await page.keyboard.type('What is left to do?'); await page.keyboard.press('Enter');
      await page.waitForTimeout(REPLIED[k]);
      const run = await page.evaluate(() => window.__follow.stop()), end = await look();
      check('follow', `${at}: after a send the reply's last line is clear of the composer`, clear(end) && end.turns > opened.turns, { end, opened });
      check('follow', `${at}: and in every frame painted while it arrived`, run.frames >= 20 && run.worst <= 0, run);

      await page.evaluate((v) => { window.__follow.watch(v); window.__follow.send(v, 'And now?'); }, k);
      await page.waitForTimeout(REPLIED[k] / 2);
      await page.keyboard.press('Control+i'); await page.waitForTimeout(500); await page.setViewportSize({ width: w + 60, height: h + 40 });
      await page.waitForTimeout(REPLIED[k] / 2);
      const moved = await page.evaluate(() => window.__follow.stop()), held = await look();
      check('follow', `${at}: with the details opened and the window resized meanwhile it ends clear, never under for more than ${LATE} frames in a row`, clear(held) && moved.late <= LATE, { held, moved });

      await page.evaluate((v) => { window.__follow.send(v, 'And after that?'); }, k); await page.waitForTimeout(900);
      await page.evaluate((v) => { window.__follow.up(v, 400); }, k); await page.waitForTimeout(200);
      const away = await look();
      await page.waitForTimeout(REPLIED[k]);
      const kept = await look();
      check('follow', `${at}: a reader who scrolled up keeps their place while the reply arrives, and is told of it`, away.left > 300 && kept.top === away.top && !!kept.jump, { away, kept });
      let back = kept;
      for (let i = 0; i < 2 && back.jump; i++) { await page.evaluate((v) => { window.__follow.jump(v); }, k); await page.waitForTimeout(1200); back = await look(); }
      check('follow', `${at}: the pointer takes them to the end, by way of a card that waits`, clear(back), back);
      check('follow', `${at}: no page errors`, page.errors.length === 0, page.errors);
    });
  }
  await s.safe('follow', async () => {
    const page = await s.fresh({ w: 960, h: 640, settle: 900 });
    await page.evaluate(PAGE);
    await page.evaluate(() => { __hx.setState({ tab: 'bots' }); __hx.emit('hx:bot-select', { id: 'nina', from: 'smoke' }); }); await page.waitForTimeout(700);
    const card = () => page.evaluate(() => { const c = document.querySelector('.bt-room:not(.bt-group) [data-kit~="AskCard"][data-state="needs"]'), r = c.getBoundingClientRect(), z = document.querySelector('.bt-room:not(.bt-group) .bt-composer-zone').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), zone: Math.round(z.top), jump: window.__follow.look('chat').jump }; });
    const first = await card();
    const atTop = await page.evaluate(() => { const sc = document.querySelector('.bt-room:not(.bt-group) .bt-scroll'); window.__follow.up('chat', 9000); const f = sc.querySelector('.bt-log').firstElementChild.getBoundingClientRect(), b = sc.getBoundingClientRect(); return { first: Math.round(f.top - b.top), view: Math.round(b.height) }; });
    check('follow', 'as far up as a thread goes, its first line stands at the top of the view: there is no empty room to scroll into', atTop.first >= 0 && atTop.first < 80, atTop);
    await page.evaluate(() => { window.__follow.long('chat'); }); await page.waitForTimeout(300);
    await page.evaluate(() => { window.__follow.up('chat', 700); }); await page.waitForTimeout(300);
    const out = await card();
    await page.evaluate(() => { window.__follow.jump('chat'); }); await page.waitForTimeout(400);
    const there = await card();
    check('follow', 'a card that waits is in view as its chat opens; scrolled away it is pointed to, and the press brings it back', first.bottom <= first.zone && first.top > 0 && out.jump === 'Waiting for you' && there.bottom <= there.zone && there.top > 0 && !there.jump, { first, out, there });
  });
  await s.safe('follow', async () => {
    const page = await s.fresh({ w: 960, h: 640, settle: 900, q: 'fixture=groups' });
    await page.evaluate(PAGE); await page.evaluate(OPEN.room); await page.waitForTimeout(700);
    await page.evaluate(() => { window.__follow.long('room'); }); await page.waitForTimeout(300);
    const line = () => page.evaluate(() => window.__follow.line()), room = () => page.evaluate(OPEN.room);
    const talk = (n) => page.evaluate(async (times) => { const g = __hx.data().groups, id = g.snapshot().groups[0].id; for (let i = 0; i < times; i++) { await g.send(id, 'Round ' + i, 'now'); await new Promise((ok) => { setTimeout(ok, 3000); }); } }, n);
    for (const [where, away] of [['another chat', OPEN.chat], ['the Sessions tab', () => { __hx.setState({ tab: 'session' }); }]]) {
      await page.evaluate(away); await talk(3);
      await page.evaluate(() => { const g = __hx.data().groups; void g.send(g.snapshot().groups[0].id, 'One more', 'now'); });
      if (where === 'another chat') await room(); else await page.evaluate(() => { __hx.setState({ tab: 'bots' }); });
      await page.waitForTimeout(350);
      const open = await line();
      check('follow', `a room with unread messages, come back to from ${where}, opens with the NEW line near its top, and points to what is below`, open.at > 0 && open.at < 80 && open.below >= 9 && open.below <= 13 && open.left > 48 && !!open.jump, open);
      await page.waitForTimeout(3000);
      const more = await line();
      check('follow', `and stays there while more arrive (${where})`, more.top === open.top && more.left > open.left, { open, more });
      await page.evaluate(() => { window.__follow.jump('room'); }); await page.waitForTimeout(300);
      let end = await line();
      if (end.jump) { await page.evaluate(() => { window.__follow.jump('room'); }); await page.waitForTimeout(300); end = await line(); }
      check('follow', `the pointer takes the reader to the end, and it follows from there (${where})`, clear(end), end);
    }
    await page.evaluate(OPEN.chat); await room(); await page.waitForTimeout(500);
    const none = await line();
    check('follow', 'with nothing unread it opens at its end, with no NEW line', none.at === null && none.left <= 2, none);
  });
  await s.safe('follow', async () => {
    const page = await s.fresh({ w: 960, h: 640, settle: 900, q: 'fixture=groups' });
    await page.evaluate(PAGE);
    for (const k of ['chat', 'session']) {
      await page.evaluate(OPEN[k]); await page.waitForTimeout(500);
      await page.evaluate((v) => { window.__follow.send(v, 'Go on'); }, k); await page.evaluate(OPEN.room);
      await page.waitForTimeout(REPLIED[k]);
      if (k === 'session') await page.evaluate(() => { const x = __hx.data().sessions.list.get().find((r) => !r.draft && r.id === 's1'); __hx.emit('hx:session-select', { id: x.id, from: 'smoke' }); });
      await page.evaluate(OPEN[k]); await page.waitForTimeout(500);
      const at = await page.evaluate((v) => window.__follow.look(v), k);
      check('follow', `a ${k} that was answered while another was open opens at its end`, at.left <= 2 && at.under <= 0, at);
    }
  });
  await s.close();
}
