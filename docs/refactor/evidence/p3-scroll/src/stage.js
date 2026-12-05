/* Puts one scroller on a scene for the stills, in the e2e build after boot: __p3Stage(scene) resolves to the region to crop, in CSS px.
   The same code runs on the build before and the build after, so the two stills differ only by the app. */
window.__p3Stage = async (scene) => {
  const H = window.__hx, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tap = (sel) => { const e = document.querySelector(sel); if (!e) throw new Error('missing ' + sel); e.click(); };
  document.querySelectorAll('orb-avatar').forEach((o) => o.setAttribute('static', ''));
  H.setState({ theme: 'dark' }); await sleep(400);
  const SC = { chat: '#hx-view-session .ss-scroll', settings: '#hx-settings-page', store: '#hx-store .k7-dialog__body', palette: '#hx-palette-list', dock: '.k7-dock__panel[data-shown] .k7-dock__scroll, .k7-dock__panel[data-shown]' };
  const [kind0, where = 'middle'] = scene.split('-'), bar = kind0 === 'chatbar', kind = bar ? 'chat' : kind0;   /* chatbar: the chat's right 160 px at full height, the scrollbar's column */
  let sc, box;
  if (kind === 'chat') {
    const ss = H.data().sessions;
    const long = 'Here is the next part of the work. The helpers in src/billing now take and return Cents, the rounding happens once at the edge, and the property test splits windows five thousand ways. ';
    for (let i = 0; i < 30; i++) ss.send('s2', (i % 3 ? long : long + long) + '(' + (i + 1) + ')', { model: 'sonnet 5.5', governed: false, smart: false, assume: [] });
    ss.stop('s2');
    tap('#hx-list-session .k7-lrow:nth-child(2)'); await sleep(1500);
  } else if (kind === 'settings') { tap('#hx-btn-settings'); await sleep(1000); tap('#hx-set-nav-keys'); await sleep(800); }
  else if (kind === 'store') { tap('#hx-btn-store'); await sleep(1500); }
  else if (kind === 'palette') { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true })); await sleep(800); }
  else if (kind === 'dock') {
    const d = H.dock(); d.openAsks(); await sleep(1200);
    if (!document.querySelector('.k7-dock__panel[data-open="stack"]:not([inert])')) { d.openSession(d.botAt(1)); await sleep(1200); }
  }
  const panel = kind === 'dock' ? document.querySelector('.k7-dock__panel:not([inert])') : null;
  sc = kind === 'dock' ? (panel.querySelector('.k7-dock__scroll') || panel) : document.querySelector(SC[kind]);
  box = kind === 'dock' ? panel : kind === 'palette' ? document.querySelector('.k7-cpal') : kind === 'chat' ? document.querySelector('#hx-view-session') : sc;
  /* the mock has one ask, so the stack is made longer than its room by copies of it (the same on both builds) */
  if (kind === 'dock') { const ask = sc.querySelector('[data-kit~="AskCard"]'); if (ask) for (let i = 0; i < 2; i++) sc.append(ask.cloneNode(true)); await sleep(400); }
  const max = sc.scrollHeight - sc.clientHeight;
  sc.scrollTop = where === 'start' ? 0 : where === 'end' ? max : Math.round(max / 2);
  await sleep(1000);
  sc.setAttribute('data-scrolling', ''); sc.style.setProperty('--sb-a', '1');
  await sleep(600);
  const r = box.getBoundingClientRect(), s = sc.getBoundingClientRect(), col = kind === 'chat' ? document.querySelector('.ss-col').getBoundingClientRect() : r;
  if (bar) return { left: s.right - 160, right: s.right, top: s.top, bottom: s.bottom, overflow: max > 0, look: document.documentElement.dataset.edgeLook || null };
  return { left: Math.max(0, col.left - 40), right: Math.min(innerWidth, col.right + 40), top: Math.max(0, r.top - 8), bottom: Math.min(innerHeight, r.bottom + 8), scroller: [s.top, s.bottom], overflow: max > 0, scrollTop: sc.scrollTop, look: document.documentElement.dataset.edgeLook || null };
};
