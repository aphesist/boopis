import { readFileSync } from 'node:fs';
import { check, scenario } from './harness.mjs';

const PAGE = readFileSync(new URL('./follow-page.js', import.meta.url), 'utf8');
const VIEW = {
  chat: () => { __hx.setState({ tab: 'bots' }); __hx.emit('hx:bot-select', { id: 'atlas', from: 'smoke' }); },
  room: () => { __hx.setState({ tab: 'bots' }); document.querySelector('.bt-group-rows > [data-kit~="ListRow"]').click(); },
  session: () => { const x = __hx.data().sessions.list.get().find((r) => !r.draft && r.id !== 's1'); __hx.setState({ tab: 'session' }); __hx.emit('hx:session-select', { id: x.id, from: 'smoke' }); }
};
const TAB = { chat: 'bots', room: 'bots', session: 'session' };

export async function followResize(env) {
  const s = scenario(env);
  for (const k of ['room', 'chat', 'session']) {
    await s.safe('follow-resize', async () => {
      const page = await s.fresh({ w: 1440, h: 900, settle: 900, q: 'fixture=groups' });
      await page.evaluate(PAGE); await page.evaluate(VIEW[k]); await page.waitForTimeout(600);
      await page.evaluate((v) => { window.__follow.long(v); }, k); await page.waitForTimeout(300);
      const size = async (w, h, wait = 0) => { await page.setViewportSize({ width: w, height: h }); if (wait) await page.waitForTimeout(wait); };
      const through = async (wait) => { for (const [w, h] of [[1200, 900], [390, 844], [960, 640], [1920, 900], [960, 640], [1440, 900]]) await size(w, h, wait); };
      const zoom = async (z) => { await size(Math.round(1440 / z), Math.round(900 / z), 300); };
      const moves = {
        'the window shrinks and grows back': () => through(350),
        'and in quick succession': () => through(0),
        'a frame taller and a frame back': () => page.evaluate((v) => window.__follow.jolt(v, 60), k),
        'the details open and close': async () => { await page.keyboard.press('Control+i'); await page.waitForTimeout(500); await page.keyboard.press('Control+i'); await page.waitForTimeout(500); },
        'the interface size goes up and back': async () => { await zoom(1.12); await zoom(1.25); await zoom(1); }
      };
      await page.evaluate((v) => { window.__follow.reads(v); }, k);
      for (const [name, move] of Object.entries(moves)) {
        for (const behind of [false, true]) {
          if (behind && name.startsWith('the details')) continue;
          if (behind) await page.evaluate((t) => { __hx.setState({ tab: t === 'bots' ? 'session' : 'bots' }); }, TAB[k]);
          await move(); await page.waitForTimeout(300);
          if (behind) await page.evaluate((t) => { __hx.setState({ tab: t }); }, TAB[k]);
          await page.waitForTimeout(400);
          const at = await page.evaluate((v) => window.__follow.look(v), k), up = await page.evaluate(() => window.__follow.read());
          check('follow-resize', `${k}: ${name}${behind ? ', behind the other tab' : ''}: it is at its end and was never taken for read up`, at.overflow && at.left <= 2 && at.under <= 0 && !up, { at, up });
        }
      }
      await page.evaluate((v) => { window.__follow.send(v, 'And now?'); }, k); await page.waitForTimeout(1500);
      const sent = await page.evaluate((v) => window.__follow.look(v), k);
      check('follow-resize', `${k}: a message sent after all of it is in view`, sent.left <= 2 && sent.under <= 0, sent);
    });
  }
  await s.close();
}
