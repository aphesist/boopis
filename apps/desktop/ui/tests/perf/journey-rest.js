/* J15's rest pass only: the runner sets window.__perfRestPass before boot. These wraps change how the app's timers and its
   orb worker run, so every other pass goes without them. Loaded after journeys.js; J.rest is what J15 calls. */
(() => {
  const P = window.__perf, J = P && P.J;
  if (!J || !window.__perfRestPass || J.rest) return;
  const nowMs = () => performance.now(), sleep = P.sleep, desc = J.desc;

  /* ---- what the page schedules (the harness uses raf0 and st0, so it is not counted) ---- */
  const src = () => {
    const l = (new Error().stack || '').split('\n').slice(2).find((x) => /https?:\/\//.test(x)) || '';
    const m = l.match(/(https?:\/\/[^\s)]+):(\d+):(\d+)/);
    return m ? m[1].split('/').pop() + ':' + m[2] + ':' + m[3] : '?';
  };
  const cnt = (J.cnt = { on: false, raf: 0, timeout: 0, interval: 0, toWorker: 0, fromWorker: 0, port: 0, by: {} });
  const note = (k, s) => { cnt[k]++; const key = k + ' ' + s; cnt.by[key] = (cnt.by[key] || 0) + 1; };
  const rafW = window.requestAnimationFrame;
  window.requestAnimationFrame = function (cb) { if (cnt.on) note('raf', src()); return rafW.call(window, cb); };
  const sto = window.setTimeout, siv = window.setInterval;
  window.setTimeout = function (fn, ms, ...a) {
    if (typeof fn !== 'function') return sto.call(window, fn, ms, ...a);
    const s = cnt.on ? src() : '(set before)';
    return sto.call(window, function () { if (cnt.on) note('timeout', s); return fn.apply(this, arguments); }, ms, ...a);
  };
  window.setInterval = function (fn, ms, ...a) {
    if (typeof fn !== 'function') return siv.call(window, fn, ms, ...a);
    const s = src() + ' every ' + ms;
    return siv.call(window, function () { if (cnt.on) note('interval', s); return fn.apply(this, arguments); }, ms, ...a);
  };
  /* MessageChannel posts by the page (the harness marks its own ports) */
  const portPost = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function (...a) { if (cnt.on && !this.__perf) note('port', src()); return portPost.apply(this, a); };

  /* ---- the orb worker, the one thing allowed to run at rest (owner, 4 Dec): wrapped so its frames and cost are counted apart ---- */
  const WORKER_PRE = `(() => { const s = { draws: 0, ticks: 0, canvases: 0, cbMs: 0, cbs: 0 }; let last = -1e9, seen = new Set();
    const mark = (c) => { const t = performance.now(); if (t - last > 4) { s.ticks++; seen = new Set(); } last = t;
      if (!seen.has(c)) { seen.add(c); s.canvases++; } s.draws++; };
    const C = self.OffscreenCanvasRenderingContext2D;
    if (C) for (const m of ['clearRect', 'fill', 'fillRect', 'drawImage', 'putImageData', 'stroke']) {
      const f = C.prototype[m]; if (f) C.prototype[m] = function () { mark(this.canvas); return f.apply(this, arguments); }; }
    const time = (cb) => function () { const t = performance.now(); try { return cb.apply(this, arguments); } finally { s.cbMs += performance.now() - t; s.cbs++; } };
    for (const k of ['setTimeout', 'setInterval', 'requestAnimationFrame']) {
      const f = self[k]; if (f) self[k] = (cb, ...a) => f.call(self, typeof cb === 'function' ? time(cb) : cb, ...a); }
    self.addEventListener('message', (e) => { if (e.data && e.data.__perf) { e.stopImmediatePropagation(); self.postMessage({ __perf: { ...s } }); } }); })();`;
  const W0 = window.Worker; J.workers = [];
  if (W0) window.Worker = class extends W0 {
    constructor(url, o) {
      const abs = new URL(url, location.href).href, mod = o && o.type === 'module';
      /* the worker resolves its assets against self.location, which is the blob's: point that base back at the real script */
      const base = `(() => { const U = self.URL, real = ${JSON.stringify(abs)};
        self.URL = class extends U { constructor(u, b) { super(u, b !== undefined && String(b) === self.location.href ? real : b); } }; })();\n`;
      /* static imports, the counters first: a top-level await would let the page's first messages arrive before the worker listens */
      const blob = (t) => URL.createObjectURL(new Blob([t], { type: 'text/javascript' }));
      super(mod ? blob('import ' + JSON.stringify(blob(base + WORKER_PRE)) + ';\nimport ' + JSON.stringify(abs) + ';')
        : blob(base + WORKER_PRE + '\nimportScripts(' + JSON.stringify(abs) + ');'), o);
      this.addEventListener('message', (e) => {
        if (e.data && e.data.__perf) { e.stopImmediatePropagation(); this.perfStats = e.data.__perf; } else if (cnt.on) cnt.fromWorker++;
      });
      J.workers.push(this);
    }
    postMessage(m, t) { if (cnt.on && !(m && m.__perf)) cnt.toWorker++; return super.postMessage(m, t); }
  };
  const workerStats = async () => {
    const w = J.workers[0]; if (!w) return null;
    w.perfStats = null; w.postMessage({ __perf: 1 });
    for (let i = 0; i < 50 && !w.perfStats; i++) await sleep(20);
    return w.perfStats;
  };

  /* ---- G4: counts over a window at rest, with no harness rAF running (J15 calls this after its recording) ---- */
  J.rest = async (ms) => {
    /* busy time: ping-pong gaps over max(1 ms, 3x the median gap). The median reads 0 where the clock is coarse (WebKitGTK), so the
       cut is 1 ms there and lower in Chromium: busy ms/s is for comparing runs of one engine, not engines */
    const gaps = []; let pon = true, plast = 0; const ch = new MessageChannel(); ch.port1.__perf = ch.port2.__perf = true;
    ch.port1.onmessage = () => { if (!pon) return; const t = nowMs(); if (plast) gaps.push(t - plast); plast = t; ch.port2.postMessage(0); };
    const stop = () => {
      pon = false; ch.port1.close();
      const s = [...gaps].sort((a, b) => a - b), med = s[Math.floor(s.length / 2)] || 0, cut = Math.max(1, 3 * med);
      let busy = 0, long = 0; for (const g of gaps) { if (g > cut) busy += g - med; if (g > 50) long++; }
      return { busy, long, med };
    };
    const c0 = await window.__perfNative('cpu'), tc = nowMs();
    await sleep(ms);
    const c1 = await window.__perfNative('cpu'), cs = (nowMs() - tc) / 1000;
    const cpu = c0 && c1 ? Object.fromEntries(Object.keys(c0).map((k) => [k, +((c1[k] - c0[k]) * 1000 / cs).toFixed(1)])) : null;
    const w0 = await workerStats(), t0 = nowMs(); ch.port2.postMessage(0);
    for (const k of ['raf', 'timeout', 'interval', 'toWorker', 'fromWorker', 'port']) cnt[k] = 0;
    cnt.by = {}; cnt.on = true;
    await sleep(ms);
    cnt.on = false;
    const busy = stop(), secs = (nowMs() - t0) / 1000, w1 = await workerStats();
    const per = (k) => (w0 && w1 ? +((w1[k] - w0[k]) / secs).toFixed(1) : null);
    const inf = document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.getTiming().iterations === Infinity)
      .map((a) => desc(a.effect.target) + ' ' + (a.animationName || a.transitionProperty || 'waapi'));
    const orbs = [...document.querySelectorAll('orb-avatar')].filter((o) => { const r = o.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; }).length;
    const hx = window.__hx && window.__hx.orbs;
    /* the drift's own cost: worker frames that drew, canvases repainted and worker script time per second, and the main thread's
       busy time at rest (all of it: compare with orbs-static for the drift's share) */
    const drift = { mode: hx ? hx.mode + (hx.why ? ' (' + hx.why + ')' : '') : '?', workerFramesPerS: per('ticks'), canvasesPerS: per('canvases'),
      drawsPerS: per('draws'), workerMsPerS: per('cbMs'), canvasesPerOrbPerS: w0 && w1 && orbs ? +(per('canvases') / orbs).toFixed(1) : null,
      mainBusyMsPerS: +(busy.busy / secs).toFixed(1), idleGapMs: +busy.med.toFixed(3), mainLong: busy.long };
    J.g4 = { ms, raf: cnt.raf, timeouts: cnt.timeout, intervals: cnt.interval, toWorker: cnt.toWorker, fromWorker: cnt.fromWorker, ports: cnt.port,
      infinite: inf.length, infiniteList: [...new Set(inf)].slice(0, 12), by: Object.entries(cnt.by).sort((a, b) => b[1] - a[1]), orbsInView: orbs, cpu, drift };
  };
})();
