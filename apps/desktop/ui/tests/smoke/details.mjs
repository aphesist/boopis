import { check, scenario } from './harness.mjs';

const look = (page) => page.evaluate(() => {
  const b = document.getElementById('hx-btn-right'), right = document.getElementById('hx-right-shell');
  return { shown: !!b && !b.hidden && b.getBoundingClientRect().width > 0, right: __hx.state.right, panel: (right?.textContent ?? '').trim().length };
});

export async function detailsToggle(env) {
  const s = scenario(env);
  await s.safe('details', async () => {
    const page = await s.fresh({ settle: 600, q: 'fixture=groups' });
    await page.evaluate(() => { const x = __hx.data().sessions.list.get().find((r) => !r.draft); if (x) __hx.emit('hx:session-select', { id: x.id, from: 'smoke' }); });
    await page.waitForTimeout(400);
    let r = await look(page);
    check('details', 'a started session shows "Show details"', r.shown, r);
    await page.keyboard.press('Control+i'); await page.waitForTimeout(400);
    r = await look(page);
    check('details', 'and opens a panel with content', r.right === 'open' && r.panel > 0, r);
    await page.evaluate(() => __hx.emit('hx:new-session', { from: 'smoke' })); await page.waitForTimeout(500);
    r = await look(page);
    check('details', 'the new session\'s canvas hides it and closes the open panel', !r.shown && r.right === 'closed', r);
    await page.keyboard.press('Control+i'); await page.waitForTimeout(300);
    r = await look(page);
    check('details', 'mod+I on the canvas opens nothing', r.right === 'closed', r);
    await page.keyboard.press('Alt+2'); await page.waitForTimeout(500);
    await page.evaluate(() => { const b = __hx.data().bots.snapshot().bots[0]; if (b) __hx.emit('hx:bot-select', { id: b.id, from: 'smoke' }); });
    await page.waitForTimeout(400);
    r = await look(page);
    check('details', 'a bot\'s chat shows it', r.shown, r);
    await page.keyboard.press('Control+i'); await page.waitForTimeout(400);
    r = await look(page);
    check('details', 'and opens the bot\'s details', r.right === 'open' && r.panel > 0, r);
    await page.evaluate(() => __hx.emit('hx:new-bot', { from: 'smoke' })); await page.waitForTimeout(400); await page.click('#hx-new-bot [data-go]'); await page.waitForTimeout(1300);
    r = await look(page);
    const pane = await page.evaluate(() => ({ name: document.querySelector('#hx-right-bots .k7-pane__name')?.textContent ?? '', head: document.querySelector('.bt-iv [data-iv-name]')?.textContent ?? '', orb: !!document.querySelector('#hx-right-bots .k7-pane__head orb-avatar') }));
    check('details', 'New bot\'s chat shows them: the new bot\'s orb and name', r.shown && r.right === 'open' && pane.orb && !!pane.name && pane.name === pane.head, { ...r, ...pane });
    const g = await page.evaluate(() => { const row = document.querySelector('.hx-side__inner [data-gid]'); row?.click(); return row?.getAttribute('data-gid') ?? null; });
    await page.waitForTimeout(500);
    r = await look(page);
    check('details', 'a group\'s chat shows it', !!g && r.shown, { ...r, g });
  });
  await s.close();
}

export async function threadRoom(env) {
  const s = scenario(env);
  await s.safe('thread', async () => {
    const page = await s.fresh({ settle: 900 });
    await page.evaluate(() => { const x = __hx.data().sessions.list.get().find((r) => !r.draft); if (x) __hx.emit('hx:session-select', { id: x.id, from: 'smoke' }); });
    await page.waitForTimeout(700);
    const r = await page.evaluate(() => {
      const sc = document.querySelector('#hx-view-session .ss-scroll'); sc.scrollTop = sc.scrollHeight;
      const last = [...sc.querySelectorAll('[data-hx-turn]')].pop(), comp = document.querySelector('#hx-view-session .ss-composer');
      const bars = [...document.querySelectorAll('#hx-view-session .k7-hoverbar')].map((bar) => { bar.setAttribute('data-shown', ''); const bub = bar.closest('.k7-hoverrow')?.querySelector('.k7-bubble'); if (!bub) return 0; const a = bar.getBoundingClientRect(), b = bub.getBoundingClientRect(); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top ? 1 : 0; });
      return { dock: __hx.state.dock, lastBottom: Math.round(last.getBoundingClientRect().bottom), compTop: Math.round(comp.getBoundingClientRect().top), overlaps: bars.reduce((a, b) => a + b, 0), bars: bars.length };
    });
    check('thread', 'with the dock showing, the newest turn scrolls clear of the composer', r.dock === 'on' && r.lastBottom <= r.compTop, r);
    check('thread', 'a message\'s hover actions never sit on its bubble', r.bars > 0 && r.overlaps === 0, r);
  });
  await s.close();
}
