/* The journey instruments (PLAN.md sections 2, 5, 6), loaded after scenarios.js, before the app. P.mode is the pass: 'timing',
   'sample' (mover boxes per frame and the audits, which perturb timing, so a run of its own) or 'strip' (marks for strips). */
(() => {
  const P = window.__perf;
  if (!P || P.J) return;
  const J = (P.J = {});
  P.snap = window.__perfSnap;
  const nowMs = () => performance.now();
  const raf0 = P.raf0, sleep = P.sleep;
  P.mode = 'timing';

  /* ---- long tasks where the engine reports them (Chromium); WebKitGTK gets the busy probe's gaps in its own run ---- */
  J.long = []; J.longOk = false;
  try {
    if ((PerformanceObserver.supportedEntryTypes || []).includes('longtask')) {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) J.long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
      J.longOk = true;
    }
  } catch { /* not supported: unknown, never zero */ }
  const longIn = (t0, t1) => {
    if (!J.longOk) return null;
    const l = J.long.filter(([t]) => t >= t0 && t <= t1);
    return { count: l.length, max: +Math.max(0, ...l.map((x) => x[1])).toFixed(1) };
  };

  /* ---- J1: the boot, recorded from the first frame until a second after the app is interactive ---- */
  const boot = (J.boot = { ts: [], ready: 0, done: false });
  const bootLoop = (t) => {
    boot.ts.push(t);
    const app = document.getElementById('hx-app');
    if (!boot.ready && window.__hx && app && !app.classList.contains('is-booting')) boot.ready = nowMs();
    if (boot.ready && t - boot.ready > 1000) { boot.done = true; return; }
    if (t < 30000) raf0(bootLoop);
  };
  raf0(bootLoop);

  const TURNS = '.bt-room:not([hidden]) .bt-log > [data-hx-turn]:not([data-leaving])';
  const turns = () => [...document.querySelectorAll(TURNS)].filter((e) => e.getBoundingClientRect().height > 0);
  const came = (n) => (seg) => turns().filter((e) => !seg.had.has(e))[n] || null;
  const AGAIN = new Set(['status']);
  J.MOVERS = {
    lastMsg: (seg) => [...seg.had].at(-1) || null, sent: came(0), reply: came(1), reply2: came(2), status: '.bt-room:not([hidden]) .bt-log > .k7-status',
    pill: '.k7-chrome__centre', col: '.bt-col', ssCol: '.ss-col', composer: '.bt-composer-zone', ssComposer: '.ss-composer',
    dock: '.k7-dock', right: '.hx-right', notice: '#hx-notify .k7-notify', side: '#hx-side', rail: '#hx-rail',
    dialog: 'dialog[open] .k7-dialog, dialog[open].hx-newbot', listS: '#hx-list-session', listB: '#hx-list-bots',
    viewS: '#hx-view-session', viewB: '#hx-view-bots', segThumb: '#hx-seg .k7-seg__thumb', palette: '.k7-cpal',
    menu: '.k7-menu[data-floating], .k7-menu.is-in', tip: '.k7-tip', pop: '.k7-pop', page: '#hx-settings-page',
    setup: '.hx-first-run .k7-setup, .hx-first-run'
  };
  const desc = J.desc = (e) => !e ? '?' : e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') +
    (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const resolve = (sel, seg) => { if (typeof sel === 'function') return sel(seg); for (const e of document.querySelectorAll(sel)) { const r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return e; } return null; };
  const opOf = (e) => { let o = 1; for (let n = e; n && n.nodeType === 1; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o; };
  /* L-code-36: a mover under an opaque top layer (a fixed or absolute child of body) that covers its whole box is hidden: j12's
     first-run page over the booting app. Not hit testing: that page is inert, and hit tests skip inert and pointer-events:none */
  const inBox = (o, r, m) => o.left <= r.left + m && o.top <= r.top + m && o.right >= r.right - m && o.bottom >= r.bottom - m;
  /* the background colour's alpha; a colour it cannot read is transparent (fail closed) */
  const alphaOf = (c) => {
    if (/^rgb\(\s*[\d.]+,\s*[\d.]+,\s*[\d.]+\s*\)$/.test(c)) return 1;
    const m = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(c) || /^rgba?\([\d.\s]+\/\s*([\d.]+)(%?)\s*\)$/.exec(c);
    return m ? +m[1] / (m[2] ? 100 : 1) : 0;
  };
  const clipped = (cs) => cs.clipPath !== 'none' || (cs.maskImage || cs.webkitMaskImage || 'none') !== 'none';
  const flat = (t) => t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)';
  /* nothing between the layer and its painter changes how it paints: no filter, blend, clip, mask, transform or hidden backface */
  const plain = (cs) => cs.filter === 'none' && (cs.backdropFilter || cs.webkitBackdropFilter || 'none') === 'none' && cs.mixBlendMode === 'normal' &&
    !clipped(cs) && (cs.clip || 'auto') === 'auto' && flat(cs.transform) && [cs.translate, cs.rotate, cs.scale].every((v) => !v || v === 'none') &&
    cs.backfaceVisibility !== 'hidden' && +cs.opacity >= 0.99 && cs.visibility === 'visible';
  /* paints whole and opaque: a background colour of alpha 1 (an image over a translucent colour does not count) painted to the border box */
  const solid = (cs) => alphaOf(cs.backgroundColor) >= 0.999 && cs.backgroundClip === 'border-box' && plain(cs);
  /* the largest corner radius; a percentage is taken as fully rounded (fail closed) */
  const radiusOf = (cs) => Math.max(...['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map((k) => {
    const v = cs['border' + k + 'Radius'] || '0px';
    return v.includes('%') ? Infinity : Math.max(0, ...v.split(/\s+/).map((x) => parseFloat(x) || 0));
  }));
  const gridish = (el) => !!el && !!el.parentElement && /flex|grid/.test(getComputedStyle(el.parentElement).display);
  const stacks = (cs, el) => cs.position === 'fixed' || cs.position === 'sticky' || (cs.zIndex !== 'auto' && (cs.position !== 'static' || gridish(el))) ||
    +cs.opacity < 1 || !flat(cs.transform) || cs.filter !== 'none' || cs.isolation === 'isolate' || cs.mixBlendMode !== 'normal' || clipped(cs) ||
    /transform|opacity|filter/.test(cs.willChange) || /paint|layout|strict|content/.test(cs.contain) || (cs.backdropFilter || 'none') !== 'none';
  const zOf = (cs) => (cs.zIndex === 'auto' ? 0 : +cs.zIndex);
  const topOf = (e) => { try { return !!e.closest(':modal, :popover-open'); } catch { return false; } };
  let layers = null;   /* this frame's opaque top layers, read once for every mover */
  const readLayers = () => {
    const out = [], bcs = getComputedStyle(document.body), hcs = getComputedStyle(document.documentElement);
    if (+bcs.opacity * +hcs.opacity < 0.99) return out;
    for (const l of document.body.children) {
      const cs = getComputedStyle(l);
      if ((cs.position !== 'fixed' && cs.position !== 'absolute') || cs.display === 'none' || !plain(cs)) continue;
      /* overflow or paint containment clips the children to the layer's box; content-visibility other than visible skips them */
      const lr = l.getBoundingClientRect(), clips = cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || /paint|content|strict/.test(cs.contain);
      const kids = (cs.contentVisibility || 'visible') === 'visible' ? [...l.children] : [];
      /* the painter is the layer or one of its children (the first-run page paints in its .k7-setup) */
      for (const p of [l, ...kids]) {
        const pcs = p === l ? cs : getComputedStyle(p);
        if (!solid(pcs)) continue;
        const z = stacks(cs, l) ? zOf(cs) : p !== l && stacks(pcs, p) ? zOf(pcs) : 0;
        out.push({ l, p, box: p.getBoundingClientRect(), rad: radiusOf(pcs), clip: clips ? lr : null, clipRad: radiusOf(cs), z, top: topOf(l) });
      }
    }
    return out;
  };
  /* above the mover: by the z-index of the outermost stacking context on the mover's path under body, then by tree order */
  const covered = (e, r) => {
    if (!layers) layers = readLayers();
    if (!layers.length || topOf(e)) return false;
    /* a mover whose walk never reaches body (in a shadow root) is never covered */
    let mtop = null, zb = 0;
    for (let n = e; n && n.parentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (stacks(cs, n)) zb = zOf(cs);
      if (n.parentElement === document.body) { mtop = n; break; }
    }
    if (!mtop) return false;
    for (const c of layers) {
      if (c.l === mtop || !inBox(c.box, r, 0.5 - c.rad) || (c.clip && !inBox(c.clip, r, 0.5 - c.clipRad))) continue;
      const after = !!(mtop.compareDocumentPosition(c.l) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (c.top || c.z > zb || (c.z === zb && after)) return true;
    }
    return false;
  };
  const sampleOf = (e) => {
    if (!e || !e.isConnected) return null;
    const r = e.getBoundingClientRect();
    if ((r.width === 0 && r.height === 0) || getComputedStyle(e).visibility === 'hidden') return null;
    const outside = r.right < 1 || r.bottom < 1 || r.left > innerWidth - 1 || r.top > innerHeight - 1;
    return [r.left, r.top, r.width, r.height, opOf(e), outside || covered(e, r) ? 1 : 0];
  };
  J.segs = []; let cur = null, sampling = false;
  const anims = new Map();
  const OK_PROPS = /^(transform|opacity|translate|scale|rotate|filter)$/, DISCRETE = /^(visibility|display|content-visibility|overlay)$/;
  const propsOf = (a) => {
    if (a.transitionProperty) return [a.transitionProperty];
    const s = new Set(), e = a.effect;
    if (e && e.getKeyframes) for (const k of e.getKeyframes()) for (const p of Object.keys(k)) if (!/^(offset|computedOffset|easing|composite)$/.test(p)) s.add(p);
    return [...s];
  };
  const audit = () => {
    for (const a of document.getAnimations()) {
      const tg = a.effect && a.effect.target;
      const kind = a.transitionProperty ? 'transition' : a.animationName ? 'css-animation ' + a.animationName : 'waapi';
      for (const p of propsOf(a)) {
        const key = desc(tg) + '|' + kind + '|' + p;
        let v = anims.get(key);
        if (!v) {
          const r = tg && tg.getBoundingClientRect ? tg.getBoundingClientRect() : { width: 0, height: 0 };
          v = { el: desc(tg), kind, prop: p, ok: OK_PROPS.test(p.replace(/^-webkit-/, '')), discrete: DISCRETE.test(p), frames: 0, px: Math.round(r.width * r.height) };
          anims.set(key, v);
        }
        v.frames++;
      }
    }
  };
  const take = () => {
    if (!cur) return;
    layers = null;
    for (const m of cur.movers) { if (!cur.el[m] || (AGAIN.has(m) && !cur.el[m].isConnected)) cur.el[m] = resolve(J.MOVERS[m], cur); cur.s[m].push(sampleOf(cur.el[m])); }
    cur.t.push(nowMs());
    audit();
  };
  const probeEl = document.createElement('div');
  probeEl.style.cssText = 'position:fixed;left:-20px;top:0;width:1px;height:1px;pointer-events:none;contain:strict';
  let flip = 0;
  const painted = new MessageChannel();
  let waiting = false;
  painted.port1.onmessage = () => { waiting = false; if (sampling) take(); };
  const ro = new P.RO0(() => { if (sampling && !waiting) { waiting = true; painted.port2.postMessage(0); } });
  const sampleLoop = () => { if (!sampling) return; probeEl.style.width = (flip ^= 1) ? '2px' : '1px'; raf0(sampleLoop); };

  /* ---- R5: scrollers with a mask or a clip-path ---- */
  const r5 = new Map();
  const scanScrollers = () => {
    for (const e of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(e);
      if (!/(auto|scroll|overlay)/.test(cs.overflowY + cs.overflowX)) continue;
      const mask = cs.maskImage || cs.webkitMaskImage || 'none', clip = cs.clipPath || 'none';
      if (mask === 'none' && clip === 'none') continue;
      const was = r5.get(desc(e)) || {};   /* overflowing or shown at any scan counts */
      const over = e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1;
      r5.set(desc(e), { el: desc(e), mask: mask.slice(0, 90), clip: clip.slice(0, 40), scrolls: !!was.scrolls || over, shown: !!was.shown || e.getBoundingClientRect().width > 0 });
    }
  };

  /* ---- an input, as a segment: positions are compared from the moment just before it ---- */
  J.act = async (label, fn, o = {}) => {
    if (P.mode === 'sample') scanScrollers();
    const seg = { label, t0: nowMs(), epoch: performance.timeOrigin + nowMs(), movers: o.movers || J.cur.movers, el: {}, s: {}, t: [], had: new Set(turns()), strip: !!o.strip, span: o.span };
    layers = null;
    if (P.mode === 'sample') for (const m of seg.movers) { seg.el[m] = resolve(J.MOVERS[m], seg); seg.s[m] = [sampleOf(seg.el[m])]; }
    /* a runner-driven input lands later than the call that asks for it: frames are counted from its resize event */
    if (o.land === 'resize') addEventListener('resize', () => { if (seg.land === undefined) seg.land = seg.t.length; }, { once: true });
    if (o.strip && P.mode === 'strip' && !J.stripped) {
      J.stripped = true; await window.__perfNative('strip', { on: true }); await sleep(250);
      seg.t0 = nowMs(); seg.epoch = performance.timeOrigin + seg.t0;
      P.st0(() => { window.__perfNative('strip', { on: false }); }, (o.span || 0) + 800);
    }
    J.segs.push(seg); cur = seg;
    await fn();
  };

  /* ---- G3: wheel input through the runner (a wheel gesture in Chromium, XTest in WebKitGTK) and scrollTop per frame ---- */
  J.scrollLog = []; J.wins = [];
  P.onFrame = (t) => { if (J.scrollEl) J.scrollLog.push([t, J.scrollEl.scrollTop]); };
  J.wheel = async (el, dir, notches, ms = 40) => {
    const r = el.getBoundingClientRect();
    J.scrollEl = el;
    const w = { t0: nowMs(), dir, from: el.scrollTop };
    await window.__perfNative('wheel', { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(r.height / 2, 300)), dy: dir * 100, steps: notches, ms });
    w.t1 = nowMs(); await sleep(500); w.t2 = nowMs(); w.to = el.scrollTop; J.wins.push(w);
  };
  /* from the first frame that moved to the last: the wait for the first one is the input's latency, not the scroll's smoothness */
  const g3 = () => {
    if (!J.wins.length) return null;
    let frames = 0, changed = 0; const steps = [];
    for (const w of J.wins) {
      const log = J.scrollLog.filter(([t]) => t >= w.t0 && t <= w.t2);
      let first = -1, last = -1;
      for (let i = 1; i < log.length; i++) if (log[i][1] !== log[i - 1][1]) { if (first < 0) first = i; last = i; }
      for (let i = first; first > 0 && i <= last; i++) { frames++; const d = Math.abs(log[i][1] - log[i - 1][1]); if (d > 0) { changed++; steps.push(d); } }
    }
    const s = [...steps].sort((a, b) => a - b), med = s.length ? s[Math.floor(s.length / 2)] : 0, max = s.length ? s[s.length - 1] : 0;
    return { windows: J.wins.length, frames, changed, sharePct: frames ? +(100 * changed / frames).toFixed(1) : null, medianStep: +med.toFixed(1),
      maxStep: +max.toFixed(1), maxOverMedian: med ? +(max / med).toFixed(2) : null, travel: J.wins.map((w) => Math.round(w.to - w.from)) };
  };

  /* ---- per segment, per mover: steps, the largest one-frame jump, snaps and a second burst (snap.js moverStats) ---- */
  const moverStats = (s) => P.snap.moverStats(s);
  const segStats = () => J.segs.map((g) => {
    const out = { label: g.label, frames: g.t.length, movers: {}, land: g.land };
    let first = null;
    for (const m of g.movers) {
      if (!g.s[m]) continue;
      const st = moverStats(g.s[m]);
      if (!st.changed && st.bursts === 0) continue;
      /* frames after the input landed; a resize event left over from the previous step can land late, so never under 1 */
      if (st.first !== null && g.land !== undefined) st.first = Math.max(1, st.first - g.land);
      out.movers[m] = st;
      if (st.first !== null && (first === null || st.first < first)) first = st.first;
    }
    out.firstChange = first;
    return out;
  });

  /* ---- one journey: the scenario is recorded like any other, then its journey data is attached ---- */
  J.run = async (name) => {
    const sc = P.scenarios[name];
    J.cur = { movers: sc.movers || Object.keys(J.MOVERS) };
    J.segs = []; cur = null; J.scrollLog = []; J.wins = []; J.scrollEl = null; J.g4 = null; J.stripped = false; anims.clear(); r5.clear();
    if (sc.boot) { while (!boot.done) await sleep(100); return J.bootStats(); }
    if (!sc.query) await P.reset();   /* a first-run page has no app to reset yet */
    if (sc.setup) await sc.setup();
    if (P.mode === 'sample') { document.body.appendChild(probeEl); ro.observe(probeEl); sampling = true; raf0(sampleLoop); }
    const r = await P.record(sc.run);
    if (P.mode === 'sample') { sampling = false; ro.unobserve(probeEl); probeEl.remove(); scanScrollers(); }
    /* after the recorder has stopped, so the harness requests no frame while it runs (J15's rest window) */
    if (sc.after) await sc.after();
    r.name = name; r.mode = P.mode; r.label = sc.label;
    r.long = longIn(r.t0, r.t0 + r.wallMs);
    r.g3 = g3(); r.g4 = J.g4;
    r.marks = J.segs.map((g) => ({ label: g.label, epoch: Math.round(g.epoch), strip: g.strip, span: g.span }));
    if (P.mode === 'sample') {
      r.segs = segStats();
      r.r1 = [...anims.values()].filter((v) => !v.ok && !v.discrete).sort((a, b) => b.frames - a.frames).slice(0, 40);
      r.r1ok = [...anims.values()].filter((v) => v.ok).length;
      r.r1filter = [...anims.values()].filter((v) => /filter/.test(v.prop)).map((v) => v.el + ' ' + v.px + 'px2');
      r.r5 = [...r5.values()];
    }
    r.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (sc.note) r.note = sc.note;
    return r;
  };
  J.bootStats = () => {
    const d = []; for (let i = 1; i < boot.ts.length; i++) d.push(boot.ts[i] - boot.ts[i - 1]);
    const s = [...d].sort((a, b) => a - b), pct = (p) => s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : 0;
    return {
      name: 'j1', label: P.scenarios.j1.label, mode: P.mode, interactiveMs: Math.round(boot.ready), frames: d.length, p50: pct(0.5), p95: pct(0.95),
      max: +Math.max(0, ...d).toFixed(1), over20: d.filter((x) => x > 20).length, pctOver: +(100 * d.filter((x) => x > 17.7).length / Math.max(1, d.length)).toFixed(1),
      long: longIn(0, boot.ready + 1000), firstFrameMs: Math.round(boot.ts[0] || 0),
      /* the strip spans the boot, from navigation to just after interactive */
      marks: [{ label: 'navigation start', epoch: Math.round(performance.timeOrigin), strip: true, span: Math.round(boot.ready + 400) }]
    };
  };
})();
