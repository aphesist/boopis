/* orb.edges as a differential check (docs/UI-LAB.md, "The bare render"): what the page asks of each in-app orb (its attributes, its
   public calls, its box and visibility), with what orb3 read, is replayed on the bare build running its own frame loop and fit. */

/** an init script for every page: in the app it records, at `?orbbare=1` it replays. Self-contained: it closes over nothing */
export function ORB_RECORDER() {
  const replaying = /[?&]orbbare=1/.test(location.search) && !/[?&]orbrecord=1/.test(location.search);
  /* in the bare page the frame loop's callbacks wait for the replay's ticks; in the app each frame is a tick in the timeline */
  let seq = 0;
  const ticks = [], orbs = [];
  let inFrame = false;
  /* the element's own API a page may call; `_update` too, when the page drives it by hand outside a frame (the reproduction) */
  const API = new Set(['react', 'setShape', 'morphEyes', 'sequence', 'poke', 'spin', 'blink', 'emote', 'sleep', 'wakeUp', 'lookAt', '_syncSlotShape']);
  if (replaying) { window.__orbQ = []; window.requestAnimationFrame = (cb) => { window.__orbQ.push(cb); return window.__orbQ.length; }; }
  else {
    const raf = window.requestAnimationFrame.bind(window);
    let last = null;
    window.requestAnimationFrame = (cb) => raf((ts) => {
      inFrame = true;
      if (ts !== last) {
        last = ts;
        for (const o of orbs) if (o.__vis !== o._visible) { o.__vis = o._visible; o.__intent.push({ k: 'vis', v: !!o._visible, seq: seq++ }); }
        ticks.push({ k: 'tick', ts, t: performance.now(), seq: seq++ });   /* the frame's own time, and the page clock's then */
      }
      try { cb(ts); } finally { inFrame = false; }
    });
  }
  window.__orbTicks = () => ticks;
  const define = customElements.define.bind(customElements);
  customElements.define = function (name, ctor, opts) {
    if (name !== 'orb-avatar') return define(name, ctor, opts);
    const V = {}, patched = new Set(), stack = [];
    const proto = ctor.prototype;
    let rnd = Math.random, now = performance.now.bind(performance);
    let cur = null;   /* the event whose reads are being taken (recording) or given (replaying) */
    let curEl = null, newRnd = null, updates = 0, fitting = 0;   /* the orb whose draws these are (recording its stream) */
    /* the intent replay's streams, one per orb: the orb whose code is running, or the one being made */
    const feed = () => window.__orbFeeds && (curEl ? window.__orbFeeds.get(curEl) : window.__orbNextFeed);
    const ext = (el) => ({ c: el.isConnected, v: el._visible, s: el._sig === null, r: el._rect ? [el._rect.left, el._rect.top, el._rect.width, el._rect.height] : null, slot: el._slot, acc: el._acc });
    const plain = (a) => { try { const s = JSON.stringify(a); return s === undefined ? null : JSON.parse(s); } catch { return null; } };
    const okArg = (a) => a == null || typeof a === 'number' || typeof a === 'string' || typeof a === 'boolean' || (typeof a === 'object' && !(a instanceof Node) && plain(a) !== null);
    /* only the vendor's own reads belong to its event; app code's (the orb runtime's clock) are not replayed */
    const mine = () => cur && cur.r && (replaying || stack[stack.length - 1] === 'vendor');
    const random = () => {
      if (replaying) {
        const f = feed();
        if (f) { if (f.ri < f.rnd.length) return f.rnd[f.ri++]; f.off++; return rnd(); }
        if (!mine()) return rnd();
        if (cur.ri < cur.r.length) return cur.r[cur.ri++]; cur.off = (cur.off || 0) + 1; return rnd();
      }
      if (stack[stack.length - 1] !== 'vendor') return rnd();
      const v = rnd();
      if (cur && cur.r) cur.r.push(v);
      if (curEl && curEl.__rnd) curEl.__rnd.push(v); else if (newRnd) newRnd.push(v);
      return v;
    };
    const clock = () => {
      if (replaying && window.__orbFeeds) return window.__orbT;
      if (!mine()) return now();
      if (replaying) { if (cur.ti < cur.t.length) return cur.t[cur.ti++]; return cur.t.length ? cur.t[cur.t.length - 1] : now(); }
      const v = now(); cur.t.push(v); return v;
    };
    /* a page that sets its own Math.random or performance.now (a seed, a pinned clock) sets what these read, not around them */
    Object.defineProperty(Math, 'random', { configurable: true, get: () => random, set: (f) => { if (f !== random) rnd = f; } });
    Object.defineProperty(performance, 'now', { configurable: true, get: () => clock, set: (f) => { if (f !== clock) now = f; } });
    const asked = (m) => API.has(m) || (m === '_update' && !inFrame);
    /* what the page asks (not the runtime): the intent the bare orb replays */
    const ask = (el, m, args) => {
      const it = { seq, t: now(), c: el.isConnected };
      if (m === 'attributeChangedCallback') Object.assign(it, { k: 'attr', n: args[0], v: args[2] });
      else if (m === 'connectedCallback') { const r = el.getBoundingClientRect(); Object.assign(it, { k: 'conn', x: r.left, y: r.top }); }
      else if (m === 'disconnectedCallback') it.k = 'disc';
      else if (m === '_resized') it.k = 'fit';
      else if (asked(m)) Object.assign(it, { k: 'call', m, a: args.map(plain), bad: args.some((a) => !okArg(a)) });
      if (it.k) { seq++; (el.__intent ||= []).push(it); }
    };
    const event = (m, args) => ({ m, a: args.map(plain), bad: args.some((a) => !okArg(a)), r: [], t: [], pal: [], kids: [] });
    /* a vendor function entered: recorded as an event when its caller is not the vendor itself (the page, the browser, app code) */
    const vendor = (m, f) => function (...args) {
      const top = stack[stack.length - 1];
      if (m === '_update') { updates++; if (fitting) this.__fitDraws = (this.__fitDraws || 0) + 1; }
      if (replaying) {
        if (window.__orbSilent && (m === 'connectedCallback' || m === 'disconnectedCallback')) return;   /* the replay places it */
        const prev = curEl;
        curEl = this;
        try {
          const fd = feed();
          if (m === '_colors' && fd) { const p = fd.pal[fd.pi++]; if (p) { this._pal = { ...p.pal }; this._ink = p.ink; this._colorVer = (this._colorVer || 0) + 1; this._sig = null; } return; }
          if (m === '_colors') { const p = cur && cur.pal[cur.pi++]; if (p) { this._pal = { ...p.pal }; this._ink = p.ink; this._colorVer = (this._colorVer || 0) + 1; this._sig = null; return; } }
          return f.apply(this, args);
        } finally { curEl = prev; }
      }
      const prevEl = curEl;
      curEl = this;
      try {
      if (top === 'vendor') { const r = f.apply(this, args); if (m === '_colors') { if (cur) cur.pal.push({ pal: { ...this._pal }, ink: this._ink }); (this.__pal ||= []).push({ pal: { ...this._pal }, ink: this._ink }); } return r; }
      if (top === undefined) ask(this, m, args);
      const ev = event(m, args);
      ev.x = ext(this);
      const parent = cur;
      (parent && top === 'app' ? parent.kids[parent.kids.length - 1].kids : (this.__log ||= [])).push(ev);
      cur = ev; stack.push('vendor');
      try { const r = f.apply(this, args); if (m === '_colors') { ev.pal.push({ pal: { ...this._pal }, ink: this._ink }); (this.__pal ||= []).push({ pal: { ...this._pal }, ink: this._ink }); } return r; } finally { stack.pop(); cur = parent; }
      } finally { curEl = prevEl; }
    };
    for (const m of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, m);
      if (m === 'constructor' || typeof d.value !== 'function') continue;
      V[m] = d.value;
      proto[m] = vendor(m, d.value);
    }
    /* the class the page gets: its constructor is an event too, and app code that replaces a method (the orb runtime's `_fit`,
       `_update`) is seen through a setter, so a call into it from the vendor is a node whose vendor calls are its children */
    const R = class extends ctor {
      constructor() {
        const ev = replaying ? R.__feed : event('new', []);
        const parent = cur, prevEl = curEl, t = now();
        cur = ev; stack.push('vendor'); curEl = null; newRnd = [];
        let drawn;
        try { super(); } finally { stack.pop(); cur = parent; curEl = prevEl; drawn = newRnd; newRnd = null; }
        if (!replaying) {
          ev.x = { slot: this._slot }; this.__log = [ev];
          this.__rnd = drawn; this.__intent = [{ k: 'new', t, seq: seq++, slot: this._slot }]; this.__vis = undefined; this.__id = orbs.length; orbs.push(this);
        } else if (ev && ev.x) this._slot = ev.x.slot;
      }
    };
    const own = {};
    for (const m of Object.keys(V)) {
      Object.defineProperty(R.prototype, m, {
        configurable: true,
        get() { return own[m] || proto[m]; },
        set(fn) {
          patched.add(m);
          own[m] = replaying ? fn : function (...args) {
            const top = stack[stack.length - 1];
            /* the page reaching a method app code replaced: its intent is the call, not what the replacement made of it */
            if (top === undefined) ask(this, m, args);
            const node = { app: m, kids: [] };
            if (top === 'vendor' && cur) cur.kids.push(node); else (this.__log ||= []).push(node);
            const parentCur = cur;
            if (top !== 'vendor') cur = { kids: [node], r: null };   /* a top-level app call: its vendor calls hang under it */
            stack.push('app');
            const before = updates;
            if (m === '_fit') fitting++;
            try { return fn.apply(this, args); } finally {
              if (m === '_fit') fitting--;
              stack.pop(); cur = parentCur;
              if (m === '_update' && args[0] > 0 && updates === before && top !== 'app') this.__held = (this.__held || 0) + 1;   /* app code skipped a frame of it */
            }
          };
        }
      });
    }
    window.__orbVendor = { V, patched, R, set cur(e) { cur = e; }, get cur() { return cur; } };
    return define(name, R, opts);
  };
  window.__orbMark = (o, i) => { (o.__log ||= []).push({ mark: i }); (o.__intent ||= []).push({ k: 'mark', i, seq: seq++, v: !!o._visible }); };
  window.__orbIntentOf = (o) => ({ intent: o.__intent || [], rnd: o.__rnd || [], pal: o.__pal || [], held: o.__held || 0, fitDraws: o.__fitDraws || 0 });
  /* every orb the page ever made, in order: the bare loop's history is all of theirs; `__id` is an orb's place in it */
  window.__orbAllIntents = () => orbs.map((o) => window.__orbIntentOf(o));
  window.__orbLogOf = (o) => o.__log || [];
  window.__orbPatched = () => (window.__orbVendor ? [...window.__orbVendor.patched] : []);
}

/* the reason an orb that app code held back (the orb runtime: an ambient orb on alternate frames, or held outside the dock) has no exact
   bare render, when its frames match the bare orb3 given the runtime's own calls (docs/UI-LAB.md, "The bare render") */
export const SCHEDULE = 'the orb runtime skipped some of its frames (an ambient orb updates on alternate frames and waits outside the dock), which the bare build\'s own loop does not; its frames match the bare orb3 given the runtime\'s calls';
/* and for an orb out of view at every sampled frame that the runtime repainted after a fit, where orb3 waits for its loop */
export const REPAINT = 'out of view at every sampled frame, and the orb runtime repainted it after a fit, which orb3 leaves to its loop and its loop skips out of view; its frames match the bare orb3 given the runtime\'s calls';
/** whether an orb's difference may be the runtime's doing (not when the page drew it itself), and the reason to list it with */
export const runtimeWhy = (I) => {
  if (I.held) return `${SCHEDULE} (${I.held} frames skipped)`;
  const marks = I.intent.filter((x) => x.k === 'mark');
  return I.fitDraws && marks.length && marks.every((x) => !x.v) && !I.intent.some((x) => x.m === '_update') ? REPAINT : '';
};

/** in the bare page: replays each log on a fresh orb; returns, per log, the canvas hash at each mark and whether the replay was exact
    (every recorded read given, nothing asked beyond it, no argument it could not carry). `want` asks for the alpha of some marks */
export async function ORB_REPLAY([logs, want, patched]) {
  const ov = window.__orbVendor;
  if (!ov) return logs.map(() => ({ hashes: [], exact: false, why: 'the bare build defined no orb' }));
  const { V } = ov;
  const host = document.createElement('div');
  document.body.append(host);
  const fnv = (d) => { let x = 0x811c9dc5; for (let i = 0; i < d.length; i++) x = Math.imul(x ^ d[i], 0x01000193) >>> 0; return x; };
  const out = [];
  for (const [li, log] of logs.entries()) {
    const res = { hashes: [], frames: {}, exact: true, why: '' };
    let el = null;
    const prep = (ev) => { ev.ri = 0; ev.ti = 0; ev.pi = 0; ev.off = 0; };
    const done = (ev) => { if (ev.off || ev.ri < ev.r.length || ev.pi < ev.pal.length) { res.exact = false; res.why ||= `${ev.m}: ${ev.ri} of ${ev.r.length} random draws, ${ev.off} beyond, ${ev.pi} of ${ev.pal.length} colours`; } };
    /* the element is in the page or not as it was in the app (an orb made from markup gets its attributes while in the page) */
    const place = (c) => { if (el.isConnected === c) return; window.__orbSilent = true; try { if (c) host.append(el); else el.remove(); } finally { window.__orbSilent = false; } };
    const setExt = (ev) => { const x = ev.x; if (!x || !el) return; if (x.c !== undefined && ev.m !== 'connectedCallback' && ev.m !== 'disconnectedCallback') place(x.c); el._visible = x.v; if (x.s) el._sig = null; el._rect = x.r ? { left: x.r[0], top: x.r[1], width: x.r[2], height: x.r[3], right: x.r[0] + x.r[2], bottom: x.r[1] + x.r[3] } : el._rect; if (x.slot !== undefined) el._slot = x.slot; if (x.acc !== undefined) el._acc = x.acc; };
    /* a vendor call of the original: its feed, then the app nodes it reached, each replayed as the vendor calls it had */
    const kidsQueue = [];
    const run = (ev) => {
      if (ev.bad) { res.exact = false; res.why ||= ev.m + ': an argument the replay cannot carry'; }
      prep(ev); setExt(ev);
      const before = ov.cur; ov.cur = ev; kidsQueue.push(ev.kids.slice());
      try {
        if (ev.m === 'attributeChangedCallback') { if (ev.a[2] === null) el.removeAttribute(ev.a[0]); else el.setAttribute(ev.a[0], ev.a[2]); }
        else if (ev.m === 'connectedCallback') { place(true); V.connectedCallback.apply(el); }
        else if (ev.m === 'disconnectedCallback') { place(false); V.disconnectedCallback.apply(el); }
        else V[ev.m].apply(el, ev.a);
        /* an app call the vendor did not ask for here (its loop's state differs: a bare page runs one orb at a time) is played at the end
           of the call, where the vendor makes it (`_update(0, now)` closes attributeChangedCallback and _resized) */
        for (let k = kidsQueue[kidsQueue.length - 1]; k.length;) appNode(k.shift());
      } finally { kidsQueue.pop(); done(ev); ov.cur = before; }
    };
    const appNode = (node) => { for (const k of node.kids) run(k); };
    /* in the bare page an app-replaced method is reached from vendor code: play the next recorded app node in its place */
    /* each method as the recording page had it: an app-replaced one plays the next recorded app node, the rest are the vendor's */
    for (const m of Object.keys(V)) {
      const value = patched.includes(m) ? function () { const q = kidsQueue[kidsQueue.length - 1]; const node = q && q.shift(); if (node) appNode(node); } : Object.getPrototypeOf(ov.R.prototype)[m];
      Object.defineProperty(ov.R.prototype, m, { configurable: true, writable: true, value });
    }
    for (const ev of log) {
      if (ev.mark !== undefined) {
        const cv = el && el.shadowRoot && el.shadowRoot.querySelector('canvas');
        const d = cv && cv.width ? cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data : new Uint8ClampedArray(0);
        res.hashes.push(fnv(d));
        if (want && want[li] && want[li].includes(ev.mark)) res.frames[ev.mark] = { w: cv ? cv.width : 0, d: Array.from(d) };
        continue;
      }
      if (ev.app) { appNode(ev); continue; }
      if (ev.m === 'new') { ov.R.__feed = ev; prep(ev); el = document.createElement('orb-avatar'); done(ev); continue; }
      if (!el) { res.exact = false; res.why ||= 'a call before the orb was made'; continue; }
      run(ev);
    }
    if (el) el.remove();
    out.push(res);
  }
  host.remove();
  return out;
}

/** in the bare page: every orb's intent replayed together, as the app's page had them, on fresh orbs that run the bare build's own frame
    loop (at the app's frame times) and fit their own CSS boxes; per orb, the canvas hash at each mark and whether its draws all matched */
export async function ORB_REPLAY_INTENT([logs, ticks, want]) {
  const ov = window.__orbVendor;
  if (!ov) return logs.map(() => ({ hashes: [], exact: false, why: 'the bare build defined no orb' }));
  /* the bare build as it is: no method replaced */
  for (const m of Object.keys(ov.V)) Object.defineProperty(ov.R.prototype, m, { configurable: true, writable: true, value: Object.getPrototypeOf(ov.R.prototype)[m] });
  const fnv = (d) => { let x = 0x811c9dc5; for (let i = 0; i < d.length; i++) x = Math.imul(x ^ d[i], 0x01000193) >>> 0; return x; };
  const res = logs.map(() => ({ hashes: [], frames: {}, exact: true, why: '' }));
  const feeds = logs.map((l) => ({ rnd: l.rnd, ri: 0, off: 0, pal: l.pal, pi: 0 }));
  const items = [];
  logs.forEach((l, j) => { for (const it of l.intent) items.push({ ...it, j }); });
  const first = Math.min(...items.map((x) => x.seq)), last = Math.max(...items.map((x) => x.seq));
  for (const t of ticks) if (t.seq > first && t.seq < last) items.push(t);
  items.sort((a, b) => a.seq - b.seq);
  const els = [], hosts = [];
  window.__orbFeeds = new Map();
  try {
    for (const it of items) {
      if (it.t !== undefined) window.__orbT = it.t;
      if (it.k === 'tick') { const q = window.__orbQ.splice(0); for (const cb of q) cb(it.ts); continue; }
      const j = it.j;
      if (it.k === 'new') {
        window.__orbNextFeed = feeds[j];
        const el = document.createElement('orb-avatar');
        window.__orbNextFeed = null;
        els[j] = el; window.__orbFeeds.set(el, feeds[j]);
        el._slot = it.slot;   /* its place among the page's orbs, which the build's own frame skip reads */
        const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:0;top:0'; document.body.append(host); hosts[j] = host;
        continue;
      }
      const el = els[j];
      if (!el) continue;
      const place = (c) => { if (el.isConnected === c) return; window.__orbSilent = true; try { if (c) hosts[j].append(el); else el.remove(); } finally { window.__orbSilent = false; } };
      if (it.k === 'mark') {
        const cv = el.shadowRoot && el.shadowRoot.querySelector('canvas');
        const d = cv && cv.width ? cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data : new Uint8ClampedArray(0);
        res[j].hashes.push(fnv(d));
        if (want && want[j] && want[j].includes(it.i)) res[j].frames[it.i] = { w: cv ? cv.width : 0, d: Array.from(d) };
        continue;
      }
      if (it.k === 'vis') { el._visible = it.v; if (it.v) el._sig = null; continue; }   /* as the build's own IntersectionObserver does */
      if (it.k === 'conn') { hosts[j].style.left = it.x + 'px'; hosts[j].style.top = it.y + 'px'; place(false); hosts[j].append(el); continue; }
      if (it.k === 'disc') { el.remove(); continue; }
      if (it.k === 'fit') { el._resized(el.getBoundingClientRect().width); continue; }   /* its own box, as its ResizeObserver reads it */
      if (it.c !== undefined) place(it.c);
      if (it.k === 'attr') { if (it.v === null) el.removeAttribute(it.n); else el.setAttribute(it.n, it.v); continue; }
      if (it.k === 'call') { if (it.bad) { res[j].exact = false; res[j].why ||= it.m + ': an argument the replay cannot carry'; } Object.getPrototypeOf(ov.R.prototype)[it.m].apply(el, it.a); }   /* through the build's wrapper, so its draws come from this orb's stream */
    }
  } finally {
    window.__orbFeeds = null;
    for (const el of els) if (el) el.remove();
    for (const h of hosts) if (h) h.remove();
    /* one more frame with no orb left stops the build's loop (it clears its handle), so a next replay starts as a fresh page would */
    for (const cb of window.__orbQ.splice(0)) cb(window.__orbT);
  }
  feeds.forEach((f, j) => { if (f.off || f.ri < f.rnd.length || f.pi < f.pal.length) { res[j].exact = false; res[j].why ||= `${f.ri} of ${f.rnd.length} random draws given, ${f.off} asked beyond them, ${f.pi} of ${f.pal.length} colours`; } });
  return res;
}
