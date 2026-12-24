import { on } from '../core/bus';
import { read, write } from '../core/frame';
import { concavePath, DEFAULT_SMOOTHING, slabPath, squirclePath } from './squircle-path';
import type { Radii } from './squircle-path';

export type SquircleMode = 'clip' | 'frame' | 'surface' | 'slab' | 'concave';
export interface BindOpts { mode?: SquircleMode | undefined }

interface State {
  mode: SquircleMode; w: number; h: number; x: number; y: number;
  r: readonly [number, number, number, number] | null; rk: string; key: string; ringKey: string; on: boolean; focusable: boolean; at: string | null;
  declared: number; exposed: number;
  seen?: boolean;
}
interface Built { key: string; clip: string; edge?: string; outer?: string; inner?: (t: number) => string; ring?: string; t2?: number }
interface Snap { ox: number; oy: number; w: number; h: number; t: number; t2: number; D: number }
export interface SquircleStats { bound: number; cached: number; smoothing: number; frames: number; lastMs: number; maxMs: number; totalMs: number; snaps: number; snapMs: number }

const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]';
const SURFACE = '.k7-pop, .k7-tip';
const LEAF = '.ui-btn, .ui-ib, .ui-seg__thumb, .ui-file';
const SELECTOR = '[data-sq], .ui-btn, .ui-ib, .ui-seg, .ui-seg__thumb, .ui-tab, .ui-row, .ui-option, .ui-request, .ui-file, ' +
  '.ui-slab, .ui-concave, ' + SURFACE + ', .cd-well';
const PATH_CACHE_MAX = 800;

const state = new WeakMap<Element, State>();
const bound = new Set<Element>();
const cache = new Map<string, Built>();
const extra: Array<[string, SquircleMode | undefined]> = [];
const stats = { frames: 0, lastMs: 0, maxMs: 0, totalMs: 0, snaps: 0, snapMs: 0 };
let smoothing = DEFAULT_SMOOTHING;
let started = false;
let ro: ResizeObserver | null = null;

const px = (v: string): number => parseFloat(v) || 0;
const CONTAINER: ReadonlySet<SquircleMode> = new Set(['frame', 'surface']);
function radiusAnimating(el: Element): Animation[] {
  if (typeof el.getAnimations !== 'function') return [];
  return el.getAnimations().filter((a) => 'transitionProperty' in a && /radius/.test((a as CSSTransition).transitionProperty));
}
function readRadii(el: Element, s: State): void {
  const cs = getComputedStyle(el);
  const running = radiusAnimating(el);
  if (running.length) {
    Promise.allSettled(running.map((a) => a.finished)).then(() => { if (el.isConnected && state.get(el) === s) { readRadii(el, s); s.key = ''; apply(el as HTMLElement, s); } });
    if (s.r) return;
  }
  s.r = [px(cs.borderTopLeftRadius), px(cs.borderTopRightRadius), px(cs.borderBottomRightRadius), px(cs.borderBottomLeftRadius)];
  s.rk = s.r.join(',');
  if (CONTAINER.has(s.mode)) { const d = cs.getPropertyValue('--r-outer').trim(); s.declared = /^-?[\d.]+px$/.test(d) ? parseFloat(d) : NaN; }
}
function expose(el: HTMLElement, s: State, w: number, h: number): void {
  if (!CONTAINER.has(s.mode) || !s.r) return;
  const r = Math.min(Math.max(...s.r), Math.min(w, h) / 2);
  const want = r > 0 && !(Math.abs(s.declared - r) < 0.5) ? Math.round(r * 100) / 100 : NaN;
  if (want === s.exposed || (Number.isNaN(want) && Number.isNaN(s.exposed))) return;
  if (Number.isNaN(want)) el.style.removeProperty('--r-outer'); else el.style.setProperty('--r-outer', want + 'px');
  s.exposed = want;
}
const dpr = (): number => window.devicePixelRatio || 1;

function snapOf(s: State): Snap {
  if (s.mode === 'slab' || s.mode === 'concave') return { ox: 0, oy: 0, w: Math.round(s.w * 2) / 2, h: Math.round(s.h * 2) / 2, t: 1, t2: 2, D: 1 };
  const D = dpr(), e = 0.02;
  const lo = (a: number): number => Math.ceil(Math.max(Math.round(a) * D, Math.round(a * D), a * D) - e);
  const hi = (b: number): number => Math.floor(Math.min(Math.round(b) * D, Math.round(b * D), b * D) + e);
  const L = lo(s.x), T = lo(s.y), w = (hi(s.x + s.w) - L) / D, h = (hi(s.y + s.h) - T) / D;
  return { ox: Math.round((L / D - s.x) * 1000) / 1000, oy: Math.round((T / D - s.y) * 1000) / 1000, w: Math.round(w * 1000) / 1000, h: Math.round(h * 1000) / 1000, D, t: 1 / Math.max(1, D), t2: Math.max(1, Math.floor(2 * D + 1e-6)) / D };
}

function build(s: State, g: Snap): Built {
  const w = g.w, h = g.h, R = s.r ?? [0, 0, 0, 0] as const;
  const key = s.mode + '|' + w + '|' + h + '|' + s.rk + (s.focusable ? '|1|' : '|0|') + smoothing + '|' + g.ox + '|' + g.oy + '|' + g.D + (s.mode === 'concave' ? '|' + s.at : '');
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size > PATH_CACHE_MAX) cache.clear();
  let v: Built;
  if (s.mode === 'slab') v = { key, clip: 'path("' + slabPath(w, h, R[0], R[0], { x: 0, smoothing }) + '")' };
  else if (s.mode === 'concave') v = { key, clip: 'path("' + concavePath(Math.min(w, h), s.at === 'tl' ? 'tl' : 'tr') + '")' };
  else {
    const outer = squirclePath(w, h, R, { x: g.ox, y: g.oy, smoothing });
    const inner = (t: number): string => squirclePath(Math.max(0, w - 2 * t), Math.max(0, h - 2 * t), R.map((r) => Math.max(0, r - t)) as unknown as Radii, { x: g.ox + t, y: g.oy + t, smoothing });
    v = { key, clip: 'path("' + outer + '")', edge: 'path(evenodd, "' + outer + inner(g.t) + '")', outer, inner, t2: g.t2 };
  }
  cache.set(key, v);
  return v;
}

function ring(el: HTMLElement, s: State, v: Built): void {
  if (s.ringKey === v.key || !v.outer || !v.inner) return;
  v.ring ??= 'path(evenodd, "' + v.outer + v.inner(v.t2 ?? 2) + '")';
  el.style.setProperty('--sq-ring', v.ring);
  s.ringKey = v.key;
}

function apply(el: HTMLElement, s: State): void {
  const g = snapOf(s), w = g.w, h = g.h;
  if (!(w >= 1 && h >= 1) || !s.r) return;
  expose(el, s, s.w, s.h);
  const half = Math.min(w, h) / 2;
  const allZero = s.r.every((r) => r === 0);
  const native = s.mode !== 'slab' && s.mode !== 'concave' && s.r.every((r) => r >= half - 0.5 || r === 0) && !allZero;
  if (native || (allZero && s.mode !== 'concave')) {
    if (s.on) { el.removeAttribute('data-sq-on'); for (const k of ['--sq-clip', '--sq-edge', '--sq-ring']) el.style.removeProperty(k); s.on = false; s.key = ''; }
    return;
  }
  const v = build(s, g);
  if (v.key === s.key) { if (s.focusable && el === document.activeElement) ring(el, s, v); return; }
  el.style.setProperty('--sq-clip', v.clip);
  if (v.edge) el.style.setProperty('--sq-edge', v.edge);
  s.key = v.key; s.ringKey = '';
  if (s.focusable && el === document.activeElement) ring(el, s, v);
  if (!s.on) { el.setAttribute('data-sq-on', ''); s.on = true; }
}

function onEntries(entries: ResizeObserverEntry[]): void {
  const t0 = performance.now();
  const todo: Array<[HTMLElement, State]> = [];
  for (const e of entries) {
    const el = e.target as HTMLElement, s = state.get(el);
    if (!s) continue;
    const b = e.borderBoxSize?.[0];
    s.w = b ? b.inlineSize : el.offsetWidth; s.h = b ? b.blockSize : el.offsetHeight; s.seen = true;
    const rc = el.getBoundingClientRect(); s.x = rc.left; s.y = rc.top;
    if (!s.r) readRadii(el, s);
    todo.push([el, s]);
  }
  for (const [el, s] of todo) apply(el, s);
  const ms = performance.now() - t0;
  stats.frames++; stats.totalMs += ms; stats.lastMs = ms; if (ms > stats.maxMs) stats.maxMs = ms;
}

function readSmoothing(): void {
  const v = parseFloat(getComputedStyle(document.body).getPropertyValue('--corner-smoothing'));
  smoothing = v >= 0 && v <= 1 ? v : DEFAULT_SMOOTHING;
}

export function bind(el: Element, o?: BindOpts): Element {
  if (!ro || state.has(el)) return el;
  let mode: SquircleMode = o?.mode ?? (el.getAttribute('data-sq-mode') as SquircleMode | null) ??
    (el.matches(SURFACE) ? 'surface' : el.matches('.ui-slab') ? 'slab' : el.matches('.ui-concave') ? 'concave' : el.matches(LEAF) ? 'clip' : 'frame');
  if (mode === 'clip' && !el.matches(LEAF)) mode = 'frame';
  const s: State = { mode, w: 0, h: 0, x: 0, y: 0, r: null, rk: '', key: '', ringKey: '', on: false, focusable: (mode === 'clip' || mode === 'frame') && el.matches(FOCUSABLE), at: el.getAttribute('data-at'), declared: NaN, exposed: NaN };
  state.set(el, s); bound.add(el);
  el.setAttribute('data-sq-mode', mode);
  ro.observe(el, { box: 'border-box' });
  return el;
}
export function unbind(el: Element): void {
  const s = state.get(el);
  if (!s) return;
  ro?.unobserve(el); state.delete(el); bound.delete(el);
  el.removeAttribute('data-sq-on'); el.removeAttribute('data-sq-mode');
  for (const k of ['--sq-clip', '--sq-edge', '--sq-ring']) (el as HTMLElement).style.removeProperty(k);
  if (!Number.isNaN(s.exposed)) (el as HTMLElement).style.removeProperty('--r-outer');
}

function settle(root: Element): boolean {
  scan(root);
  const todo: Array<[HTMLElement, State]> = [];
  for (const el of root.querySelectorAll<HTMLElement>('[data-sq-mode]')) {
    const s = state.get(el);
    if (!s || s.seen) continue;
    s.w = el.offsetWidth; s.h = el.offsetHeight; s.seen = true;
    const rc = el.getBoundingClientRect(); s.x = rc.left; s.y = rc.top;
    if (!s.r) readRadii(el, s);
    todo.push([el, s]);
  }
  for (const [el, s] of todo) apply(el, s);
  return todo.length > 0;
}

function scan(root: Element): void {
  for (const [sel, mode] of extra) { if (root.matches(sel)) bind(root, { mode }); for (const el of root.querySelectorAll(sel)) bind(el, { mode }); }
  if (root.matches(SELECTOR)) bind(root);
  for (const el of root.querySelectorAll(SELECTOR)) bind(el);
}

let snapQueued = false, settleTimer = 0, scrollTimer = 0;
function resnap(): void {
  if (snapQueued) return;
  snapQueued = true;
  read(() => {
    snapQueued = false;
    const t0 = performance.now(), todo: Array<[HTMLElement, State]> = [];
    for (const el of bound) {
      const s = state.get(el);
      if (!s || !s.on || s.mode === 'slab' || s.mode === 'concave' || !el.isConnected) continue;
      const rc = el.getBoundingClientRect();
      if (Math.abs(rc.left - s.x) > 0.004 || Math.abs(rc.top - s.y) > 0.004) { s.x = rc.left; s.y = rc.top; todo.push([el as HTMLElement, s]); }
    }
    write(() => { for (const [el, s] of todo) apply(el, s); stats.snaps++; stats.snapMs = performance.now() - t0; });
  });
}
const MOVES = /^(transform|translate|scale|rotate|top|left|right|bottom|inset|width|height)/;
const holdsShape = (t: EventTarget | null): boolean => t instanceof Element && (bound.has(t) || t.querySelector('[data-sq-mode]') !== null);
export function resnapSoon(): void {
  resnap();
  clearTimeout(settleTimer);
  settleTimer = window.setTimeout(resnap, 420);
}

let refreshRaf = 0;
export function refresh(): void {
  cancelAnimationFrame(refreshRaf);
  refreshRaf = requestAnimationFrame(() => {
    refreshRaf = 0;
    readSmoothing();
    const t0 = performance.now();
    for (const el of bound) { const s = state.get(el); if (s && !Number.isNaN(s.exposed)) { (el as HTMLElement).style.removeProperty('--r-outer'); s.exposed = NaN; } }
    for (const el of bound) { const s = state.get(el); if (!s) continue; if (!el.isConnected) { unbind(el); continue; } readRadii(el, s); s.key = ''; }
    for (const el of bound) { const s = state.get(el); if (s) apply(el as HTMLElement, s); }
    stats.lastMs = performance.now() - t0;
  });
}

export function auto(selector: string, o?: BindOpts): void {
  if (!selector) return;
  extra.push([selector, o?.mode]);
  if (started) scan(document.documentElement);
}

export function startSquircle(): void {
  if (started || typeof ResizeObserver !== 'function') return;
  started = true;
  ro = new ResizeObserver(onEntries);
  readSmoothing();
  scan(document.documentElement);
  new MutationObserver((muts) => {
    for (const m of muts) {
      for (const nd of m.addedNodes) if (nd.nodeType === 1) scan(nd as Element);
      for (const nd of m.removedNodes) {
        if (nd.nodeType !== 1 || (nd as Element).isConnected) continue;
        const e = nd as Element;
        unbind(e);
        for (const x of e.querySelectorAll('[data-sq-mode]')) unbind(x);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  on('hx:theme', refresh);
  for (const ty of ['hx:layout', 'hx:dock', 'hx:state', 'hx:tab'] as const) on(ty, resnapSoon);
  window.addEventListener('resize', resnapSoon);
  document.addEventListener('transitionend', (e) => { if (MOVES.test(e.propertyName) && holdsShape(e.target)) resnap(); }, true);
  document.addEventListener('animationend', (e) => { if (holdsShape(e.target)) resnap(); }, true);
  if ('onscrollend' in window) document.addEventListener('scrollend', resnap, true);
  else document.addEventListener('scroll', () => { clearTimeout(scrollTimer); scrollTimer = window.setTimeout(resnap, 120); }, { capture: true, passive: true });
  document.fonts?.addEventListener?.('loadingdone', resnapSoon);
  new MutationObserver(() => { cancelAnimationFrame(refreshRaf); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-hx-theme', 'style'] });
  document.addEventListener('focusin', (e) => {
    const el = e.target as HTMLElement | null, s = el ? state.get(el) : undefined;
    if (el && s?.on && s.focusable) ring(el, s, cache.get(s.key) ?? build(s, snapOf(s)));
  }, true);
}

export const squircle = {
  path: squirclePath, slab: slabPath, bind, unbind, auto, refresh, settle, resnap: resnapSoon, start: startSquircle,
  stats: (): SquircleStats => ({ bound: bound.size, cached: cache.size, smoothing, ...stats }),
  get smoothing(): number { return smoothing; }
};
export type Squircle = typeof squircle;
