import { logger } from '../core/log';

const log = logger('logo-runtime');

interface Layer { dl?: string; dr?: string }
interface Head { ey: number; idNext: number }
export interface LogoInternals extends HTMLElement {
  _frame(now: number): void;
  _wake(): void;
  _off?: boolean;
  _last: number;
  _spec: unknown; _tp: number; _seq: unknown; _fade: unknown; _look: unknown; _pl: unknown;
  _nextBlink: number; _dbl: number; _blinkAt: number;
  _em: number; _h: Head;
  _layers: Layer[]; _layer: number;
  _pace?: { timer: number; at: number; path: number[]; rested: boolean; glance: number; glanced: number };
}

const STEP_PX = 1 / 32;
const FRAME_MS = 1000 / 60;
const LONGEST_MS = 200;
const BLINK_S = 0.2;
const GLANCE_MS = 80;

const numbers = (l: Layer | undefined): number[] => ((l?.dl ?? '') + ' ' + (l?.dr ?? '')).match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];

function farthest(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) return Infinity;
  let d = 0;
  for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs((a[i] ?? 0) - (b[i] ?? 0)));
  return d;
}

function calm(o: LogoInternals, sec: number): boolean {
  if (!(o._spec === 'sleeping' || o._spec === null || o._spec === 'idle') || o._tp < 1 || o._seq || o._fade || o._look || o._pl || o.hasAttribute('look')) return false;
  return sec - o._blinkAt >= BLINK_S;
}

export function restFor(o: LogoInternals, now: number, moved: number, since: number, dpr: number): number {
  if (!calm(o, now / 1000)) return 0;
  let ms = Math.min(LONGEST_MS, 2 * since);
  if (moved > 0) ms = Math.min(ms, (STEP_PX * since) / (moved * (o._em / 1000) * dpr));
  for (const at of [o._nextBlink, o._dbl, o._h.idNext]) if (at * 1000 > now) ms = Math.min(ms, at * 1000 - now);
  return ms < 1.9 * FRAME_MS ? 0 : ms;
}

export function installLogoRuntime(): boolean {
  const proto = customElements.get('boopis-logo')?.prototype as (LogoInternals & { _paced?: boolean }) | undefined;
  if (proto?._paced) return true;
  if (!proto || typeof proto._frame !== 'function' || typeof proto._wake !== 'function') {
    log.warn('boopis-logo has no _frame/_wake: it draws every frame');
    return false;
  }
  const frame = proto._frame;
  proto._frame = function pacedFrame(this: LogoInternals, now: number): void {
    const p = (this._pace ??= { timer: 0, at: now, path: [], rested: false, glance: 0, glanced: 0 });
    window.clearTimeout(p.timer);
    if (p.rested && this._last) this._last = Math.max(this._last, now - FRAME_MS);
    p.rested = false;
    frame.call(this, now);
    if (!this._last || !this.isConnected) return;
    const path = numbers(this._layers[this._layer]), since = now - p.at;
    if (this._h.idNext !== p.glance) { p.glance = this._h.idNext; p.glanced = now; }
    const rest = since > 0 && now - p.glanced > GLANCE_MS ? restFor(this, now, farthest(path, p.path), since, window.devicePixelRatio || 1) : 0;
    p.at = now; p.path = path;
    if (!rest) return;
    const off = this._off ?? false;
    this._off = true; frame.call(this, now); this._off = off;
    this._last = now; p.rested = true;
    p.timer = window.setTimeout(() => { if (this.isConnected && !this._off) this._wake(); }, rest - FRAME_MS / 2);
  };
  proto._paced = true;
  return true;
}
