/* The journey instruments (PLAN.md sections 2, 5, 6), loaded after scenarios.js, before the app. P.mode is the pass: 'timing',
   'sample' (mover boxes per frame and the audits, which perturb timing, so a run of its own) or 'strip' (marks for strips). */
(() => {
  const P = window.__perf;
  if (!P || P.J) return;
  const J = (P.J = {});
  const nowMs = () => performance.now();
  const raf0 = P.raf0, sleep = P.sleep;
  P.mode = 'timing';

  /* ---- G4: what the app schedules (the harness uses raf0 and st0, so it is not counted) ---- */
  const src = () => { const l = (new Error().stack || '').split('\n').slice(2).find((x) => /https?:\/\//.test(x)) || ''; const m = l.match(/(https?:\/\/[^\s)]+):(\d+):(\d+)/); return m ? m[1].split('/').pop() + ':' + m[2] + ':' + m[3] : '?'; };
  const cnt = (J.cnt = { on: false, raf: 0, timeout: 0, interval: 0, posts: 0, by: {} });
  const note = (k, s) => { cnt[k]++; const key = k + ' ' + s; cnt.by[key] = (cnt.by[key] || 0) + 1; };
  const rafW = window.requestAnimationFrame;
  window.requestAnimationFrame = function (cb) { if (cnt.on) note('raf', src()); return rafW.call(window, cb); };
  const sto = window.setTimeout, siv = window.setInterval;
  window.setTimeout = function (fn, ms, ...a) { if (typeof fn !== 'function') return sto.call(window, fn, ms, ...a); const s = cnt.on ? src() : '(set before)'; return sto.call(window, function () { if (cnt.on) note('timeout', s); return fn.apply(this, arguments); }, ms, ...a); };
  window.setInterval = function (fn, ms, ...a) { if (typeof fn !== 'function') return siv.call(window, fn, ms, ...a); const s = src() + ' every ' + ms; return siv.call(window, function () { if (cnt.on) note('interval', s); return fn.apply(this, arguments); }, ms, ...a); };

  /* ---- the orb worker, the one thing allowed to run at rest (owner, 4 Dec): wrapped so its frames and cost are counted apart ---- */
  const WORKER_PRE = `(() => { const s = { draws: 0, ticks: 0, canvases: 0, cbMs: 0, cbs: 0 }; let last = -1e9, seen = new Set();
    const mark = (c) => { const t = performance.now(); if (t - last > 4) { s.ticks++; seen = new Set(); } last = t; if (!seen.has(c)) { seen.add(c); s.canvases++; } s.draws++; };
    const C = self.OffscreenCanvasRenderingContext2D; if (C) for (const m of ['clearRect', 'fill', 'fillRect', 'drawImage', 'putImageData', 'stroke']) { const f = C.prototype[m]; if (f) C.prototype[m] = function () { mark(this.canvas); return f.apply(this, arguments); }; }
    const time = (cb) => function () { const t = performance.now(); try { return cb.apply(this, arguments); } finally { s.cbMs += performance.now() - t; s.cbs++; } };
    for (const k of ['setTimeout', 'setInterval', 'requestAnimationFrame']) { const f = self[k]; if (f) self[k] = (cb, ...a) => f.call(self, typeof cb === 'function' ? time(cb) : cb, ...a); }
    self.addEventListener('message', (e) => { if (e.data && e.data.__perf) { e.stopImmediatePropagation(); self.postMessage({ __perf: { ...s } }); } }); })();`;
  const W0 = window.Worker; J.workers = [];
  if (W0) window.Worker = class extends W0 {
    constructor(url, o) {
      const abs = new URL(url, location.href).href, mod = o && o.type === 'module';
      /* the worker resolves its assets against self.location, which is the blob's: point that base back at the real script */
      const base = `(() => { const U = self.URL, real = ${JSON.stringify(abs)}; self.URL = class extends U { constructor(u, b) { super(u, b !== undefined && String(b) === self.location.href ? real : b); } }; })();\n`;
      /* static imports, the counters first: a top-level await would let the page's first messages arrive before the worker listens */
      const blob = (t) => URL.createObjectURL(new Blob([t], { type: 'text/javascript' }));
      super(mod ? blob('import ' + JSON.stringify(blob(base + WORKER_PRE)) + ';\nimport ' + JSON.stringify(abs) + ';') : blob(base + WORKER_PRE + '\nimportScripts(' + JSON.stringify(abs) + ');'), o);
      this.addEventListener('message', (e) => { if (e.data && e.data.__perf) { e.stopImmediatePropagation(); this.perfStats = e.data.__perf; } });
      J.workers.push(this);
    }
    postMessage(m, t) { if (cnt.on && !(m && m.__perf)) cnt.posts++; return super.postMessage(m, t); }
  };
  const workerStats = async () => { const w = J.workers[0]; if (!w) return null; w.perfStats = null; w.postMessage({ __perf: 1 }); for (let i = 0; i < 50 && !w.perfStats; i++) await sleep(20); return w.perfStats; };

  /* ---- long tasks where the engine reports them (Chromium); WebKitGTK gets the busy probe's gaps in its own run ---- */
  J.long = []; J.longOk = false;
  try { if ((PerformanceObserver.supportedEntryTypes || []).includes('longtask')) { new PerformanceObserver((l) => { for (const e of l.getEntries()) J.long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); J.longOk = true; } } catch { /* not supported */ }
  const longIn = (t0, t1) => { if (!J.longOk) return null; const l = J.long.filter(([t]) => t >= t0 && t <= t1); return { count: l.length, max: +Math.max(0, ...l.map((x) => x[1])).toFixed(1) }; };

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

  /* ---- the movers (G2), sampled after layout each frame: a ResizeObserver on a probe whose size flips in rAF ---- */
  J.MOVERS = {
    pill: '.k7-chrome__centre', col: '.bt-col', ssCol: '.ss-col', composer: '.bt-composer-zone', ssComposer: '.ss-composer',
    dock: '.k7-dock', right: '.hx-right', notice: '#hx-notify .k7-notify', side: '#hx-side', rail: '#hx-rail',
    dialog: 'dialog[open] .k7-dialog, dialog[open].hx-newbot', listS: '#hx-list-session', listB: '#hx-list-bots', viewS: '#hx-view-session', viewB: '#hx-view-bots',
    segThumb: '#hx-seg .k7-seg__thumb', palette: '.k7-cpal', menu: '.k7-menu[data-floating], .k7-menu.is-in', tip: '.k7-tip', pop: '.k7-pop', page: '#hx-settings-page',
    setup: '.hx-first-run .k7-setup, .hx-first-run'
  };
  const desc = (e) => !e ? '?' : e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const resolve = (sel) => { for (const e of document.querySelectorAll(sel)) { const r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return e; } return null; };
  const opOf = (e) => { let o = 1; for (let n = e; n && n.nodeType === 1; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o; };
  const sampleOf = (e) => { if (!e || !e.isConnected) return null; const r = e.getBoundingClientRect(); if (r.width === 0 && r.height === 0) return null; const cs = getComputedStyle(e); if (cs.visibility === 'hidden') return null; return [r.left, r.top, r.width, r.height, opOf(e)]; };
  J.segs = []; let cur = null, sampling = false;
  const anims = new Map();
  const OK_PROPS = /^(transform|opacity|translate|scale|rotate|filter)$/, DISCRETE = /^(visibility|display|content-visibility|overlay)$/;
  const audit = () => {
    for (const a of document.getAnimations()) {
      const e = a.effect, tg = e && e.target;
      let props = [];
      if (a.transitionProperty) props = [a.transitionProperty];
      else if (e && e.getKeyframes) { const s = new Set(); for (const k of e.getKeyframes()) for (const p of Object.keys(k)) if (!/^(offset|computedOffset|easing|composite)$/.test(p)) s.add(p); props = [...s]; }
      for (const p of props) {
        const kind = a.transitionProperty ? 'transition' : a.animationName ? 'css-animation ' + a.animationName : 'waapi';
        const key = desc(tg) + '|' + kind + '|' + p;
        const v = anims.get(key) || { el: desc(tg), kind, prop: p, ok: OK_PROPS.test(p.replace(/^-webkit-/, '')), discrete: DISCRETE.test(p), frames: 0, px: tg && tg.getBoundingClientRect ? Math.round(tg.getBoundingClientRect().width * tg.getBoundingClientRect().height) : 0 };
        v.frames++; anims.set(key, v);
      }
    }
  };
  const take = () => {
    if (!cur) return;
    const t = nowMs();
    for (const m of cur.movers) {
      if (!cur.el[m]) cur.el[m] = resolve(J.MOVERS[m]);
      cur.s[m].push(sampleOf(cur.el[m]));
    }
    cur.t.push(t);
    audit();
  };
  const probeEl = document.createElement('div');
  probeEl.style.cssText = 'position:fixed;left:-20px;top:0;width:1px;height:1px;pointer-events:none;contain:strict';
  let flip = 0;
  const ro = new P.RO0(() => { if (sampling) take(); });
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
      r5.set(desc(e), { el: desc(e), mask: mask.slice(0, 90), clip: clip.slice(0, 40), scrolls: !!was.scrolls || e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1, shown: !!was.shown || e.getBoundingClientRect().width > 0 });
    }
  };

  /* ---- an input, as a segment: positions are compared from the moment just before it ---- */
  J.act = async (label, fn, o = {}) => {
    if (P.mode === 'sample') scanScrollers();
    const seg = { label, t0: nowMs(), epoch: performance.timeOrigin + nowMs(), movers: o.movers || J.cur.movers, el: {}, s: {}, t: [], strip: !!o.strip };
    if (P.mode === 'sample') for (const m of seg.movers) { seg.el[m] = resolve(J.MOVERS[m]); seg.s[m] = [sampleOf(seg.el[m])]; }
    if (o.strip && P.mode === 'strip' && !J.stripped) { J.stripped = true; await window.__perfNative('strip', { on: true }); await sleep(250); seg.t0 = nowMs(); seg.epoch = performance.timeOrigin + seg.t0; P.st0(() => { window.__perfNative('strip', { on: false }); }, o.stripMs || 800); }
    J.segs.push(seg); cur = seg;
    await fn();
  };

  /* ---- G3: wheel input through the runner (Playwright's mouse in Chromium, XTest in WebKitGTK) and scrollTop per frame ---- */
  J.scrollLog = []; J.wins = [];
  P.onFrame = (t) => { if (J.scrollEl) J.scrollLog.push([t, J.scrollEl.scrollTop]); };
  J.wheel = async (el, dir, notches, ms = 40) => {
    const r = el.getBoundingClientRect();
    J.scrollEl = el;
    const w = { t0: nowMs(), dir, from: el.scrollTop };
    await window.__perfNative('wheel', { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(r.height / 2, 300)), dy: dir * 100, steps: notches, ms });
    w.t1 = nowMs(); await sleep(500); w.t2 = nowMs(); w.to = el.scrollTop; J.wins.push(w);
  };
  const g3 = () => {
    if (!J.wins.length) return null;
    let frames = 0, changed = 0; const steps = [];
    for (const w of J.wins) {
      const log = J.scrollLog.filter(([t]) => t >= w.t0 && t <= w.t2);
      let last = -1; for (let i = 1; i < log.length; i++) if (log[i][1] !== log[i - 1][1]) last = i;
      for (let i = 1; i <= last; i++) { frames++; const d = Math.abs(log[i][1] - log[i - 1][1]); if (d > 0) { changed++; steps.push(d); } }
    }
    const s = [...steps].sort((a, b) => a - b), med = s.length ? s[Math.floor(s.length / 2)] : 0, max = s.length ? s[s.length - 1] : 0;
    return { windows: J.wins.length, frames, changed, sharePct: frames ? +(100 * changed / frames).toFixed(1) : null, medianStep: +med.toFixed(1), maxStep: +max.toFixed(1), maxOverMedian: med ? +(max / med).toFixed(2) : null, travel: J.wins.map((w) => Math.round(w.to - w.from)) };
  };

  /* ---- G4: counts over a window at rest ---- */
  J.rest = async (ms) => {
    /* main-thread busy time at rest: ping-pong gaps above the engine's own idle gap (WebKitGTK's idle gap is over the probe's 0.4 ms) */
    const gaps = []; let pon = true, plast = 0; const ch = new MessageChannel();
    ch.port1.onmessage = () => { if (!pon) return; const t = nowMs(); if (plast) gaps.push(t - plast); plast = t; ch.port2.postMessage(0); };
    const probe = { stop: () => { pon = false; ch.port1.close(); const s = [...gaps].sort((a, b) => a - b), med = s[Math.floor(s.length / 2)] || 0, cut = Math.max(1, 3 * med); let busy = 0, long = 0; for (const g of gaps) { if (g > cut) busy += g - med; if (g > 50) long++; } return { busy, long, med }; } };
    const w0 = await workerStats(), t0 = nowMs(); ch.port2.postMessage(0);
    cnt.raf = cnt.timeout = cnt.interval = cnt.posts = 0; cnt.by = {}; cnt.on = true;
    await sleep(ms);
    cnt.on = false;
    const busy = probe.stop(), secs = (nowMs() - t0) / 1000, w1 = await workerStats();
    const per = (k) => (w0 && w1 ? +((w1[k] - w0[k]) / secs).toFixed(1) : null);
    /* the drift's own cost: worker frames that drew, canvases repainted and worker script time per second; page-to-worker posts;
       the main thread's busy time at rest (all of it: compare with orbs-static for the drift's share) */
    const drift = { mode: window.__hx && window.__hx.orbs ? window.__hx.orbs.mode + (window.__hx.orbs.why ? ' (' + window.__hx.orbs.why + ')' : '') : '?', workerFramesPerS: per('ticks'), canvasesPerS: per('canvases'), drawsPerS: per('draws'), workerMsPerS: per('cbMs'), postsToWorker: cnt.posts, mainBusyMsPerS: +(busy.busy / secs).toFixed(1), idleGapMs: +busy.med.toFixed(3), mainLong: busy.long };
    const inf = document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.getTiming().iterations === Infinity).map((a) => desc(a.effect.target) + ' ' + (a.animationName || a.transitionProperty || 'waapi'));
    const orbs = [...document.querySelectorAll('orb-avatar')].filter((o) => { const r = o.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; }).length;
    J.g4 = { ms, raf: cnt.raf, timeouts: cnt.timeout, intervals: cnt.interval, infinite: inf.length, infiniteList: [...new Set(inf)].slice(0, 12), by: Object.entries(cnt.by).sort((a, b) => b[1] - a[1]), orbsInView: orbs, drift };
  };

  /* ---- per segment, per mover: steps, the largest one-frame jump, snaps, and a second burst (a late pop) ---- */
  const same = (a, b, tol) => (a === null) === (b === null) && (a === null || Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]), Math.abs(a[3] - b[3])) <= tol);
  const moverStats = (s) => {
    const a = s[0], z = s[s.length - 1];
    const moved = !same(a, z, 0.5), opA = a ? a[4] : 0, opZ = z ? z[4] : 0, faded = Math.abs(opA - opZ) > 0.02;
    let pos = new Set(), ops = new Set(), jump = 0, first = null, bursts = 0, still = 99, minOp = 1;
    for (let i = 1; i < s.length; i++) {
      const p = s[i - 1], q = s[i];
      const ch = !same(p, q, 0.5) || Math.abs((p ? p[4] : 0) - (q ? q[4] : 0)) > 0.005;
      if (ch && first === null) first = i;
      if (ch) { if (still >= 4) bursts++; still = 0; } else still++;
      if (p && q) { if (Math.max(p[4], q[4]) > 0.05) jump = Math.max(jump, Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]), Math.abs(p[3] - q[3])); }
      else if ((p || q) && (p || q)[4] >= 0.5) jump = Math.max(jump, Math.min((p || q)[2], (p || q)[3]));   /* in or out at half opacity or more in one frame: its smaller side (a pane growing from 0 shows its width) */
      if (q) { minOp = Math.min(minOp, q[4]); if (!same(q, a, 0.5) && !same(q, z, 0.5)) pos.add(q.slice(0, 4).map((v) => Math.round(v * 2)).join(',')); if (q[4] > Math.min(opA, opZ) + 0.01 && q[4] < Math.max(opA, opZ) - 0.01) ops.add(q[4].toFixed(3)); }
    }
    const changed = moved || faded, both = !!(a && z);
    const steps = both && moved ? pos.size : Math.max(pos.size, ops.size);
    const dip = minOp < Math.min(opA || 1, opZ || 1) - 0.1;
    const cls = !changed ? 'still' : steps > 0 ? 'animated' : dip ? 'dipped' : 'snapped';
    return { moved, faded, changed, steps, posSteps: pos.size, opSteps: ops.size, jump: +jump.toFixed(1), first, bursts, snapped: changed && steps === 0, cls, minOp: +minOp.toFixed(2),
      travel: a && z ? Math.round(Math.max(Math.abs(a[0] - z[0]), Math.abs(a[1] - z[1]), Math.abs(a[2] - z[2]), Math.abs(a[3] - z[3]))) : null };
  };
  const segStats = () => J.segs.map((g) => {
    const out = { label: g.label, frames: g.t.length, movers: {} };
    let first = null;
    for (const m of g.movers) { if (!g.s[m]) continue; const st = moverStats(g.s[m]); if (!st.changed && st.bursts === 0) continue; out.movers[m] = st; if (st.first !== null && (first === null || st.first < first)) first = st.first; }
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
    r.name = name; r.mode = P.mode; r.label = sc.label;
    r.long = longIn(r.t0, r.t0 + r.wallMs);
    r.g3 = g3(); r.g4 = J.g4;
    r.marks = J.segs.map((g) => ({ label: g.label, epoch: Math.round(g.epoch), strip: g.strip }));
    if (P.mode === 'sample') { r.segs = segStats(); r.r1 = [...anims.values()].filter((v) => !v.ok && !v.discrete).sort((a, b) => b.frames - a.frames).slice(0, 40); r.r1ok = [...anims.values()].filter((v) => v.ok).length; r.r1filter = [...anims.values()].filter((v) => /filter/.test(v.prop)).map((v) => v.el + ' ' + v.px + 'px2'); r.r5 = [...r5.values()]; }
    r.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (sc.note) r.note = sc.note;
    return r;
  };
  J.bootStats = () => {
    const d = []; for (let i = 1; i < boot.ts.length; i++) d.push(boot.ts[i] - boot.ts[i - 1]);
    const s = [...d].sort((a, b) => a - b), pct = (p) => s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : 0;
    const t1 = boot.ready + 1000;
    return { name: 'j1', label: P.scenarios.j1.label, mode: P.mode, interactiveMs: Math.round(boot.ready), frames: d.length, p50: pct(0.5), p95: pct(0.95), max: +Math.max(0, ...d).toFixed(1), over20: d.filter((x) => x > 20).length, pctOver: +(100 * d.filter((x) => x > 17.7).length / Math.max(1, d.length)).toFixed(1), long: longIn(0, t1), firstFrameMs: Math.round(boot.ts[0] || 0) };
  };
})();
