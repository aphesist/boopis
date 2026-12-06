/* orb.edges as a differential check (docs/UI-LAB.md, "The bare render"): every vendored orb3 call an in-app orb receives is recorded,
   with what it read (Math.random, performance.now, its colours, the fields the page wrote), and replayed on the bare build. */

/** an init script for every page: in the app it records, at `?orbbare=1` it replays. Self-contained: it closes over nothing */
export function ORB_RECORDER() {
  const replaying = /[?&]orbbare=1/.test(location.search) && !/[?&]orbrecord=1/.test(location.search);
  if (replaying) window.requestAnimationFrame = () => 1;   /* the bare build's own loop never runs: the replay is its only clock */
  const define = customElements.define.bind(customElements);
  customElements.define = function (name, ctor, opts) {
    if (name !== 'orb-avatar') return define(name, ctor, opts);
    const V = {}, patched = new Set(), stack = [];
    const proto = ctor.prototype;
    let rnd = Math.random, now = performance.now.bind(performance);
    let cur = null;   /* the event whose reads are being taken (recording) or given (replaying) */
    const ext = (el) => ({ c: el.isConnected, v: el._visible, s: el._sig === null, r: el._rect ? [el._rect.left, el._rect.top, el._rect.width, el._rect.height] : null, slot: el._slot, acc: el._acc });
    const plain = (a) => { try { const s = JSON.stringify(a); return s === undefined ? null : JSON.parse(s); } catch { return null; } };
    const okArg = (a) => a == null || typeof a === 'number' || typeof a === 'string' || typeof a === 'boolean' || (typeof a === 'object' && !(a instanceof Node) && plain(a) !== null);
    /* only the vendor's own reads belong to its event; app code's (the orb runtime's clock) are not replayed */
    const mine = () => cur && cur.r && (replaying || stack[stack.length - 1] === 'vendor');
    const random = () => {
      if (!mine()) return rnd();
      if (replaying) { if (cur.ri < cur.r.length) return cur.r[cur.ri++]; cur.off = (cur.off || 0) + 1; return rnd(); }
      const v = rnd(); cur.r.push(v); return v;
    };
    const clock = () => {
      if (!mine()) return now();
      if (replaying) { if (cur.ti < cur.t.length) return cur.t[cur.ti++]; return cur.t.length ? cur.t[cur.t.length - 1] : now(); }
      const v = now(); cur.t.push(v); return v;
    };
    /* a page that sets its own Math.random or performance.now (a seed, a pinned clock) sets what these read, not around them */
    Object.defineProperty(Math, 'random', { configurable: true, get: () => random, set: (f) => { if (f !== random) rnd = f; } });
    Object.defineProperty(performance, 'now', { configurable: true, get: () => clock, set: (f) => { if (f !== clock) now = f; } });
    const event = (m, args) => ({ m, a: args.map(plain), bad: args.some((a) => !okArg(a)), r: [], t: [], pal: [], kids: [] });
    /* a vendor function entered: recorded as an event when its caller is not the vendor itself (the page, the browser, app code) */
    const vendor = (m, f) => function (...args) {
      const top = stack[stack.length - 1];
      if (replaying) {
        if (window.__orbSilent && (m === 'connectedCallback' || m === 'disconnectedCallback')) return;   /* the replay places it */
        if (m === '_colors') { const p = cur && cur.pal[cur.pi++]; if (p) { this._pal = { ...p.pal }; this._ink = p.ink; this._colorVer = (this._colorVer || 0) + 1; this._sig = null; return; } }
        return f.apply(this, args);
      }
      if (top === 'vendor') { const r = f.apply(this, args); if (m === '_colors' && cur) cur.pal.push({ pal: { ...this._pal }, ink: this._ink }); return r; }
      const ev = event(m, args);
      ev.x = ext(this);
      const parent = cur;
      (parent && top === 'app' ? parent.kids[parent.kids.length - 1].kids : (this.__log ||= [])).push(ev);
      cur = ev; stack.push('vendor');
      try { const r = f.apply(this, args); if (m === '_colors') ev.pal.push({ pal: { ...this._pal }, ink: this._ink }); return r; } finally { stack.pop(); cur = parent; }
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
        const parent = cur;
        cur = ev; stack.push('vendor');
        try { super(); } finally { stack.pop(); cur = parent; }
        if (!replaying) { ev.x = { slot: this._slot }; this.__log = [ev]; } else if (ev && ev.x) this._slot = ev.x.slot;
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
            const node = { app: m, kids: [] };
            if (top === 'vendor' && cur) cur.kids.push(node); else (this.__log ||= []).push(node);
            const parentCur = cur;
            if (top !== 'vendor') cur = { kids: [node], r: null };   /* a top-level app call: its vendor calls hang under it */
            stack.push('app');
            try { return fn.apply(this, args); } finally { stack.pop(); cur = parentCur; }
          };
        }
      });
    }
    window.__orbVendor = { V, patched, R, set cur(e) { cur = e; }, get cur() { return cur; } };
    return define(name, R, opts);
  };
  window.__orbMark = (o, i) => { (o.__log ||= []).push({ mark: i }); };
  window.__orbLogOf = (o) => o.__log || [];
  window.__orbPatched = () => (window.__orbVendor ? [...window.__orbVendor.patched] : []);
}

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
