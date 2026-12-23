import { framePhase, read, write } from '../../core/frame';
import { logger } from '../../core/log';
import { dipFade, dipNow, movesNow, readMotion } from './motion';
import type { MotionRead } from './motion';
import { drive, stepsTo, stopTrack, trackNow } from './spring';

type Edge = 'top' | 'bottom' | 'left' | 'right';
export type FlipAnchor = 'centre' | Edge | `${'top' | 'bottom'} ${'left' | 'right'}`;
export interface FlipOpts {
  anchor?: FlipAnchor;
  scale?: boolean;
  hold?: string;
}
const KEY = 'flip', HELD = 'flip-held';
const log = logger('flip');
interface Box { x: number; y: number; w: number; h: number }
interface Seen { b: Box; v: Box }
interface Laid { w: number; h: number; ox: number; oy: number }
interface Plan { el: Element; from: number[]; vel: number[]; rest: number[]; held: Held[]; m: MotionRead; own: boolean }
interface Held { el: Element; from: number[]; vel: number[]; rx: number; ry: number }
const laid = new WeakMap<Element, Laid>();
const holding = new WeakMap<Element, Element[]>();
const TO = [0, 0, 1, 1];

const box = (el: Element): Box => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const share = (a: FlipAnchor): [number, number] => [a.includes('left') ? 0 : a.includes('right') ? 1 : 0.5, a.includes('top') ? 0 : a.includes('bottom') ? 1 : 0.5];
function origin(cs: CSSStyleDeclaration, b: Box): [number, number] {
  const [x = '', y = ''] = cs.transformOrigin.split(' '), px = (v: string, mid: number): number => (v.endsWith('px') ? parseFloat(v) : mid);
  return [px(x, b.w / 2), px(y, b.h / 2)];
}
function seen(el: Element): Seen {
  const b = box(el), [tx = 0, ty = 0, sx = 0, sy = 0] = trackNow(el, KEY)?.velocity ?? [], at = laid.get(el);
  return { b, v: { x: tx - (at?.ox ?? 0) * sx, y: ty - (at?.oy ?? 0) * sy, w: (at?.w ?? 0) * sx, h: (at?.h ?? 0) * sy } };
}
const still = (p: Plan): boolean => p.from.every((f, i) => Math.abs(f - (TO[i] ?? 0)) <= (p.rest[i] ?? 0) / 2 && Math.abs(p.vel[i] ?? 0) < 1e-3);
const own = (cs: CSSStyleDeclaration): boolean => [cs.translate, cs.scale].some((v) => !!v && v !== 'none');

export function flip(targets: Element | Iterable<Element>, change: () => void, o: FlipOpts = {}): Promise<void> {
  if (framePhase() === 'write') log.warn('flip called from a write pass: its change paints a frame early');
  const els = targets instanceof Element ? [targets] : [...targets];
  return new Promise((done) => {
    const first = new Map<Element, Seen>(), held = new Map<Element, Map<Element, { b: Box; v: number[] }>>();
    read(() => {
      for (const el of els) {
        if (!el.isConnected) continue;
        first.set(el, seen(el));
        const kids = o.scale && o.hold ? [...el.querySelectorAll(o.hold)] : [];
        held.set(el, new Map(kids.map((k) => [k, { b: box(k), v: trackNow(k, HELD)?.velocity ?? [0, 0] }])));
      }
      write(() => {
        try { change(); } finally {
          for (const el of first.keys()) {
            stopTrack(el, KEY);
            for (const k of holding.get(el) ?? []) stopTrack(k, HELD);
            holding.delete(el);
          }
          if (movesNow() === 'none') done(); else read(() => { measured([...first].filter(([el]) => el.isConnected).map(([el, f]) => plan(el, f, held.get(el), o)), done); });
        }
      });
    });
  });
}

function plan(el: Element, f: Seen, kids: Map<Element, { b: Box; v: number[] }> | undefined, o: FlipOpts): Plan {
  const l = box(el), cs = getComputedStyle(el), [ox, oy] = origin(cs, l), m = readMotion(el);
  laid.set(el, { w: l.w, h: l.h, ox, oy });
  const plain = !o.scale || !l.w || !l.h || !f.b.w || !f.b.h;
  const [ax, ay] = share(o.anchor ?? 'top');
  const rest = [1, 1, 1 / Math.max(1, l.w), 1 / Math.max(1, l.h)];
  const base = { el, m, rest, held: [], own: own(cs) };
  if (!(f.b.w || f.b.h) || !(l.w || l.h)) return { ...base, from: TO, vel: [0, 0, 0, 0] };
  if (plain) return { ...base, from: [f.b.x - l.x + ax * (f.b.w - l.w), f.b.y - l.y + ay * (f.b.h - l.h), 1, 1], vel: [f.v.x + ax * f.v.w, f.v.y + ay * f.v.h, 0, 0] };
  const sx = f.b.w / l.w, sy = f.b.h / l.h, vx = f.v.w / l.w, vy = f.v.h / l.h;
  let mine = own(cs);
  const held = [...kids ?? []].filter(([k]) => el.contains(k)).map(([k, was]): Held => {
    const b = box(k), ks = getComputedStyle(k), [kx, ky] = origin(ks, b);
    mine ||= own(ks);
    return { el: k, from: [was.b.x - b.x, was.b.y - b.y], vel: [was.v[0] ?? 0, was.v[1] ?? 0], rx: b.x + kx - l.x - ox, ry: b.y + ky - l.y - oy };
  });
  return { ...base, held, own: mine, from: [f.b.x - l.x - ox * (1 - sx), f.b.y - l.y - oy * (1 - sy), sx, sy], vel: [f.v.x + ox * vx, f.v.y + oy * vy, vx, vy] };
}

const px = (x: number, y: number): string => String(x) + 'px ' + String(y) + 'px';
function measured(plans: Plan[], done: () => void): void {
  const composite = plans.some((p) => p.own) ? 'add' : 'replace';
  write(() => {
    const moving: Array<Promise<unknown>> = [];
    for (const p of plans) {
      if (still(p)) continue;
      if (p.m.moves === 'dip') { if (dipNow(p.el) === null) moving.push(dipFade(p.el, p.m.dip).finished); continue; }
      const { spring, duration } = p.m, scaled = p.from[2] !== 1 || p.from[3] !== 1 || !!p.vel[2] || !!p.vel[3];
      const to = [0, 0, ...TO], rest = [1, 1, ...p.rest];
      const steps = Math.max(stepsTo(spring, p.from, TO, p.vel, duration, p.rest), ...p.held.map((h) => stepsTo(spring, h.from, [0, 0], h.vel, duration, [1, 1])));
      const run = { to: TO, rest: p.rest, spring, duration, steps, composite } as const;
      moving.push(drive(p.el, KEY, { ...run, from: p.from, velocity: p.vel, frame: ([x = 0, y = 0, a = 1, b = 1]) => (scaled ? { translate: px(x, y), scale: String(a) + ' ' + String(b) } : { translate: px(x, y) }) }).finished);
      for (const h of p.held) {
        drive(h.el, HELD, { ...run, to, rest, from: [...h.from, ...p.from], velocity: [...h.vel, ...p.vel], frame: ([dx = 0, dy = 0, x = 0, y = 0, a = 1, b = 1]) => ({ translate: px((h.rx + dx - x) / a - h.rx, (h.ry + dy - y) / b - h.ry), scale: String(1 / a) + ' ' + String(1 / b) }) });
      }
      if (p.held.length) holding.set(p.el, p.held.map((h) => h.el));
    }
    void Promise.allSettled(moving).then(() => { done(); });
  });
}
