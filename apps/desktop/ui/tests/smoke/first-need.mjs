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
  f8: (p) => p.keyboard.press('F8'),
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
  await s.close();
}
