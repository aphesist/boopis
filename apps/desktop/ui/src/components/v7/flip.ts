/* flip (PLAN R3, L-motion-4): a layout change shown as motion. Boxes are read before the change and after the engine's layout, in the
   scheduler's passes, and each element springs from where it was to where it is by `translate` (and `scale`) added to its own, velocity kept. */
import { framePhase, read, write } from '../../core/frame';
import { logger } from '../../core/log';
import { dipFade, readMotion } from './motion';
import { drive, stopTrack, trackNow } from './spring';

export interface FlipOpts {
  /** also spring a size change by `scale` around the element's centre (its own transform-origin left as it is) */
  scale?: boolean;
}
const KEY = 'flip';
const REST = [0.5, 0.5, 0.002, 0.002];
const log = logger('flip');
interface Box { x: number; y: number; w: number; h: number }
const box = (el: Element): Box => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };
const still = (from: readonly number[], vel: readonly number[]): boolean => from.every((f, i) => Math.abs(f - (i < 2 ? 0 : 1)) <= (REST[i] ?? 0) && Math.abs(vel[i] ?? 0) < 1e-3);

/** run `change` (it moves `targets` in the layout) and spring each target from its old box to its new one, by `translate` (and `scale`)
    added to the element's own. Call it from a handler or a read pass: from a write, the change would paint one frame before its motion */
export function flip(targets: Element | Iterable<Element>, change: () => void, o: FlipOpts = {}): Promise<void> {
  if (framePhase() === 'write') log.warn('flip called from a write pass: its change paints a frame early');
  const els = targets instanceof Element ? [targets] : [...targets];
  return new Promise((done) => {
    const first = new Map<Element, { b: Box; v: number[] }>();
    read(() => {
      /* the box as seen, the running motion included, and that motion's velocity: a reversal goes on from both */
      for (const el of els) if (el.isConnected) first.set(el, { b: box(el), v: trackNow(el, KEY)?.velocity ?? [0, 0, 0, 0] });
      write(() => {
        try { change(); } finally {
          for (const el of first.keys()) stopTrack(el, KEY);
          read(() => { measured(first, o, done); });
        }
      });
    });
  });
}

function measured(first: Map<Element, { b: Box; v: number[] }>, o: FlipOpts, done: () => void): void {
  const plans = [...first].filter(([el]) => el.isConnected).map(([el, f]) => {
    const l = box(el), sx = o.scale && l.w > 0 ? f.b.w / l.w : 1, sy = o.scale && l.h > 0 ? f.b.h / l.h : 1;
    return { el, from: [f.b.x - l.x, f.b.y - l.y, sx, sy], v: o.scale ? f.v : [f.v[0] ?? 0, f.v[1] ?? 0, 0, 0], m: readMotion(el) };
  });
  write(() => {
    const moving: Array<Promise<unknown>> = [];
    for (const p of plans) {
      if (still(p.from, p.v)) continue;
      if (p.m.reduced) { moving.push(dipFade(p.el, p.m.dip).finished); continue; }
      const frame = ([x, y, a, b]: readonly number[]): Keyframe => (o.scale
        ? { translate: String(x) + 'px ' + String(y) + 'px', scale: String(a) + ' ' + String(b) }
        : { translate: String(x) + 'px ' + String(y) + 'px' });
      moving.push(drive(p.el, KEY, { from: p.from, to: [0, 0, 1, 1], velocity: p.v, rest: REST, frame, spring: p.m.spring, duration: p.m.duration, composite: 'add' }).finished);
    }
    void Promise.allSettled(moving).then(() => { done(); });
  });
}
