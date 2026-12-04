/* Puts one scroller in the middle of its content with both edges showing, for the stills, the clip and the idle CPU.
   Evaluated in the e2e build after boot: window.__peStage(which, theme) resolves to the edge rectangles in CSS px. */
window.__peStage = async (which, theme) => {
  const H = window.__hx, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tap = (sel) => { const e = document.querySelector(sel); if (!e) throw new Error('missing ' + sel); e.click(); };
  /* the orbs held still, so a still or an idle reading is the edge alone */
  document.querySelectorAll('orb-avatar').forEach((o) => o.setAttribute('static', ''));
  if (theme) { H.setState({ theme }); await sleep(400); }
  let sc, bottom;
  if (which === 'chat') {
    const ss = H.data().sessions;
    const long = 'Here is the next part of the work. The helpers in src/billing now take and return Cents, the rounding happens once at the edge, ' +
      'and the property test splits windows five thousand ways. ';
    for (let i = 0; i < 30; i++) ss.send('s2', (i % 3 ? long : long + long) + '(' + (i + 1) + ')', { model: 'sonnet 5.5', governed: false, smart: false, assume: [] });
    ss.stop('s2');
    tap('#hx-list-session .k7-lrow:nth-child(2)'); await sleep(1500);
    sc = document.querySelector('#hx-view-session .ss-scroll');
  } else if (which === 'settings') {
    tap('#hx-btn-settings'); await sleep(1000); tap('#hx-set-nav-keys'); await sleep(800);
    sc = document.querySelector('#hx-settings-page');
  } else {
    tap('#hx-btn-store'); await sleep(1500);
    sc = document.querySelector('#hx-store .k7-dialog__body');
  }
  const r = sc.getBoundingClientRect();
  const comp = which === 'chat' ? document.querySelector('.ss-composer').getBoundingClientRect() : null;
  bottom = comp ? comp.top : r.bottom;
  const col = which === 'chat' ? document.querySelector('.ss-col').getBoundingClientRect() : r;
  /* a position near the middle where a line of text crosses both edges, so the still shows what each treatment does to text */
  const mid = Math.round((sc.scrollHeight - sc.clientHeight) / 2), x = which === 'chat' ? (col.left + col.right) / 2 : r.left + (r.right - r.left) * 0.15;
  const texty = (y) => { const e = document.elementFromPoint(x, y); return !!e && sc.contains(e) && e !== sc && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); };
  const max = sc.scrollHeight - sc.clientHeight - 40;
  for (let d = 0; d < 400 && mid + d < max; d += 3) { sc.scrollTop = mid + d; if (texty(r.top + 14) && texty(bottom - 14)) break; }
  await sleep(900);
  document.querySelectorAll('orb-avatar').forEach((o) => o.setAttribute('static', ''));
  return { left: Math.max(0, col.left - 24), right: Math.min(innerWidth, col.right + 24), top: r.top, bottom, scrollTop: sc.scrollTop };
};
