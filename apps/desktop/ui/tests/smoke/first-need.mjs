/* The other side mounts on its first need (shell/stages.ts, L-code-55): whichever tab the app boots on, each way to the other side
   mounts it with its content: the tab, Alt+1/2, F8, a select from elsewhere, the #hash, and a dock orb or the palette. */
import { check, scenario } from './harness.mjs';

const SIDES = {
  session: { other: 'bots', list: '#hx-list-bots', view: '#hx-view-bots', rows: '#hx-list-bots .k7-lrow', alt: 'Alt+2' },
  bots: { other: 'session', list: '#hx-list-session', view: '#hx-view-session', rows: '#hx-list-session [data-kit~="ListRow"]', alt: 'Alt+1' }
};
const ENTRIES = {
  tab: (p, o) => p.click('#hx-tab-' + o.other),
  alt: (p, o) => p.keyboard.press(o.alt),
  /* F8 goes through what needs you in front first, then the other side's (the store's list) */
  f8: async (p, o) => {
    /* the mock's sessions carry no Needs you flag: one is given it, as a provider would for a waiting approval */
    if (o.other === 'session') await p.evaluate(() => { const l = __hx.data().sessions.list; l.set(l.get().map((x) => (x.id === 's2' ? { ...x, needs: 'approval' } : x))); });
    for (let i = 0; i < 6 && (await p.evaluate(() => __hx.state.tab)) !== o.other; i++) { await p.keyboard.press('F8'); await p.waitForTimeout(250); }
  },
  select: (p, o) => p.evaluate((other) => {
    if (other === 'bots') __hx.emit('hx:bot-select', { id: __hx.data().bots.snapshot().bots[0].id, from: 'dock' });
    else __hx.emit('hx:session-select', { id: __hx.data().sessions.list.get().find((s) => !s.draft).id, from: 'palette' });
  }, o.other),
  hash: (p, o) => p.evaluate((other) => { location.hash = '#' + other; }, o.other),
  /* booting on Sessions: a double click on a dock orb (its full chat); booting on Bots: the palette's session row */
  elsewhere: async (p, o) => {
    if (o.other === 'bots') { await p.dblclick('#hx-dock .k7-dock__orb[data-bot]'); return; }
    await p.keyboard.press('Control+k'); await p.waitForTimeout(300); await p.keyboard.type('webhook'); await p.waitForTimeout(300); await p.keyboard.press('Enter');
  }
};

export async function firstNeed(env) {
  const s = scenario(env);
  for (const boot of ['session', 'bots']) for (const [name, act] of Object.entries(ENTRIES)) {
    await s.safe('first-need', async () => {
      const o = SIDES[boot];
      const page = await s.fresh({ settle: 400 });
      if (boot === 'bots') {
        await page.goto(page.url().split('#')[0] + '#bots'); await page.reload();   /* a hash alone does not reload */
        await page.waitForFunction(() => window.__hx && !document.getElementById('hx-app').classList.contains('is-booting'), null, { timeout: 10000 });
        await page.waitForTimeout(400);
      }
      const before = await page.evaluate((sel) => ({ tab: __hx.state.tab, mounted: !!document.querySelector(sel).dataset.module }), o.view);
      await act(page, o); await page.waitForTimeout(600);
      const after = await page.evaluate((x) => ({ list: document.querySelector(x.list).dataset.module ?? null, view: document.querySelector(x.view).dataset.module ?? null, rows: document.querySelectorAll(x.rows).length }), o);
      check('first-need', `booted on ${boot}: ${name} mounts the ${o.other} side with its content`, before.tab === boot && !before.mounted && !!after.list && !!after.view && after.rows > 0 && page.errors.length === 0, { before, after, errors: page.errors });
    });
  }
  /* and only its own first need: what is done on the side in front never mounts the other one */
  await s.safe('first-need', async () => {
    let page = await s.fresh({ settle: 400 });
    const mounted = (sel) => page.evaluate((x) => !!document.querySelector(x).dataset.module, sel);
    await page.hover('#hx-tab-session'); await page.waitForTimeout(200);
    await page.locator('#hx-list-session [data-kit~="ListRow"]').nth(1).click(); await page.waitForTimeout(500);
    await page.evaluate(() => { __hx.emit('hx:new-session', { from: 'smoke' }); }); await page.waitForTimeout(400);
    await page.evaluate(() => { const x = __hx.data().sessions.list.get().find((r) => !r.draft); __hx.emit('hx:session-select', { id: x.id, from: 'smoke' }); }); await page.waitForTimeout(400);
    await page.keyboard.press('Control+i'); await page.waitForTimeout(500);
    const r1 = { bots: await mounted('#hx-view-bots'), list: await mounted('#hx-list-bots'), details: await mounted('#hx-right') };
    check('first-need', 'booted on Sessions: hovering its own tab, a session row, New session, a select and the details mount only the details pane', !r1.bots && !r1.list && r1.details && page.errors.length === 0, { r1, errors: page.errors });
    page = await s.fresh({ settle: 400 });
    await page.goto(page.url().split('#')[0] + '#bots'); await page.reload();
    await page.waitForFunction(() => window.__hx && !document.getElementById('hx-app').classList.contains('is-booting'), null, { timeout: 10000 }); await page.waitForTimeout(400);
    await page.hover('#hx-tab-bots'); await page.waitForTimeout(200);
    await page.locator('#hx-list-bots .k7-lrow').nth(1).click(); await page.waitForTimeout(500);
    const r2 = { session: await mounted('#hx-view-session'), list: await mounted('#hx-list-session') };
    check('first-need', 'booted on Bots: hovering its own tab and a bot row mount nothing of Sessions', !r2.session && !r2.list && page.errors.length === 0, { r2, errors: page.errors });
  });
  await s.close();
}
