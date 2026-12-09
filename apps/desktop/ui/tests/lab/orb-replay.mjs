/* orb.edges as a differential check (docs/UI-LAB.md, "The bare render"): what the page asks of each in-app orb, with what orb3 read, is
   replayed on the bare build fitting its own box, drawing when the runtime drew it; that schedule is checked against its policy. */

/* in the page, before any script: ResizeObserver and IntersectionObserver hold their news (the latest entry per element) for orbs.mjs SETTLED to
   give out. A rendering update can come between any two timers of `runFor`; given out at a step, the news lands at one page time */
export const OBSERVERS = () => {
  const held = new Set();
  const wrap = (Native) => class extends Native {
    constructor(cb, opts) {
      const pending = new Map();
      let self = null;
      super((entries) => { for (const e of entries) pending.set(e.target, e); held.add(self); }, opts);
      self = this;
      this.__pending = pending;
      this.__give = () => { if (!pending.size) return; const list = [...pending.values()]; pending.clear(); cb(list, this); };
    }
    unobserve(t) { this.__pending.delete(t); super.unobserve(t); }
    disconnect() { this.__pending.clear(); super.disconnect(); }
  };
  window.__NativeRO = window.ResizeObserver;
  window.ResizeObserver = wrap(window.ResizeObserver);
  window.IntersectionObserver = wrap(window.IntersectionObserver);
  window.__flushObservers = () => {
    const list = [...held].filter((o) => o.__pending.size);
    held.clear();
    for (const o of list) { try { o.__give(); } catch (e) { reportError(e); } }
    return list.length;
  };
};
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
  /* the policy's terms, as orb-runtime.ts states them (its header and `ambient`, `phaseOf`): the frames counted as it counts them */
  let lastNow = NaN, frameNo = 0;
  const phases = new WeakMap();
  const phaseOf = (o) => { let p = phases.get(o); if (p === undefined) { p = o.closest('#hx-dock') ? 0 : 1; phases.set(o, p); } return p; };
  const energy = (a, w) => { let e = 0; for (let i = 0; a && i < a.length; i++) e += Math.abs(a[i] ?? 0) * w; return e; };
  const ambient = (o, at) => o._sig != null && !o._target && !o._override && !o._customSeq && o._tp >= 1 && o._btp >= 1 && energy(o._jx, 1) + energy(o._jv, 0.02) < 2e-3
    && at - Math.max(o._blinkAt ?? Infinity, o._dblBlinkAt ?? Infinity, o._spinAt ?? Infinity, o._pokeAt ?? Infinity) > 0.5;
  const define = customElements.define.bind(customElements);
  customElements.define = function (name, ctor, opts) {
    if (name !== 'orb-avatar') return define(name, ctor, opts);
    const V = {}, stack = [];
    const proto = ctor.prototype;
    let rnd = Math.random, now = performance.now.bind(performance);
    let curEl = null, newRnd = null;   /* the orb whose draws these are (recording its stream) */
    /* the intent replay's streams, one per orb: the orb whose code is running, or the one being made */
    const feed = () => window.__orbFeeds && (curEl ? window.__orbFeeds.get(curEl) : window.__orbNextFeed);
    const plain = (a) => { try { const s = JSON.stringify(a); return s === undefined ? null : JSON.parse(s); } catch { return null; } };
    const okArg = (a) => a == null || typeof a === 'number' || typeof a === 'string' || typeof a === 'boolean' || (typeof a === 'object' && !(a instanceof Node) && plain(a) !== null);
    /* only orb3's own draws are its stream (app code's, the runtime's, are not); replayed, each orb is given its own */
    const random = () => {
      if (replaying) { const f = feed(); if (f && f.ri < f.rnd.length) return f.rnd[f.ri++]; if (f) f.off++; return rnd(); }
      if (stack[stack.length - 1] !== 'vendor') return rnd();
      const v = rnd();
      if (curEl && curEl.__rnd) curEl.__rnd.push(v); else if (newRnd) newRnd.push(v);
      return v;
    };
    const clock = () => (replaying && window.__orbFeeds ? window.__orbT : now());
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
    /* whether any of the orb's box shows now: in the window and inside every ancestor that clips (what the runtime asks at a fit) */
    const sees = (el) => {
      const r = el.getBoundingClientRect();
      let l = Math.max(r.left, 0), t = Math.max(r.top, 0), rt = Math.min(r.right, innerWidth), b = Math.min(r.bottom, innerHeight);
      for (let a = el.parentElement ?? el.getRootNode().host; a && l < rt && t < b; a = a.parentElement ?? a.getRootNode().host) {
        const cs = getComputedStyle(a);
        if (cs.contentVisibility === 'hidden') return false;
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const c = a.getBoundingClientRect();
        l = Math.max(l, c.left); t = Math.max(t, c.top); rt = Math.min(rt, c.right); b = Math.min(b, c.bottom);
      }
      return l < rt && t < b;
    };
    /* the runtime's schedule (docs/UI-LAB.md, "The schedule"): each time an orb could draw, when it did, and what the policy reads */
    const scheduled = (el, top, [dt, at]) => {
      /* orb3's loop runs in a frame with a step, the runtime's own frame draw has none (a fit's repaint is the fit's slot) */
      const src = top === 'app' ? null : !inFrame ? (top === undefined ? 'page' : null) : dt > 0 ? 'loop' : 'view';
      if (!src) return null;
      const slot = { k: 'slot', seq: seq++, t: now(), src, tick: inFrame ? ticks.length - 1 : -1, draws: [], vis: el._visible !== false };
      if (dt > 0) {
        if (at !== lastNow) { lastNow = at; frameNo++; }
        Object.assign(slot, { dt, f: frameNo, ph: phaseOf(el), amb: ambient(el, at), hold: now() < (window.__orbHoldUntil || 0), q2: window.OrbAvatar?.qualityLevel === 2 });
      }
      (el.__intent ||= []).push(slot);
      return slot;
    };
    /* an orb3 function entered: what the page asked when its caller is not orb3 or app code; the colours it resolved */
    const vendor = (m, f) => function (...args) {
      const top = stack[stack.length - 1];
      if (m === '_update' && !replaying && this.__inSlot) this.__inSlot.draws.push([args[0], args[1]]);
      if (replaying && window.__orbSilent && (m === 'connectedCallback' || m === 'disconnectedCallback')) return;   /* the replay places it */
      const prevEl = curEl;
      curEl = this;
      try {
        if (replaying) {
          const fd = feed();
          if (m === '_colors' && fd) { const p = fd.pal[fd.pi++]; if (p) { this._pal = { ...p.pal }; this._ink = p.ink; this._colorVer = (this._colorVer || 0) + 1; this._sig = null; } return; }
          return f.apply(this, args);
        }
        if (top === undefined) ask(this, m, args);
        stack.push('vendor');
        try { const r = f.apply(this, args); if (m === '_colors') (this.__pal ||= []).push({ pal: { ...this._pal }, ink: this._ink }); return r; } finally { stack.pop(); }
      } finally { curEl = prevEl; }
    };
    for (const m of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, m);
      if (m === 'constructor' || typeof d.value !== 'function') continue;
      V[m] = d.value;
      proto[m] = vendor(m, d.value);
    }
    /* the class the page gets: its constructor's draws are the orb's first, and app code that replaces a method (the orb runtime's
       `_fit`, `_update`) is seen through a setter, where its schedule is recorded */
    const R = class extends ctor {
      constructor() {
        const prevEl = curEl, t = now();
        stack.push('vendor'); curEl = null; newRnd = [];
        let drawn;
        try { super(); } finally { stack.pop(); curEl = prevEl; drawn = newRnd; newRnd = null; }
        if (!replaying) { this.__rnd = drawn; this.__intent = [{ k: 'new', t, seq: seq++, slot: this._slot }]; this.__vis = undefined; this.__id = orbs.length; orbs.push(this); }
      }
    };
    const own = {};
    for (const m of Object.keys(V)) {
      Object.defineProperty(R.prototype, m, {
        configurable: true,
        get() { return own[m] || proto[m]; },
        set(fn) {
          own[m] = replaying ? fn : function (...args) {
            const top = stack[stack.length - 1];
            /* the page reaching a method app code replaced: its intent is the call, not what the replacement made of it */
            if (top === undefined && m !== '_update') ask(this, m, args);
            const slot = m === '_update' ? scheduled(this, top, args) : m === '_fit' ? { k: 'slot', src: 'fit', tick: -1, draws: [], vis: this._visible !== false, shown: this._visible === false ? sees(this) : true, cw: this._cw } : null;
            const outer = this.__inSlot;
            if (slot) this.__inSlot = slot;
            stack.push('app');
            try { return fn.apply(this, args); } finally {
              if (slot) this.__inSlot = outer;
              /* a fit that resized the canvas: whether the runtime repainted it, and whether it was in view */
              if (m === '_fit' && ((this._cw !== slot.cw && this._cw > 0 && this.isConnected) || slot.draws.length)) { delete slot.cw; (this.__intent ||= []).push(Object.assign(slot, { seq: seq++, t: now() })); }
              stack.pop();
            }
          };
        }
      });
    }
    window.__orbVendor = { V, R };
    return define(name, R, opts);
  };
  window.__orbMark = (o, i) => { (o.__intent ||= []).push({ k: 'mark', i, seq: seq++, v: !!o._visible }); };
  window.__orbIntentOf = (o) => ({ intent: o.__intent || [], rnd: o.__rnd || [], pal: o.__pal || [] });
  /* every orb the page ever made, in order: the bare loop's history is all of theirs; `__id` is an orb's place in it */
  window.__orbAllIntents = () => orbs.map((o) => window.__orbIntentOf(o));
}

/** the runtime's schedule against its stated policy, per orb, what broke it frame by frame (docs/UI-LAB.md, "The schedule": the rules
    and the orb-runtime.ts lines they come from) */
export function schedulePolicy(intent) {
  const out = [], perTick = new Map();
  let owed = 0, waiting = false;
  for (const s of intent) {
    if (s.k !== 'slot') continue;
    const n = s.draws.length, at = s.tick >= 0 ? `frame ${s.tick + 1}` : `call ${s.seq}`;
    if (s.tick >= 0 && n) perTick.set(s.tick, (perTick.get(s.tick) || 0) + 1);
    if (s.dt > 0) {
      let skip = false;
      if (s.ph === 1 && s.hold && s.amb) skip = true;
      else if (!s.q2 && ((s.f + s.ph) & 1) === 1 && s.amb) skip = true;
      if (skip) {
        owed += s.dt;
        if (n) out.push(`${at}: ${s.hold ? 'drew while the dock held it' : 'an ambient orb drew on the frame its group skips'}`);
        continue;
      }
      const want = owed ? Math.min(0.08, s.dt + owed) : s.dt;
      owed = 0;
      if (!n) out.push(`${at}: ${s.amb ? 'an ambient orb skipped its group\'s frame' : 'held back while not ambient'}`);
      else if (n > 1) out.push(`${at}: drew ${n} times in one frame`);
      else if (s.draws[0][0] !== want) out.push(`${at}: given ${s.draws[0][0]} s, not ${want} s`);
    } else if (s.src === 'fit') {
      /* orb2 says out of view: the fit repaints only if the orb shows now (its observer reports after paint) */
      if (!s.vis && !s.shown && n) out.push(`${at}: repainted out of view`);
      if (!s.vis && s.shown && !n) out.push(`${at}: not repainted although it shows`);
      if (!s.vis && !s.shown) waiting = true;
      if (n > 1) out.push(`${at}: repainted ${n} times`);
    } else if (s.src === 'view') {
      if (!waiting && n) out.push(`${at}: drawn on coming into view with no resize out of view before`);
      if (n) waiting = false;
    }
  }
  for (const [t, n] of perTick) if (n > 1) out.push(`frame ${t + 1}: drawn by ${n} calls`);
  return [...new Set(out)];
}

/** in the bare page: every orb's intent replayed together, as the app's page had them, on fresh orbs that run the bare build's own frame
    loop (at the app's frame times) and fit their own CSS boxes; per orb, the canvas hash at each mark and whether its draws all matched */
export async function ORB_REPLAY_INTENT([logs, ticks, want]) {
  const ov = window.__orbVendor;
  if (!ov) return logs.map(() => ({ hashes: [], exact: false, why: 'the bare build defined no orb' }));
  /* the bare build as it is: no method replaced, but where the app had a schedule its loop's own updates wait for it (`slot`) */
  const base = Object.getPrototypeOf(ov.R.prototype);
  for (const m of Object.keys(ov.V)) Object.defineProperty(ov.R.prototype, m, { configurable: true, writable: true, value: base[m] });
  const timed = logs.some((l) => l.intent.some((x) => x.k === 'slot'));
  let ticking = false;
  if (timed) Object.defineProperty(ov.R.prototype, '_update', { configurable: true, writable: true, value(dt, at) { if (!(ticking && dt > 0)) return base._update.call(this, dt, at); } });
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
      if (it.k === 'tick') { const q = window.__orbQ.splice(0); ticking = true; try { for (const cb of q) cb(it.ts); } finally { ticking = false; } continue; }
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
      if (it.k === 'slot') { for (const [dt, at] of it.draws) base._update.call(el, dt, at); continue; }   /* when the app's orb drew, drawn by the bare build */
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
