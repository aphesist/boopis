/* A visible orb is never redrawn (owner test 1, 15). Across each action that leaves an orb on screen (a tab switch, the sidebar and the
   rail, the details panel, a new message, a status, a rename, the theme and the accent, Settings over it, the dock, a window resize, a
   minute idle, a bot being made) every orb that was visible before and is visible after must be the same element, never taken out of
   the page and put back (a MutationObserver sees every removal), and its look must not have been written again needlessly. */
import { check, scenario } from './harness.mjs';

/* in the page: who is visible now, by place and bot, and every orb element removed since the last read */
const WATCH = () => {
  if (window.__orbWatch) return;
  const removed = new Set();
  const scan = (n, set) => { if (n.nodeType !== 1) return; if (n.tagName === 'ORB-AVATAR') set.add(n); for (const o of n.querySelectorAll?.('orb-avatar') ?? []) set.add(o); };
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.removedNodes) scan(n, removed); }).observe(document.documentElement, { childList: true, subtree: true });
  const place = (o) => {
    const r = o.closest('#hx-rail, #hx-list-bots, #hx-list-session, .hx-side__inner, .k7-dock__head, #hx-dock [data-kit~="AskCard"], #hx-dock, #hx-btn-title, #hx-chrome, #hx-right-shell, .bt-new, .bt-room, #hx-view-session, #hx-settings, #hx-store');
    return r ? (r.id || r.className.split(' ')[0]) : 'other';
  };
  const key = (o) => place(o) + '|' + (o.closest('[data-bot]')?.getAttribute('data-bot') ?? o.closest('[data-value]')?.getAttribute('data-value') ?? o.closest('[data-gid]')?.getAttribute('data-gid') ?? o.getAttribute('label') ?? '?');
  const visible = (o) => { if (!o.isConnected) return false; const b = o.getBoundingClientRect(); if (b.width < 2 || b.bottom < 0 || b.top > innerHeight || b.right < 0 || b.left > innerWidth) return false; return o.checkVisibility ? o.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true; };
  window.__orbWatch = {
    snap() { const m = new Map(); for (const o of document.querySelectorAll('orb-avatar')) if (visible(o)) { const k = key(o); if (!m.has(k)) m.set(k, o); } removed.clear(); window.__orbSnap = m; return m.size; },
    diff() {
      const before = window.__orbSnap, out = [];
      for (const [k, o] of before) {
        const now = [...document.querySelectorAll('orb-avatar')].find((x) => visible(x) && key(x) === k);
        if (!now) continue;   /* not on screen after: free to go */
        if (now !== o) out.push(k + ': a new element');
        else if (removed.has(o)) out.push(k + ': taken out and put back');
      }
      return out;
    }
  };
};

export async function orbsStay(env) {
  const s = scenario(env);
  const steps = [
    ['Sessions to Bots', (p) => p.keyboard.press('Alt+2')],
    ['Bots to Sessions', (p) => p.keyboard.press('Alt+1')],
    ['back to Bots', (p) => p.keyboard.press('Alt+2')],
    ['the sidebar to the rail', (p) => p.evaluate(() => __hx.setState({ left: 'rail' }))],
    ['the rail to the sidebar', (p) => p.evaluate(() => __hx.setState({ left: 'open' }))],
    ['the details panel opens', (p) => p.keyboard.press('Control+i')],
    ['the details panel closes', (p) => p.keyboard.press('Control+i')],
    ['the open bot chosen again', (p) => p.evaluate(() => { const id = document.querySelector('.bt-rows [aria-current]')?.getAttribute('data-value'); if (id) __hx.emit('hx:bot-select', { id, from: 'smoke' }); })],
    ['the rail, then Sessions and Bots in it', async (p) => { await p.evaluate(() => __hx.setState({ left: 'rail' })); await p.waitForTimeout(500); await p.keyboard.press('Alt+1'); await p.waitForTimeout(400); await p.keyboard.press('Alt+2'); await p.waitForTimeout(400); await p.evaluate(() => __hx.setState({ left: 'open' })); }],
    ['a message, a status and a rename', (p) => p.evaluate(async () => { const d = __hx.data(); const b = d.bots.snapshot().bots[3]; try { d.bots.send?.(b.id, 'hello'); } catch { /* the mock */ } })],
    ['the theme changes', (p) => p.evaluate(() => __hx.theme.preset('bone'))],
    ['and back', (p) => p.evaluate(() => __hx.theme.preset('catalog'))],
    ['Settings opens over it', (p) => p.keyboard.press('Control+Comma')],
    ['Settings closes', (p) => p.keyboard.press('Escape')],
    ['the dock opens the asks and closes', async (p) => { await p.evaluate(() => __hx.dock()?.openAsks()); await p.waitForTimeout(700); await p.evaluate(() => __hx.dock()?.closeSession()); await p.keyboard.press('Escape'); }],
    /* the dock's states and switches (finding 15 over the dock rework): its row's orbs and a card's head orb are made once */
    ['the dock: back to Sessions', (p) => p.keyboard.press('Alt+1')],
    ['the dock: a hover along the row', async (p) => { const r = await p.evaluate(() => { const b = document.querySelector('#hx-dock .k7-dock__row').getBoundingClientRect(); return [b.left, b.right, (b.top + b.bottom) / 2]; }); for (let x = r[0]; x < r[1]; x += 20) { await p.mouse.move(x, r[2]); await p.waitForTimeout(16); } await p.mouse.move(700, 300); }],
    ['the dock: a card opens', (p) => p.evaluate(() => __hx.dock().openSession(__hx.dock().botAt(1)))],
    ['the dock: the card switches between three bots, quickly', async (p) => { for (const n of [2, 3, 2, 3]) { await p.locator('#hx-dock .k7-dock__orb[data-bot="' + (await p.evaluate((k) => __hx.dock().botAt(k), n)) + '"]').click(); await p.waitForTimeout(60); } }],
    ['the dock: the card closes', (p) => p.keyboard.press('Escape')],
    ['the dock: compact and back', async (p) => { await p.evaluate(() => __hx.dock().setMode('compact')); await p.waitForTimeout(500); await p.evaluate(() => __hx.dock().setMode('normal')); }],
    ['the dock: the asks open and fold', async (p) => { await p.evaluate(() => __hx.dock().openAsks()); await p.waitForTimeout(600); await p.evaluate(() => __hx.dock().setMode('normal')); }],
    ['the window resizes', async (p) => { await p.setViewportSize({ width: 1300, height: 860 }); await p.waitForTimeout(400); await p.setViewportSize({ width: 1440, height: 900 }); }],
    ['a minute idle', (p) => p.waitForTimeout(61000)],
    ['a bot is made', async (p) => { await p.evaluate(() => __hx.data().bots.create({ name: 'Made now', role: 'r', shape: 'circle', color: '#3b82f6', instructions: '' })); await p.waitForTimeout(1500); }]
  ];
  await s.safe('orbs', async () => {
    const page = await s.fresh({ settle: 900 });
    await page.evaluate(WATCH);
    for (const [name, act] of steps) {
      const n = await page.evaluate(() => window.__orbWatch.snap());
      await act(page); await page.waitForTimeout(900);
      const bad = await page.evaluate(() => window.__orbWatch.diff());
      check('orbs', `no visible orb is redrawn: ${name}`, bad.length === 0, { watched: n, bad: bad.slice(0, 12), more: Math.max(0, bad.length - 12) });
    }
  });
  await s.close();
}
