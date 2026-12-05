/* A pane that is not shown is not rendered (L-code-39), and nothing that started in it while hidden plays when it comes back: a new
   mark is drawn already and a state change has settled, while the tab switch's own motion still runs. Chromium is the engine that would replay. */
import { check, scenario } from './harness.mjs';

/* Bots mounts on its first need (shell/stages.ts): each case opens it once and returns to Sessions, so the pane is mounted, then hidden */
async function mountedThenHidden(page) {
  await page.click('#hx-tab-bots'); await page.waitForTimeout(900);
  await page.click('#hx-tab-session'); await page.waitForTimeout(900);
}

export async function panes(env) {
  const s = scenario(env);
  await s.safe('panes', async () => {
    const page = await s.fresh({ settle: 600 });
    await mountedThenHidden(page);
    const hidden = await page.evaluate(() => getComputedStyle(document.getElementById('hx-view-bots')).contentVisibility);
    /* while Sessions is in front: a new mark into the Bots view, and a Bots-list row made current (its ground transitions) */
    await page.evaluate(() => {
      const box = document.createElement('div'); box.id = 'smoke-panes';
      box.innerHTML = __hx.kit.html.mark({ text: 'drawn', isNew: true });
      document.getElementById('hx-view-bots').append(box); __hx.kit.wire(box);
      const row = [...document.querySelectorAll('#hx-list-bots .k7-lrow')].find((r) => !r.hasAttribute('data-current'));
      row.id = 'smoke-row'; row.setAttribute('data-current', '');
    });
    await page.waitForTimeout(700);
    const frames = await page.evaluate(async () => {
      const drawn = document.querySelector('#smoke-panes .k7-mark'), changed = document.getElementById('smoke-row'), view = document.getElementById('hx-view-bots'), out = [];
      const running = (el) => el.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName || a.transitionProperty);
      document.getElementById('hx-tab-bots').click();
      for (let i = 0; i < 6; i++) {
        await new Promise(requestAnimationFrame);
        out.push({ drawn: running(drawn), changed: running(changed), newFlag: drawn.hasAttribute('data-mark-new'),
          switch: view.getAnimations({ subtree: true }).filter((a) => a.transitionProperty === '--hx-dock-space').length });
      }
      return out;
    });
    check('panes', 'the Bots view is not rendered while Sessions is in front', hidden === 'hidden', hidden);
    check('panes', 'a new mark put into the hidden view does not draw in when the view comes back', frames.every((f) => !f.drawn.length && !f.newFlag), frames);
    check('panes', 'a row made current in the hidden list does not transition when the list comes back', frames.every((f) => !f.changed.length), frames);
    check('panes', 'the tab switch\'s own motion still runs in the view that comes back (its lift above the dock)', frames.some((f) => f.switch > 0), frames);
  });
  /* the dock toggled while Bots is hidden: everything in the view, its room's ground strip (a pseudo-element) too, moves from the same lift */
  await s.safe('panes', async () => {
    const page = await s.fresh({ settle: 600 });
    await mountedThenHidden(page);
    const before = await page.evaluate(() => getComputedStyle(document.querySelector('#hx-view-bots .bt-scroll')).getPropertyValue('--hx-dock-space').trim());
    await page.evaluate(() => __hx.setState({ dock: __hx.state.dock === 'on' ? 'off' : 'on' }));
    await page.waitForTimeout(900);
    const lifts = await page.evaluate(async () => {
      const view = document.getElementById('hx-view-bots'), room = view.querySelector('.bt-room'), sc = view.querySelector('.bt-scroll'), out = [];
      const lift = (el, pe) => getComputedStyle(el, pe).getPropertyValue('--hx-dock-space').trim();
      document.getElementById('hx-tab-bots').click();
      for (let i = 0; i < 4; i++) { await new Promise(requestAnimationFrame); out.push({ strip: lift(room, '::after'), scroll: lift(sc, null) }); }
      return out;
    });
    check('panes', 'after a dock change while hidden, the room\'s ground strip moves with the view (the same lift each frame)', lifts.every((f) => f.strip === f.scroll), lifts);
    check('panes', 'the dock change moved the lift (the check above is not vacuous)', lifts.length > 0 && lifts[0].scroll !== before, { before, first: lifts[0] });
  });
  await s.close();
}
