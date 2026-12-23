/* The page's side of the orb worker (ADR-0025). `setupOrbs()` decides once, before any orb exists: where the engine has
   workers, OffscreenCanvas and `transferControlToOffscreen` (WebKitGTK 2.46 and later, Chromium), and the worker proves it
   can run orb2 and get a 2D context, `<orb-avatar>` is defined here as a thin element that owns the DOM (attributes,
   size, visibility, colours, events) while the worker owns the canvas and the drawing. Anywhere else the vendored
   element is defined as it always was and orb-runtime patches it on the main thread.

   The element keeps orb2's public surface (attributes, `poke`, `blink`, `lookAt`, `emote`...), so no module changes. In
   worker mode the vendored build never runs on the page: `window.OrbAvatar` is a plain object with the static lists the
   worker read from its copy (observed attributes, shapes, eyes, reactions, emotes) and the quality ladder's two members. */
import { on } from '../../core/bus';
import { onReducedChange, reduced } from '../../core/dom';
import { logger } from '../../core/log';
import { installOrbRuntime, setHoldBridge } from '../orb-runtime';
import { definePose } from '../orb-pose';
import { defineStates } from '../orb-states';
import { ORB_CALLS } from './protocol';
import type { FromWorker, OrbStaticData, RectLike, StyleSnap, ToWorker } from './protocol';

const log = logger('orbs');
export type OrbMode = 'worker' | 'main';
export const orbState: { mode: OrbMode; why: string | null; level: number } = { mode: 'main', why: null, level: 0 };

const supported = (): boolean =>
  typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' &&
  typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function';

/** `?orbs=main` forces the main-thread orbs (the perf harness compares the two in one build) */
const forced = (): OrbMode | null => { try { const v = new URLSearchParams(location.search).get('orbs'); return v === 'main' || v === 'worker' ? v : null; } catch { return null; } };

const DE = 3.2 / 2.08;     /* orb3's canvas-to-box ratio (`de` in the build) */
/* orb3's shadow template, as the build writes it: guarded by orb-worker.test.ts, which reads it from the vendored file. orb3 sizes and
   places its canvas itself, snapped to device pixels (`_snap`), so the page's element does that for the canvas it keeps (`snap`) */
export const SHADOW_CSS = `:host{display:inline-block;position:relative;width:64px;aspect-ratio:1;flex:none;vertical-align:middle;line-height:0;-webkit-tap-highlight-color:transparent}canvas{position:absolute;left:0;top:0;pointer-events:none}i,slot{display:none}`;
export const SHADOW_HTML = `<style>${SHADOW_CSS}</style><canvas part="canvas"></canvas><i></i><slot name="shape"></slot><slot></slot>`;

/* ───────── the channel ───────── */
let worker: Worker | null = null;
let queue: ToWorker[] = [], transfer: Transferable[] = [], flushing = false;
function post(m: ToWorker, t?: Transferable): void {
  if (!worker) return;
  queue.push(m); if (t) transfer.push(t);
  if (!flushing) { flushing = true; queueMicrotask(flush); }
}
function flush(): void { flushing = false; if (!worker) return; fill(); if (!queue.length) return; const q = queue, t = transfer; queue = []; transfer = []; worker.postMessage(q, t); }

/* The colours and computed styles a message carries are read as its batch is sent, every read together and never between the page's
   writes: a list that connects a dozen orbs in one task forced a style recalc per orb. */
type Colour = { raw: string; set(v: string): void };
/** `fresh`: the style now; `last`: the cached one, read now if none; `keep`: read now and cached (a recolour) */
type Job = { p: Proxy; colours: Colour[]; style: 'fresh' | 'last' | 'keep' | null; msgs: Array<{ style: StyleSnap }> };
let jobs: Job[] = [];
function later(j: Job): void {
  if (!worker) return;
  jobs.push(j);
  if (!flushing) { flushing = true; queueMicrotask(flush); }
}
const NO_STYLE: StyleSnap = { color: '', particle: '', spark: '' };
function fill(): void {
  if (!jobs.length) return;
  const js = jobs; jobs = [];
  const byProxy = new Map<Proxy, Colour[]>();
  for (const j of js) if (j.colours.length) { const l = byProxy.get(j.p); if (l) l.push(...j.colours); else byProxy.set(j.p, [...j.colours]); }
  /* WebKitGTK answers a stale colour for an element that is not drawn (a closed <dialog>, display:none): such a colour is resolved
     again once the element is drawn (the ResizeObserver above), so a still orb made in a closed dialog keeps its eyes */
  for (const p of byProxy.keys()) if (!p.getClientRects().length) p._blind = true;
  /* one probe per orb, so one colour per orb a round: write every probe, then read them all */
  for (let k = 0; ; k++) {
    const round: Array<[Proxy, Colour]> = [];
    for (const [p, l] of byProxy) { const c = l[k]; if (c) round.push([p, c]); }
    if (!round.length) break;
    for (const [p, c] of round) p.probe(c.raw);
    for (const [p, c] of round) c.set(p.probed() || c.raw);
  }
  const now = new Map<Proxy, StyleSnap>();
  const fresh = (p: Proxy): StyleSnap => { let s = now.get(p); if (!s) { s = p.resolveStyle(); now.set(p, s); } return s; };
  for (const j of js) {
    if (!j.style) continue;
    const st = j.style === 'fresh' ? fresh(j.p) : j.style === 'keep' ? (j.p._style = fresh(j.p)) : (j.p._style ??= fresh(j.p));
    for (const m of j.msgs) m.style = st;
  }
}

const prefersDark = (): boolean => { try { return matchMedia('(prefers-color-scheme: dark)').matches; } catch { return true; } };
const env = (): { dpr: number; reduced: boolean; dark: boolean } => ({ dpr: window.devicePixelRatio || 1, reduced: reduced(), dark: prefersDark() });

/* ───────── the element ───────── */
interface Proxy extends HTMLElement { _id: number; _made: boolean; _vis: boolean; _w: number; _targeted: boolean; _blind: boolean; _style: StyleSnap | null; resolveStyle(): StyleSnap; probe(v: string): void; probed(): string; snap(): void; recolour(): void }
const proxies = new Map<number, Proxy>();
let nextId = 1;
const COLOUR_ATTRS = new Set(['color', 'eye-color']);
const STYLE_ATTRS = new Set(['color', 'eye-color', 'particle-color', 'spark-color']);

let io: IntersectionObserver | null = null, ro: ResizeObserver | null = null;
const byEl = new WeakMap<Element, Proxy>();
function observers(): { io: IntersectionObserver; ro: ResizeObserver } {
  io ??= new IntersectionObserver((es) => { for (const e of es) { const p = byEl.get(e.target); if (p && p._made && e.isIntersecting !== p._vis) { p._vis = e.isIntersecting; post({ t: 'vis', id: p._id, v: p._vis }); } } }, { rootMargin: '120px' });
  ro ??= new ResizeObserver((es) => { for (const e of es) { const p = byEl.get(e.target); if (p && p._made) { p._w = e.contentRect.width; post({ t: 'size', id: p._id, w: p._w }); p.snap(); if (p._blind && p.getClientRects().length) p.recolour(); } } });
  return { io, ro };
}
const rectOf = (el: Element): RectLike => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };

function buildElementClass(observed: string[]): CustomElementConstructor {
  class OrbProxy extends HTMLElement {
    static get observedAttributes(): string[] { return observed; }
    _id = nextId++; _made = false; _vis = true; _w = 0; _targeted = false; _blind = false;
    private _canvas: HTMLCanvasElement; private _probe: HTMLElement;
    constructor() {
      super();
      const sh = this.attachShadow({ mode: 'open' });
      sh.innerHTML = SHADOW_HTML;
      this._canvas = sh.querySelector('canvas') as HTMLCanvasElement;
      this._probe = sh.querySelector('i') as HTMLElement;
    }
    /** colours as the page resolves them: the probe turns `var(--x)` and named colours into rgb(), as orb2's own does */
    resolveStyle(): StyleSnap {
      const cs = getComputedStyle(this);
      return { color: cs.color, particle: cs.getPropertyValue('--orb-particle-color').trim(), spark: cs.getPropertyValue('--orb-spark-color').trim() };
    }
    /** the probe turns a colour into rgb() in this element's context: `probe` writes it, `probed` reads it back (fill() batches them) */
    probe(v: string): void { const p = this._probe; p.style.color = ''; p.style.color = v; }
    probed(): string { return getComputedStyle(this._probe).color; }
    /** the attributes as they are, each colour resolved when the batch is sent */
    private attrsNow(colours: Colour[]): Record<string, string> {
      const a: Record<string, string> = {};
      for (const n of observed) { const v = this.getAttribute(n); if (v === null) continue; a[n] = v; if (COLOUR_ATTRS.has(n)) colours.push({ raw: v, set: (c) => { a[n] = c; } }); }
      return a;
    }
    private _dropT = 0;
    connectedCallback(): void {
      clearTimeout(this._dropT);
      const dock = !!this.closest('#hx-dock');
      byEl.set(this, this as unknown as Proxy); proxies.set(this._id, this as unknown as Proxy);
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
      if (!this._made) {
        this._made = true;
        const off = this._canvas.transferControlToOffscreen(), colours: Colour[] = [];
        const m = { t: 'make' as const, id: this._id, canvas: off, attrs: this.attrsNow(colours), style: NO_STYLE, dock };
        post(m, off); later({ p: this as unknown as Proxy, colours, style: 'fresh', msgs: [m] });
      } else post({ t: 'conn', id: this._id, on: true, dock });
      const o = observers(); o.io.observe(this); o.ro.observe(this);
    }
    disconnectedCallback(): void {
      if (!this._made) return;
      post({ t: 'conn', id: this._id, on: false, dock: false });
      io?.unobserve(this); ro?.unobserve(this);
      /* an orb that stays out of the page is let go in the worker (a bot list rebuilds its orbs); one that comes back later gets a fresh canvas */
      this._dropT = window.setTimeout(() => {
        if (this.isConnected) return;
        post({ t: 'drop', id: this._id }); proxies.delete(this._id);
        const c = document.createElement('canvas'); c.setAttribute('part', 'canvas'); this._canvas.replaceWith(c); this._canvas = c;
        this._made = false; this._id = nextId++;
      }, 3000);
    }
    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
      if (name === 'size') this.style.width = value == null ? '' : /^\d+(\.\d+)?$/.test(value) ? value + 'px' : value;
      if (!this._made) return;
      const m = { t: 'attr' as const, id: this._id, name, value, style: NO_STYLE }, colours: Colour[] = [];
      if (value !== null && COLOUR_ATTRS.has(name)) colours.push({ raw: value, set: (c) => { m.value = c; } });
      post(m); later({ p: this as unknown as Proxy, colours, style: STYLE_ATTRS.has(name) ? 'fresh' : 'last', msgs: [m] });
    }
    _style: StyleSnap | null = null;
    /** re-resolve every colour (the theme changed) */
    recolour(): void {
      if (!this._made) return;
      this._blind = false;
      const colours: Colour[] = [], msgs: Array<{ style: StyleSnap }> = [];
      for (const n of STYLE_ATTRS) {
        const v = this.getAttribute(n); if (v === null) continue;
        const m = { t: 'attr' as const, id: this._id, name: n, value: v, style: NO_STYLE };
        if (COLOUR_ATTRS.has(n)) colours.push({ raw: v, set: (c) => { m.value = c; } });
        post(m); msgs.push(m);
      }
      later({ p: this as unknown as Proxy, colours, style: 'keep', msgs });
    }
    call(m: string, a: unknown[], withRect = false): this {
      if (this._made) post({ t: 'call', id: this._id, m, a, rect: withRect ? rectOf(this) : null });
      return this;
    }
    get reaction(): string { return this.getAttribute('reaction') ?? 'idle'; }
    set reaction(v: string) { this.setAttribute('reaction', v); }
    get shape(): string { return this.getAttribute('shape') ?? 'circle'; }
    set shape(v: string) { this.setAttribute('shape', v); }
    get eyeShape(): string { return this.getAttribute('eye-shape') ?? 'pill'; }
    set eyeShape(v: string) { this.setAttribute('eye-shape', v); }
    get mode(): string { return this.getAttribute('mode') ?? 'drift'; }
    set mode(v: string) { this.setAttribute('mode', v); }
    get asleep(): boolean { return false; }
    react(v: string): this { this.reaction = v; return this; }
    setShape(v: string): this { this.shape = v; return this; }
    lookAt(x?: number, y?: number): this { this._targeted = x != null && y != null; return this.call('lookAt', x == null || y == null ? [] : [x, y], this._targeted); }
    /** the build draws on a canvas the worker owns, so there is no SVG to take here */
    toSVG(): string { return ''; }
    /* the page's view of the internals the harness and orb-runtime read on the main-thread element */
    get _visible(): boolean { return this._vis; }
    get _cw(): number { return this._canvas.width; }
    /** orb3's `_snap` for the page's canvas: as wide as the backing store the worker sizes (the box times DE times the pixel ratio,
        rounded), centred on the box and set on whole device pixels, so its edges do not shimmer (ORBS.md G6) */
    snap(): void {
      const dpr = window.devicePixelRatio || 1, w = this._w;
      if (!w || !this.isConnected) return;
      const e = Math.max(0, Math.round(w * DE * dpr)), r = this.getBoundingClientRect();
      const x = r.left * dpr, y = r.top * dpr, a = w * dpr, st = this._canvas.style;
      st.width = st.height = e / dpr + 'px';
      st.left = (Math.round(x + a / 2 - e / 2) - x) / dpr + 'px';
      st.top = (Math.round(y + a / 2 - e / 2) - y) / dpr + 'px';
    }
  }
  for (const m of ORB_CALLS) {
    if (m in OrbProxy.prototype) continue;
    Object.defineProperty(OrbProxy.prototype, m, { configurable: true, writable: true, value: function (this: { call(m: string, a: unknown[]): unknown }, ...a: unknown[]) { return this.call(m, a); } });
  }
  return OrbProxy as unknown as CustomElementConstructor;
}

/* ───────── first frames ───────── */
const drawnIds = new Set<number>();
const waiters = new Set<() => void>();
/** resolves once every orb under `scope` has its first frame (from the worker, or on this thread its canvas sized and drawn), or
    `ms` after the page's next frame, which gives the orbs their size (false): the shell holds its reveal on it */
export function orbsDrawn(scope: Element | null, ms: number): Promise<boolean> {
  if (!scope) return Promise.resolve(true);
  if (!worker) return mainDrawn(scope, ms);
  return new Promise((ok) => {
    /* a worker's commit reaches the screen up to two page frames after the page hears of it (both engines, measured): wait them out */
    let t = 0, done = false;
    const finish = (v: boolean): void => {
      if (done) return; done = true; clearTimeout(t); waiters.delete(check);
      if (v) requestAnimationFrame(() => requestAnimationFrame(() => ok(true))); else ok(false);
    };
    /* after the frame that sizes them, the orbs drawn at a width (an orb past the row's end is not drawn and is not waited for) */
    let sized = false;
    const check = (): void => {
      if (!sized) return;
      for (const o of scope.querySelectorAll('orb-avatar')) { const p = byEl.get(o); if (p && p._made && p._w > 0 && p._vis && !drawnIds.has(p._id)) return; }
      finish(true);
    };
    requestAnimationFrame(() => setTimeout(() => { if (done) return; sized = true; t = window.setTimeout(() => finish(false), ms); check(); }, 0));
    waiters.add(check); check();
  });
}

/** main-thread orbs (no worker): the vendored element sizes its canvas (`_cw`) and draws in the same task (orb-runtime), so a sized,
    shown orb has a canvas width; waits for that (a fit out of view may defer its draw), then two frames for the paint */
function mainDrawn(scope: Element, ms: number): Promise<boolean> {
  return new Promise((ok) => {
    let until = 0;
    const look = (): void => {
      const all = [...scope.querySelectorAll<HTMLElement>('orb-avatar')].every((o) => !o.offsetWidth || ((o as unknown as { _cw?: number })._cw ?? 0) > 0);
      if (all) { requestAnimationFrame(() => requestAnimationFrame(() => ok(true))); return; }
      if (until && performance.now() > until) { ok(false); return; }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(() => { until = performance.now() + ms; look(); });
  });
}

/* ───────── setup ───────── */
/** load the vendored build on this thread as it always was */
async function loadMain(): Promise<void> {
  await import('../../../vendor/orb-avatar.min.js');
  definePose((window as unknown as { OrbAvatar?: Parameters<typeof definePose>[0] }).OrbAvatar);
  defineStates((window as unknown as { OrbAvatar?: Parameters<typeof defineStates>[0] }).OrbAvatar);
  installOrbRuntime();
}

function startWorker(): Promise<{ w: Worker; statics: OrbStaticData }> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => { w.terminate(); reject(new Error('the orb worker did not answer in 4 s')); }, 4000);
    w.onerror = (e): void => { clearTimeout(timer); w.terminate(); reject(new Error('the orb worker failed to load: ' + (e.message || 'unknown'))); };
    w.onmessage = (e: MessageEvent<FromWorker>): void => {
      if (e.data.t !== 'ready') return;
      clearTimeout(timer);
      if (!e.data.ok) { w.terminate(); reject(new Error(e.data.why)); return; }
      if (!e.data.statics || !Array.isArray(e.data.statics.observedAttributes)) { w.terminate(); reject(new Error('the orb worker sent no static data')); return; }
      resolve({ w, statics: e.data.statics });
    };
    w.postMessage([{ t: 'init', ...env() } satisfies ToWorker]);
  });
}

export async function setupOrbs(): Promise<OrbMode> {
  const want = forced();
  if (want !== 'main' && supported()) {
    try {
      const { w, statics } = await startWorker();
      worker = w;
      w.onmessage = (e: MessageEvent<FromWorker>): void => {
        if (e.data.t === 'quality') orbState.level = e.data.level;
        else if (e.data.t === 'drawn') { drawnIds.add(e.data.id); for (const f of [...waiters]) f(); }
      };
      w.onerror = (e): void => { log.error('the orb worker failed', e.message); };
      customElements.define('orb-avatar', buildElementClass(statics.observedAttributes));
      /* the page's readers (look-picker's shapes, the perf harness's quality) get the worker's lists; the build's own quality ladder
         runs in the worker, and `OrbAvatar.quality` and `.qualityLevel` talk to it */
      const page: Record<string, unknown> = { ...statics };
      Object.defineProperty(page, 'quality', { configurable: true, set(q: 'auto' | 0 | 1 | 2) { post({ t: 'quality', q }); } });
      Object.defineProperty(page, 'qualityLevel', { configurable: true, get: () => orbState.level });
      (window as unknown as { OrbAvatar: unknown }).OrbAvatar = page;
      setHoldBridge({ hold: () => post({ t: 'hold' }), release: () => post({ t: 'release' }) });
      onReducedChange(() => post({ t: 'env', ...env() }));
      const shown = (): void => post({ t: 'shown', v: !document.hidden });
      document.addEventListener('visibilitychange', shown); if (document.hidden) shown();
      addEventListener('resize', () => post({ t: 'env', ...env() }), { passive: true });
      /* orb3 re-snaps its canvas to device pixels on every scroll and resize; the page's elements do it for theirs */
      const snapAll = (): void => { for (const p of proxies.values()) p.snap(); };
      addEventListener('scroll', snapAll, { capture: true, passive: true });
      addEventListener('resize', snapAll, { passive: true });
      on('hx:theme', () => { for (const p of proxies.values()) (p as unknown as { recolour(): void }).recolour(); });
      orbState.mode = 'worker';
      log.info('orbs draw in a worker');
      return 'worker';
    } catch (err) {
      orbState.why = String((err as Error)?.message ?? err);
      if (want === 'worker') log.error('the orb worker was asked for and cannot run', orbState.why);
      else log.info('orbs draw on the main thread: ' + orbState.why);
      worker?.terminate(); worker = null;
    }
  } else orbState.why = want === 'main' ? 'forced by ?orbs=main' : 'this engine has no OffscreenCanvas in workers';
  await loadMain();
  return 'main';
}
