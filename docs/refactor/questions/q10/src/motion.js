// The clips' motion: window.setup(cfg) builds every Web Animation paused; window.stepAnim(T) seeks them all to T seconds and
// window.frame(T) sets the discrete state (aria-checked, for today's ring). cfg: { easing, duration (ms), title, moves: [s] }.
const SHAPES_AT = [0, 1, 2, 10, 5], SEG_AT = [0, 1, 2, 1, 0];
const all = [], discrete = [], dFaces = [];
let probe = null;
const css = (el, p) => getComputedStyle(el).getPropertyValue(p).trim();

window.setup = (cfg) => {
  document.getElementById('ttl').innerHTML = cfg.title;
  const ease = { duration: cfg.duration, easing: cfg.easing, fill: 'forwards' };
  for (const cell of document.querySelectorAll('.cell.moving')) {
    const s = cell.querySelector('.k7-seg'), segs = [...s.querySelectorAll('.k7-seg__item')];
    const on = css(cell, '--text'), dim = css(cell, '--text-dim');
    segs.forEach((it, i) => { it.style.transition = 'none'; it.style.color = i === SEG_AT[0] ? on : dim; });
    // the words' colour keeps the kit's own fade (segmented.css:11: --dur-out 100 ms, ease-out)
    const cd = parseFloat(css(cell, '--dur-out')) || 100;
    cfg.moves.forEach((t, m) => {
      all.push({ t, an: segs[SEG_AT[m]].animate([{ color: on }, { color: dim }], { duration: cd, easing: 'ease-out', fill: 'forwards' }) });
      all.push({ t, an: segs[SEG_AT[m + 1]].animate([{ color: dim }, { color: on }], { duration: cd, easing: 'ease-out', fill: 'forwards' }) });
    });
    const items = [...cell.querySelectorAll('.k7-swatches [role="radio"]')];
    if (cell.matches('.opt-d')) { fades(cell, items, segs, ease, cfg.moves); continue; }
    const tile = cell.matches('.opt-a, .opt-c'), grow = cell.matches('.opt-b, .opt-c'), ring = cell.matches('.opt-today');
    const k = parseFloat(css(cell, '--q10-scale')), pad = parseFloat(css(cell, '--q10-pad'));
    // the shape grid
    const g = cell.querySelector('.k7-swatches');
    const at = (i) => ({ x: items[i].offsetLeft - pad, y: items[i].offsetTop - pad });
    if (tile) {
      const th = document.createElement('i'); th.className = 'q10-thumb';
      th.style.width = th.style.height = items[0].offsetWidth + 2 * pad + 'px';
      const p0 = at(SHAPES_AT[0]); th.style.transform = `translate(${p0.x}px, ${p0.y}px)`; g.prepend(th);
      cfg.moves.forEach((t, m) => { const a = at(SHAPES_AT[m]), b = at(SHAPES_AT[m + 1]); all.push({ t, an: th.animate([{ transform: `translate(${a.x}px, ${a.y}px)` }, { transform: `translate(${b.x}px, ${b.y}px)` }], ease) }); });
    }
    if (grow) {
      items[SHAPES_AT[0]].firstElementChild.style.transform = `scale(${k})`;
      cfg.moves.forEach((t, m) => {
        all.push({ t, an: items[SHAPES_AT[m]].firstElementChild.animate([{ transform: `scale(${k})` }, { transform: 'scale(1)' }], ease) });
        all.push({ t, an: items[SHAPES_AT[m + 1]].firstElementChild.animate([{ transform: 'scale(1)' }, { transform: `scale(${k})` }], ease) });
      });
    }
    if (ring) discrete.push({ items, seq: SHAPES_AT, moves: cfg.moves });
    // the Segmented
    if (tile) {
      const th = document.createElement('i'); th.className = 'q10-thumb'; th.style.height = segs[0].offsetHeight + 'px';
      const put = (i) => ({ transform: `translate(${segs[i].offsetLeft}px, ${segs[i].offsetTop}px)`, width: segs[i].offsetWidth + 'px' });
      Object.assign(th.style, put(SEG_AT[0])); s.prepend(th);
      cfg.moves.forEach((t, m) => all.push({ t, an: th.animate([put(SEG_AT[m]), put(SEG_AT[m + 1])], ease) }));
    }
    if (grow) {
      segs[SEG_AT[0]].style.transform = `scale(${k})`;
      cfg.moves.forEach((t, m) => {
        all.push({ t, an: segs[SEG_AT[m]].animate([{ transform: `scale(${k})` }, { transform: 'scale(1)' }], ease) });
        all.push({ t, an: segs[SEG_AT[m + 1]].animate([{ transform: 'scale(1)' }, { transform: `scale(${k})` }], ease) });
      });
    }
    if (ring) discrete.push({ items: segs, seq: SEG_AT, moves: cfg.moves });
  }
  for (const x of all) x.an.pause();
};

// D: the ring cannot travel between two silhouettes, so it fades out on the old item and in on the new one, on the same curve.
// SVG filters cannot be interpolated: while a move runs the old face takes the "out" filter and the new one the "in" filter, and
// stepAnim sets their ring's flood-opacity from a probe animated on the same curve (clamped to 0..1). The Segmented's ring is a
// box-shadow and is animated directly.
function fades(cell, items, segs, ease, moves) {
  items.forEach((b) => b.setAttribute('aria-checked', 'false'));
  if (!probe) {
    probe = document.createElement('i'); probe.style.cssText = 'position:absolute;opacity:0'; document.body.append(probe);
    moves.forEach((t) => all.push({ t, an: probe.animate([{ opacity: 0 }, { opacity: 1 }], ease) }));
  }
  dFaces.push({ faces: items.map((b) => b.firstElementChild), theme: cell.dataset.theme, moves });
  const off = (v) => v.replace(/(rgba?|oklch|color)\([^)]*\)/g, 'rgba(0, 0, 0, 0)');
  segs.forEach((b, i) => b.setAttribute('aria-checked', String(i === 0)));
  const RON = getComputedStyle(segs[0]).boxShadow, ROFF = off(RON);
  segs.forEach((b, i) => { b.setAttribute('aria-checked', 'false'); b.style.boxShadow = i === SEG_AT[0] ? RON : ROFF; });
  moves.forEach((t, m) => {
    all.push({ t, an: segs[SEG_AT[m]].animate([{ boxShadow: RON }, { boxShadow: ROFF }], ease) });
    all.push({ t, an: segs[SEG_AT[m + 1]].animate([{ boxShadow: ROFF }, { boxShadow: RON }], ease) });
  });
}

window.stepAnim = (T) => {
  for (const x of all) x.an.currentTime = (T - x.t) * 1000;
  if (probe) {
    const v = Math.min(1, Math.max(0, parseFloat(getComputedStyle(probe).opacity)));
    for (const f of document.querySelectorAll('.q10-in')) f.setAttribute('flood-opacity', String(v));
    for (const f of document.querySelectorAll('.q10-out')) f.setAttribute('flood-opacity', String(1 - v));
    for (const d of dFaces) {
      let m = 0; while (m < d.moves.length && T >= d.moves[m]) m++;
      const running = m > 0 && v < 1, cur = SHAPES_AT[m], prev = m > 0 ? SHAPES_AT[m - 1] : -1;
      d.faces.forEach((f, i) => { f.style.filter = i === cur ? `url(#q10-${running ? 'in' : 'ring'}-${d.theme})` : (running && i === prev ? `url(#q10-out-${d.theme})` : 'none'); });
    }
  }
  document.getElementById('clk').textContent = T.toFixed(3) + ' s';
};
window.frame = (T) => {
  for (const d of discrete) {
    let m = 0; while (m < d.moves.length && T >= d.moves[m]) m++;
    d.items.forEach((it, i) => it.setAttribute('aria-checked', String(i === d.seq[m])));
  }
  return { hover: [], active: [] };
};
