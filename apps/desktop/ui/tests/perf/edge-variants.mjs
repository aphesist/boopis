/* L-scroll-7's three edge treatments, one configuration on the chat, Settings and the Store, so they can be priced side by side
   without touching src/ (what each draws: docs/refactor/questions/scroll-edge/README.md). */
export const EDGE = { h: 28, blur: [1, 1.5, 2, 3], tint: 50 };

const css = (kind) => {
  const { h, blur, tint } = EDGE;
  const base = `
.ss-view::before, .ss-view::after { display: none !important; }
#hx-settings-page:not(.pe-masked) { -webkit-mask-image: none !important; mask-image: none !important; }
.pe-edges { position: absolute; z-index: 4; pointer-events: none; overflow: hidden; --pe-h: ${h}px; }
.pe-band { position: absolute; left: 0; right: var(--pe-bar, 0px); height: var(--pe-h); }
.pe-band[hidden] { display: none; }
.pe-band.t { top: 0; } .pe-band.b { bottom: var(--pe-foot, 0px); }
.pe-foot { position: absolute; left: 0; right: 0; bottom: 0; height: var(--pe-foot, 0px); background: var(--pe-ground); }`;
  if (kind === 'strip') return base + `
.pe-band.t { background: linear-gradient(var(--pe-ground), transparent); }
.pe-band.b { background: linear-gradient(transparent, var(--pe-ground)); }`;
  if (kind === 'blur') {
    /* nested from the edge: band n spans (4-n+1)/4 of the height, so the blurs compound toward the edge (about 4 px at it) */
    const layers = blur.map((b, i) => `.pe-band > i:nth-child(${i + 1}) { height: ${(h * (blur.length - i)) / blur.length}px; -webkit-backdrop-filter: blur(${b}px); backdrop-filter: blur(${b}px); }`).join('\n');
    const tintC = `color-mix(in srgb, var(--pe-ground) ${tint}%, transparent)`;
    return base + `
.pe-band > i { position: absolute; left: 0; right: 0; display: block; }
.pe-band.t > i { top: 0; } .pe-band.b > i { bottom: 0; }
${layers}
.pe-band > i.tint { height: 100%; }
.pe-band.t > i.tint { background: linear-gradient(${tintC}, transparent); }
.pe-band.b > i.tint { background: linear-gradient(transparent, ${tintC}); }`;
  }
  /* mask: the fade is on the scroller itself; the chat's bottom fade ends at the composer's top, as the strip's does */
  return base + `
.pe-masked { --pe-t: 0px; --pe-b: 0px;
  -webkit-mask-image: linear-gradient(transparent, #000 var(--pe-t), #000 calc(100% - var(--pe-foot, 0px) - var(--pe-b)), transparent calc(100% - var(--pe-foot, 0px)));
  mask-image: linear-gradient(transparent, #000 var(--pe-t), #000 calc(100% - var(--pe-foot, 0px) - var(--pe-b)), transparent calc(100% - var(--pe-foot, 0px))); }
.pe-masked[data-pe-top] { --pe-t: ${h}px; } .pe-masked[data-pe-bottom] { --pe-b: ${h}px; }`;
};

/* the page script: finds the three scrollers as they appear, lays an overlay over each and keeps its edge flags */
const js = (kind) => `(() => {
  const KIND = ${JSON.stringify(kind)};
  const FOOT = 'calc(var(--ss-comp-h, 68px) + var(--hx-dock-space-to, 0px) + var(--composer-bottom))';
  const TARGETS = [
    { sel: '#hx-view-session .ss-scroll', ground: 'var(--bg-2)', foot: FOOT },
    { sel: '#hx-settings-page', ground: 'var(--sq-bg, var(--bg-pane))' },
    { sel: '#hx-store .k7-dialog__body', ground: 'var(--sq-bg, var(--bg-pane))' }
  ];
  const st = document.createElement('style'); st.id = 'pe-edge-css'; st.textContent = ${JSON.stringify(css(kind))}; document.head.append(st);
  const live = new Map(), pending = new Set(); let frame = 0;
  const ro = new ResizeObserver((es) => { for (const e of es) soon(e.target); });
  function attach(sc, t) {
    const host = sc.parentElement; if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const o = { sc, t, box: null, top: null, bot: null };
    if (KIND === 'mask') { sc.classList.add('pe-masked'); if (t.foot) sc.style.setProperty('--pe-foot', t.foot); }
    else {
      const box = document.createElement('div'); box.className = 'pe-edges'; box.style.setProperty('--pe-ground', t.ground);
      if (t.foot) box.style.setProperty('--pe-foot', t.foot);
      const band = (c) => { const b = document.createElement('div'); b.className = 'pe-band ' + c; b.hidden = true;
        if (KIND === 'blur') b.innerHTML = '<i></i><i></i><i></i><i></i><i class="tint"></i>'; return b; };
      o.top = band('t'); o.bot = band('b'); box.append(o.top, o.bot);
      if (t.foot) { const f = document.createElement('div'); f.className = 'pe-foot'; box.append(f); }
      sc.after(box); o.box = box;
    }
    live.set(sc, o); ro.observe(sc); soon(sc);
  }
  function soon(sc) { pending.add(sc); if (!frame) frame = requestAnimationFrame(flush); }
  function flush() {
    frame = 0;
    const reads = [...pending].filter((sc) => sc.isConnected && live.has(sc)).map((sc) => [live.get(sc), sc.scrollTop, sc.clientHeight, sc.scrollHeight,
      sc.offsetTop, sc.offsetLeft, sc.offsetWidth, sc.offsetHeight, sc.clientWidth]);
    pending.clear();
    for (const [o, top, ch, sh, ot, ol, ow, oh, cw] of reads) {
      const more = [top > 1, top + ch < sh - 1];
      if (KIND === 'mask') { o.sc.toggleAttribute('data-pe-top', more[0]); o.sc.toggleAttribute('data-pe-bottom', more[1]); continue; }
      const s = o.box.style, px = (v) => v + 'px';
      if (s.top !== px(ot)) s.top = px(ot); if (s.left !== px(ol)) s.left = px(ol);
      if (s.width !== px(ow)) s.width = px(ow); if (s.height !== px(oh)) s.height = px(oh);
      if (s.getPropertyValue('--pe-bar') !== px(ow - cw)) s.setProperty('--pe-bar', px(ow - cw));
      if (o.top.hidden === more[0]) o.top.hidden = !more[0];
      if (o.bot.hidden === more[1]) o.bot.hidden = !more[1];
    }
  }
  const scan = () => { for (const t of TARGETS) for (const sc of document.querySelectorAll(t.sel)) if (!live.has(sc)) attach(sc, t);
    for (const [sc, o] of live) if (!sc.isConnected) { o.box && o.box.remove(); live.delete(sc); } else soon(sc); };   /* content changed: scrollHeight may have */
  document.addEventListener('scroll', (e) => { if (live.has(e.target)) soon(e.target); }, { capture: true, passive: true });
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  scan();
  window.__peEdge = { kind: KIND, live };
})();`;

export const EDGE_VARIANTS = Object.fromEntries(['strip', 'mask', 'blur'].map((k) => ['edge-' + k, { js: js(k) }]));
