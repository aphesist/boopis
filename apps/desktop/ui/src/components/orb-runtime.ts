/* How orb2 meets the screen. The element draws on its own canvas and owns one shared requestAnimationFrame loop for every
   orb (it pauses an orb that is off-screen, hidden or `static`, and lowers its own quality when frames run long). One
   thing in it shows: a canvas is cleared by the browser the moment its width is assigned, and orb2 redraws it on the
   NEXT frame of its loop. Its quality ladder (`OrbAvatar.quality`, auto: dpr and frame stride) reassigns the width of every
   orb when it steps, and a resize observed after the loop ran does the same for one orb, so for a frame every orb on the
   screen is painted empty. That is the flicker: on a machine that paints on the CPU (WebKitGTK without DMABUF) the
   ladder steps up and back down every few seconds.
   The fix keeps orb2 as it is and closes the gap: whenever a canvas is resized, the orb draws itself again before the
   browser can paint, in the same task. Nothing about how an orb looks or moves changes. (A still orb, `static`, has it
   worse: orb2's loop never visits it, so when the ladder steps its canvas is emptied and stays empty until something
   touches the orb. The same redraw covers it.) An orb out of view (orb2's `_visible` false) is not redrawn then: it is
   drawn on the first frame any of it is in view, before that frame paints, and orb2's loop takes it from there.

   The second thing is where the cost goes on a machine that paints on the CPU (WebKitGTK started with
   WEBKIT_DISABLE_DMABUF_RENDERER=1 has no GL and no layers). There a frame repaints the BOUNDING BOX of everything that
   changed once more than ten rectangles changed, so 25 small orbs, 14 in the sidebar and 11 in the dock, repaint the
   window between them at 60 Hz: measured, the dock's orbs alone or the sidebar's alone hold 60 fps, both together 20.
   An orb idling in its calm drift does not need 60 updates a second (the drift is a slow sine; at 30 the eye cannot tell),
   so the ambient orbs update on alternate frames, the dock's group on the even ones and the rest on the odd ones: each frame
   repaints one group's box, never the span between them. An orb that is doing something quick (a blink, a poke, an emote,
   a look at the pointer, a face morph, a jelly still swinging, a spin) is never held back, and a held-back orb is given the
   time it missed, so nothing runs slower, only less often.
   While the dock itself is moving (a morph, a page, the row magnifying under the pointer) its whole region repaints every
   frame; the ambient orbs outside it then wait for the dock to settle (`holdOutsideDock`, which expires by itself 120 ms
   after the last call), because a frame that repaints the dock and an orb in the sidebar repaints the window between them.
   orb2 is a pinned vendored build; the members used here are checked by `orb-runtime.test.ts`, and if a future build
   renames them this does nothing (and says so) instead of breaking the orb. */
import { logger } from '../core/log';
import { REST_REACTION } from './orb-pose';

const log = logger('orb-runtime');

interface OrbInternals extends HTMLElement {
  _fit?: () => void;
  _update?: (dt: number, now: number) => void;
  _cw?: number;
  _static?: boolean;
  _visible?: boolean;
  _sig?: unknown;
  _slot?: number;
  _owed?: number;
  _target?: unknown;
  _override?: unknown;
  _customSeq?: unknown;
  _tp?: number;
  _btp?: number;
  _jx?: ArrayLike<number>;
  _jv?: ArrayLike<number>;
  _blinkAt?: number;
  _dblBlinkAt?: number;
  _spinAt?: number;
  _pokeAt?: number;
  _held?: number;
  _ssCv?: { width: number; height: number } | null;
  _ssCtx?: unknown;
  _nextBlink?: number;
  _alive?: boolean;
  _restOn?: boolean;
  _hwT0?: number;
  _lfrom?: unknown;
  _fAmp?: number;
  _vey?: number; _vep?: number; _ver?: number; _vhy?: number; _vhp?: number; _vbr?: number;
  getAttribute(n: string): string | null;
}
type Proto = { _fit?: unknown; _update?: unknown };

let installed = false;
const QUICK_S = 0.5;   /* seconds after a blink, a spin or a poke during which an orb keeps its full rate */

const energy = (a: ArrayLike<number> | undefined, w: number): number => { let e = 0; for (let i = 0; a && i < a.length; i++) e += Math.abs(a[i] ?? 0) * w; return e; };
/** idling in its ambient drift: nothing quick is happening to this orb (every field must be there, or it is not ambient) */
function ambient(o: OrbInternals, now: number): boolean {
  if (o._sig == null || o._target || o._override || o._customSeq) return false;
  if (!(o._tp !== undefined && o._tp >= 1 && o._btp !== undefined && o._btp >= 1)) return false;
  if (!(energy(o._jx, 1) + energy(o._jv, 0.02) < 2e-3)) return false;
  return now - Math.max(o._blinkAt ?? Infinity, o._dblBlinkAt ?? Infinity, o._spinAt ?? Infinity, o._pokeAt ?? Infinity) > QUICK_S;
}
const SPRINGS = ['_vey', '_vep', '_ver', '_vhy', '_vhp', '_vbr'] as const;
const HOME_S = 0.5;
const SPIN_S = 1.1;
const HELD_FRAMES = 12;
export function restsUntil(el: Element, now: number): number {
  const o = el as OrbInternals;
  if (o._visible === false || o._static || !o._cw) return Infinity;
  const posed = o.getAttribute('reaction') === REST_REACTION && o._restOn === true;
  if (!posed && !(o.getAttribute('mode') === 'fixed' && (o._held ?? 0) >= HELD_FRAMES)) return 0;
  if (o._alive !== false || o._lfrom || o._fAmp !== 0) return 0;
  if (o._sig == null || o._target || o._override || o._customSeq || o._tp !== 1 || o._btp !== 1 || energy(o._jx, 1) + energy(o._jv, 1) > 0) return 0;
  if (now - Math.max(o._hwT0 ?? Infinity, o._pokeAt ?? Infinity) < HOME_S || now - (o._spinAt ?? Infinity) < SPIN_S) return 0;
  if (!SPRINGS.every((k) => o[k] === 0)) return 0;
  if (posed) return Infinity;
  return o._dblBlinkAt && o._dblBlinkAt > 0 ? Math.min(o._dblBlinkAt, o._nextBlink ?? 0) : o._nextBlink ?? 0;
}
export function dropScratch(el: Element, now: number): void {
  const o = el as OrbInternals;
  if (!o._ssCv || restsUntil(el, now) !== Infinity) return;
  o._ssCv.width = o._ssCv.height = 0;
  o._ssCv = null; o._ssCtx = null;
}
const phases = new WeakMap<Element, number>();
/** the dock's orbs are one group and every other orb another: each group repaints its own box on its own frames */
const phaseOf = (o: Element): number => { let p = phases.get(o); if (p === undefined) { p = o.closest('#hx-dock') ? 0 : 1; phases.set(o, p); } return p; };
let lastNow = Number.NaN, frame = 0, holdUntil = 0;
const HOLD_MS = 120;
/* when the orbs draw in a worker (components/orb-worker) the policy runs there; the dock's calls are forwarded to it */
let bridge: { hold(): void; release(): void } | null = null;
export function setHoldBridge(b: { hold(): void; release(): void } | null): void { bridge = b; }
/** the dock is animating this frame: ambient orbs outside it wait (called by the dock's frame loop; expires on its own) */
export function holdOutsideDock(): void { if (bridge) bridge.hold(); else holdUntil = performance.now() + HOLD_MS; }
/** the dock has settled: the orbs outside it go on at once */
export function releaseOutsideDock(): void { if (bridge) bridge.release(); else holdUntil = 0; }

const repaint = (o: OrbInternals): void => { try { o._update?.(0, performance.now() / 1000); } catch { /* not drawable yet: the loop draws it */ } };
/* orbs resized out of view, cleared and not drawn: each is drawn on the first frame it is in view, before that frame paints */
const waiting = new Set<OrbInternals>();
let polling = false;
/* orbs in a content-visibility:hidden pane are not polled: this observer wakes them when they show */
let wake: IntersectionObserver | null = null;
const parked = new Set<OrbInternals>();
/* only the page has layout to ask: in the orb worker `document` is a shim, so the test is the window's size */
const onPage = (): boolean => typeof innerWidth === 'number';
function waitForView(o: OrbInternals): void {
  waiting.add(o);
  if (!polling) { polling = true; requestAnimationFrame(drawOnceInView); }
}
/** each frame: an orb orb2 now sees is left to its loop; one in view it has not reported yet, or a still one, is drawn once here
    (a jump scroll lands before orb2's observer reports). The layout scheduler's tick can follow the paint, so this runs in its own rAF */
function drawOnceInView(): void {
  try {
    for (const o of [...waiting]) {
      try {
        if (!o.isConnected || (o._visible && !o._static)) { waiting.delete(o); continue; }
        const v = viewOf(o);
        if (v === 'in') { waiting.delete(o); repaint(o); }
        else if (v === 'parked' && typeof IntersectionObserver === 'function') {
          waiting.delete(o); parked.add(o);
          wake ??= new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { wake?.unobserve(e.target); parked.delete(e.target as unknown as OrbInternals); repaint(e.target as unknown as OrbInternals); } });
          wake.observe(o);
        }
      } catch { waiting.delete(o); }
    }
  } finally {
    polling = waiting.size > 0;
    if (polling) requestAnimationFrame(drawOnceInView);
  }
}
/** a pane is about to show (the shell's landing pass, before its first frame): the orbs in it that wait for their view are drawn now,
    not by the observer, which reports after the first paint. No layout is read. */
export function flushParked(root: Element): void {
  for (const set of [parked, waiting]) for (const o of [...set]) {
    if (!root.contains(o)) continue;
    set.delete(o); wake?.unobserve(o);
    if (o.isConnected) repaint(o);
  }
}
/** whether any of the orb's box shows (inside the window and inside every ancestor that clips: scrolls or hides overflow), or is
    in a pane that skips its contents ('parked') */
function viewOf(o: Element): 'in' | 'out' | 'parked' {
  const r = o.getBoundingClientRect();
  let l = Math.max(r.left, 0), t = Math.max(r.top, 0), rt = Math.min(r.right, innerWidth), b = Math.min(r.bottom, innerHeight);
  for (let a: Element | null = parentOf(o); a && l < rt && t < b; a = parentOf(a)) {
    const cs = getComputedStyle(a);
    if (cs.contentVisibility === 'hidden') return 'parked';
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
    const c = a.getBoundingClientRect();
    l = Math.max(l, c.left); t = Math.max(t, c.top); rt = Math.min(rt, c.right); b = Math.min(b, c.bottom);
  }
  return l < rt && t < b ? 'in' : 'out';
}
const parentOf = (e: Element): Element | null => e.parentElement ?? ((e.getRootNode() as ShadowRoot).host || null);

/** make a resized orb canvas repaint in the same task; returns whether the patch is in place */
export function installOrbRuntime(): boolean {
  if (installed) return true;
  const ctor = customElements.get('orb-avatar');
  const proto = ctor?.prototype as (Proto & Record<string, unknown>) | undefined;
  if (!proto || typeof proto._fit !== 'function' || typeof proto._update !== 'function') {
    log.warn('orb-avatar has no _fit/_update: canvases are left as the library draws them');
    return false;
  }
  const fit = proto._fit as (this: OrbInternals) => void;
  proto._fit = function patchedFit(this: OrbInternals): void {
    const before = this._cw;
    fit.call(this);
    if (this._cw !== before && (this._cw ?? 0) > 0 && this.isConnected) {
      /* orb2's "out of view" lags a paint, so look before deferring; out of view it waits (`drawOnceInView`); a worker has no layout */
      if (this._visible === false && onPage() && viewOf(this) !== 'in') { this._sig = null; waitForView(this); }
      else { waiting.delete(this); repaint(this); }
    }
  };
  const gone = proto['disconnectedCallback'] as ((this: OrbInternals) => void) | undefined;
  proto['disconnectedCallback'] = function disconnected(this: OrbInternals): void {
    waiting.delete(this); parked.delete(this); wake?.unobserve(this);
    gone?.call(this);
  };
  const update = proto._update as (this: OrbInternals, dt: number, now: number) => void;
  proto._update = function patchedUpdate(this: OrbInternals, dt: number, now: number): void {
    if (dt > 0) {
      if (now !== lastNow) { lastNow = now; frame++; }
      const ph = phaseOf(this);
      if (ph === 1 && performance.now() < holdUntil && ambient(this, now)) {
        this._owed = (this._owed ?? 0) + dt;
        return;
      }
      if ((window as unknown as { OrbAvatar?: { qualityLevel?: number } }).OrbAvatar?.qualityLevel === 2) {
        this._slot = ph;                               /* the ladder's own frame skip, by group instead of by orb */
      } else if (((frame + ph) & 1) === 1 && ambient(this, now)) {
        this._owed = (this._owed ?? 0) + dt;
        return;
      }
      if (this._owed) { dt = Math.min(0.08, dt + this._owed); this._owed = 0; }
    }
    const sig = this._sig;
    update.call(this, dt, now);
    this._held = sig && this._sig === sig ? (this._held ?? 0) + 1 : 0;
  };
  installed = true;
  return true;
}
