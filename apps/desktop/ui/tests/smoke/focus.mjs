/* Focus rings and focus tips, both directions (QA A6, A7): after a pointer action a script's focus (Settings' first page, a menu's
   trigger after Esc) draws no ring and opens no tip; under Tab every focusable row draws one (the sidebar's rows too), and a tip opened
   from the keyboard closes on Esc and on blur. */
import { check, scenario } from './harness.mjs';

/** whether the focused element draws a ring: its outline, or the drawn corner's ring (`::after` in --focus) */
const RING = () => {
  const a = document.activeElement;
  if (!a || a === document.body) return { ring: false, what: 'nothing focused' };
  const cs = getComputedStyle(a), after = getComputedStyle(a, '::after');
  const probe = document.createElement('i'); probe.style.color = 'var(--focus)'; a.append(probe);
  const focus = getComputedStyle(probe).color; probe.remove();
  const transparent = (c) => c === 'transparent' || /rgba\(.*,\s*0\)$/.test(c);
  const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 && !transparent(cs.outlineColor);
  const drawn = a.hasAttribute('data-sq-on') && after.backgroundColor === focus;
  return { ring: outline || drawn, what: (a.getAttribute('aria-label') || a.textContent || a.className).trim().slice(0, 40), outline: cs.outlineStyle + ' ' + cs.outlineColor, after: after.backgroundColor };
};
const TIP = () => document.querySelector('.k7-tip[data-floating].is-in') !== null;

export async function focusRings(env) {
  const s = scenario(env);
  const { ev, press } = s;
  let page = await s.fresh();
  await s.safe('focus', async () => {
    check('focus', 'the app starts as the pointer\'s: no ring before a key', (await ev(() => document.documentElement.dataset.modality)) === 'pointer');
    /* the pointer: Settings opens on General, focused by the script, with no ring */
    await page.click('#hx-btn-settings');
    await page.waitForTimeout(400);
    const opened = await ev(RING);
    check('focus', 'a click on Settings focuses General with no ring (A6)', !opened.ring && /General/.test(opened.what), opened);
    /* the keyboard: the next arrow draws it */
    await press('ArrowDown', 200);
    const moved = await ev(RING);
    check('focus', 'an arrow draws the ring on the next page', moved.ring, moved);
    await press('Escape', 300);

    /* a sidebar row under Tab draws a ring (A7) */
    page = await s.fresh();
    let row = null;
    for (let i = 0; i < 40 && !row; i++) {
      await press('Tab', 60);
      const r = await ev(() => { const a = document.activeElement; return a && a.matches('.k7-lrow') && a.closest('.hx-side, #hx-list-session, #hx-list-bots') ? true : null; });
      if (r) row = await ev(RING);
    }
    check('focus', 'Tab reaches a sidebar row and it draws a ring (A7)', !!row && row.ring, row);
    if (row) {
      await press('ArrowDown', 150);
      const next = await ev(RING);
      check('focus', 'the next row under the arrow draws it too', next.ring, next);
    }

    /* tips: from the keyboard a focus opens one, Esc and blur close it; after a click on the same control none opens */
    page = await s.fresh();
    let tipped = false;
    for (let i = 0; i < 40 && !tipped; i++) { await press('Tab', 120); tipped = await ev(() => !!document.activeElement?.closest('[data-tip]')) && await ev(TIP); }
    check('focus', 'a control with a tip, reached by Tab, shows its tip', tipped);
    await press('Escape', 150);
    check('focus', 'Esc closes the tip', !(await ev(TIP)));
    await ev(() => { const t = document.activeElement?.closest('[data-tip]'); if (t) { t.blur(); t.focus(); } });
    await page.waitForTimeout(150);
    await ev(() => document.activeElement?.blur());
    await page.waitForTimeout(150);
    check('focus', 'blur closes the tip', !(await ev(TIP)));
    const tipEl = await ev(() => { const t = [...document.querySelectorAll('[data-tip]')].find((x) => x.getBoundingClientRect().width > 0 && x.matches('button')); if (!t) return null; t.id ||= 'qa-tip-target'; return '#' + t.id; });
    if (tipEl) {
      await page.mouse.click(2, 450);   /* a pointer action somewhere quiet */
      await page.waitForTimeout(100);
      await ev((sel) => document.querySelector(sel)?.focus(), tipEl);
      await page.waitForTimeout(200);
      const r = await ev(RING);
      check('focus', 'after a click, a script\'s focus on a control shows no ring and no tip (A6, the "More" after Esc)', !r.ring && !(await ev(TIP)), r);
    }
  });
  await s.close();
}
