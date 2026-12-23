import { read, write } from '../../core/frame';
import { dipFade, dipNow, readMotion } from './motion';
import { drive, stepsTo, stopTrack, trackNow } from './spring';
import { spans, stayedInOrder, woven } from './stack';
import type { Span } from './stack';

export interface Changes { leave(el: HTMLElement, gone?: () => void): void }
export interface RearrangeOpts {
  beside?: () => Iterable<HTMLElement>;
  lift?: Iterable<HTMLElement>;
}
type Way = 'plain' | 'window' | 'ground' | 'wait';
interface Seen { x: number; y: number; h: number; v: readonly number[] }
interface Place { x: number; y: number; w: number; shows: string }
interface Host { leaving: Map<HTMLElement, (() => void) | undefined>; placed: boolean; turn: object }
interface Item { el: HTMLElement; from: number[]; to: number[]; vel: number[]; full: number; way: Way; fade: 'in' | 'out' | null; oy: number; kids: Array<{ el: HTMLElement; ry: number }>; own: boolean }

const KEY = 'rearrange', FADE = 'rearrange-fade', LEAVING = 'data-leaving';
const OUT = ['position', 'left', 'top', 'width', 'margin', 'box-sizing', 'display', 'overflow', 'pointer-events'];
const hosts = new WeakMap<HTMLElement, Host>();
const ways = new WeakMap<HTMLElement, { way: Way; full: number }>();

const children = (host: Element): HTMLElement[] => [...host.children].filter((c): c is HTMLElement => c instanceof HTMLElement && !c.hidden);
const seenBy = (y: number, h: number): boolean => y < innerHeight && y + h > 0;
const bare = (v: string): boolean => !v || v === 'none' || v === 'rgba(0, 0, 0, 0)' || v === 'transparent';
const own = (cs: CSSStyleDeclaration): boolean => [cs.translate, cs.scale].some((v) => !!v && v !== 'none');

function seen(el: HTMLElement): Seen {
  const r = el.getBoundingClientRect(), now = trackNow(el, KEY), w = now ? ways.get(el) : undefined;
  const h = now && w && w.way !== 'plain' ? Math.min(w.full, Math.max(0, now.value[2] ?? r.height)) : r.height;
  return { x: r.left, y: w?.way === 'window' ? r.top + w.full - h : r.top, h, v: now?.velocity ?? [0, 0, 0] };
}
function wayOf(el: HTMLElement, cs: CSSStyleDeclaration): Way {
  if ([...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue?.trim()) || !el.children.length) return 'wait';
  return el.hasAttribute('data-sq') || !bare(cs.backgroundColor) || !bare(cs.backgroundImage) || !bare(cs.boxShadow) || parseFloat(cs.borderTopWidth) > 0 ? 'ground' : 'window';
}
function halt(el: HTMLElement): void { for (const x of [el, ...children(el)]) { stopTrack(x, KEY); stopTrack(x, FADE); } }
function still(el: HTMLElement): void { for (const p of OUT) el.style.removeProperty(p); }

function put(host: HTMLElement, h: Host, el: HTMLElement, at: Place, free: boolean): void {
  if (free && !h.placed) { host.style.position = 'relative'; h.placed = true; }
  Object.assign(el.style, { position: 'absolute', left: String(at.x) + 'px', top: String(at.y) + 'px', width: String(at.w) + 'px', margin: '0', boxSizing: 'border-box', display: at.shows });
  el.setAttribute(LEAVING, ''); el.setAttribute('aria-hidden', 'true');
  el.inert = true;
}
function finish(host: HTMLElement, h: Host): void {
  for (const [el, gone] of h.leaving) { halt(el); if (gone) gone(); else el.remove(); }
  h.leaving.clear();
  if (h.placed) { host.style.removeProperty('position'); h.placed = false; }
}

const px = (x: number, y: number): string => String(x) + 'px ' + String(y) + 'px';
function play(i: Item, spring: ReturnType<typeof readMotion>['spring'], duration: number, steps: number, composite: 'add' | 'replace', dip: number): Animation {
  const run = { from: i.from, to: i.to, velocity: i.vel, rest: [1, 1, 1], spring, duration, steps, composite, hold: i.fade === 'out' };
  const room = (h: number): number => Math.min(i.full, Math.max(1, h));
  ways.set(i.el, { way: i.way, full: i.full });
  if (i.way === 'window' || i.way === 'ground') { i.el.style.overflow = 'visible clip'; i.el.style.pointerEvents = 'none'; }
  const anim = drive(i.el, KEY, { ...run, frame: ([x = 0, y = 0, h = 0]) => (i.way === 'window' ? { translate: px(x, y - i.full + room(h)) }
    : i.way === 'ground' ? { translate: px(x, y - i.oy * (1 - room(h) / i.full)), scale: '1 ' + String(room(h) / i.full) } : { translate: px(x, y) }) });
  for (const k of i.kids) {
    drive(k.el, KEY, { ...run, frame: ([, , h = 0]) => {
      const s = room(h) / i.full;
      return i.way === 'window' ? { translate: px(0, i.full - room(h)) } : { translate: px(0, (k.ry + i.oy * (1 - s)) / s - k.ry), scale: '1 ' + String(1 / s) };
    } });
  }
  if (i.way === 'wait') {
    const free = (h: number): number => Math.min(1, Math.max(0, (h / i.full - 0.9) * 10));
    drive(i.el, FADE, { ...run, composite: 'replace', frame: ([, , h = 0]) => ({ opacity: free(h) }) });
  } else if (i.fade && i.way === 'plain') dipFade(i.el, dip, i.fade === 'out');
  return anim;
}

export function rearrange(host: HTMLElement, change: (c: Changes) => void, o: RearrangeOpts = {}): Promise<void> {
  const h = hosts.get(host) ?? { leaving: new Map(), placed: false, turn: {} };
  hosts.set(host, h);
  if (typeof host.animate !== 'function' || !document.timeline || !host.isConnected || document.visibilityState === 'hidden') {
    finish(host, h);
    change({ leave: (el, gone) => { if (gone) gone(); else el.remove(); } });
    return Promise.resolve();
  }
  const lifted = new Set(o.lift ?? []);
  if (lifted.size) {
    const { dip } = readMotion(host), outs = [...lifted].map((el) => dipFade(el, dip, true));
    return Promise.allSettled(outs.map((a) => a.finished)).then(() => rearrange(host, (c) => {
      change({ leave: (el, gone) => { if (!lifted.has(el)) c.leave(el, gone); else if (gone) gone(); else el.remove(); } });
      for (const a of outs) a.cancel();
    }, o.beside ? { beside: o.beside } : {}));
  }
  return new Promise((done) => {
    const before = new Map<HTMLElement, Seen>(), at = new Map<HTMLElement, Place>(), near = new Map<HTMLElement, Seen>();
    let free = false, top = 0;
    read(() => {
      free = getComputedStyle(host).position === 'static';
      top = host.getBoundingClientRect().top;
      for (const el of children(host)) {
        before.set(el, seen(el));
        const inside = el.offsetParent === host;
        at.set(el, { x: el.offsetLeft - (inside ? 0 : host.offsetLeft + host.clientLeft), y: el.offsetTop - (inside ? 0 : host.offsetTop + host.clientTop), w: el.offsetWidth, shows: getComputedStyle(el).display });
      }
      for (const el of o.beside?.() ?? []) near.set(el, seen(el));
      write(() => {
        const turn = {};
        h.turn = turn;
        try { change({ leave: (el, gone) => { h.leaving.set(el, gone); } }); } finally {
          for (const el of [...before.keys(), ...near.keys()]) { halt(el); if (!h.leaving.has(el)) still(el); }
          for (const el of h.leaving.keys()) { const p = at.get(el); if (p) put(host, h, el, p, free); else h.leaving.delete(el); }
          read(() => { if (h.turn === turn) measured(host, h, turn, before, near, top, done); else done(); });
        }
      });
    });
  });
}

function measured(host: HTMLElement, h: Host, turn: object, before: ReadonlyMap<HTMLElement, Seen>, near: ReadonlyMap<HTMLElement, Seen>, top: number, done: () => void): void {
  const m = readMotion(host), leaving = new Set(h.leaving.keys()), was = [...before.keys()].filter((el) => el.isConnected), now = children(host).filter((el) => !leaving.has(el));
  const kept = stayedInOrder(was.filter((el) => !leaving.has(el)), now), order = woven(was, now, leaving, kept);
  const box = new Map([...order, ...near.keys()].map((el) => { const r = el.getBoundingClientRect(); return [el, { x: r.left, y: r.top, h: r.height }] as const; }));
  const boxOf = (el: HTMLElement): { x: number; y: number; h: number } => box.get(el) ?? { x: 0, y: 0, h: 0 };
  const start = (el: HTMLElement): Seen | null => (leaving.has(el) || kept.has(el) ? before.get(el) ?? null : near.get(el) ?? null);
  const runs = spans(order.map((el): { start: Span | null; end: Span | null } => ({ start: start(el), end: leaving.has(el) ? null : boxOf(el) })));
  if (m.dips) {
    const shift = host.getBoundingClientRect().top - top;
    const dips = [...order, ...near.keys()].filter((el) => { const s = start(el), b = boxOf(el); return !leaving.has(el) && seenBy(b.y, b.h) && dipNow(el) === null && (!s || Math.abs(b.y - s.y - shift) > 1 || Math.abs(b.x - s.x) > 1); });
    write(() => { finish(host, h); void Promise.allSettled(dips.map((el) => dipFade(el, m.dip).finished)).then(() => { done(); }); });
    return;
  }
  const items: Item[] = [];
  const add = (el: HTMLElement, from: Span, to: Span, more: boolean): void => {
    const b = boxOf(el), s = start(el), out = leaving.has(el), v = s?.v ?? [0, 0, 0], cs = getComputedStyle(el);
    if (!b.h || !(seenBy(from.y, b.h) || seenBy(to.y, b.h))) return;
    const way = more && Math.min(from.h, to.h) < b.h - 1 ? wayOf(el, cs) : 'plain', oy = parseFloat(cs.transformOrigin.split(' ')[1] ?? '') || b.h / 2;
    const f = [s ? s.x - b.x : 0, from.y - b.y, way === 'plain' ? 0 : Math.min(b.h, from.h)], t = [0, to.y - b.y, way === 'plain' ? 0 : Math.min(b.h, to.h)];
    if (!out && s && way === 'plain' && f.every((x, i) => Math.abs(x - (t[i] ?? 0)) <= 0.5) && v.every((x) => Math.abs(x) < 1e-3)) return;
    const kids = way === 'window' || way === 'ground' ? children(el).map((k) => { const r = k.getBoundingClientRect(); return { el: k, ry: r.top + r.height / 2 - b.y - oy }; }) : [];
    items.push({ el, from: f, to: t, vel: [v[0] ?? 0, v[1] ?? 0, way === 'plain' ? 0 : v[2] ?? 0], full: b.h, way, fade: out ? 'out' : s ? null : 'in', oy, kids, own: own(cs) });
  };
  runs.forEach((r, i) => { const el = order[i]; if (el) add(el, r.from, r.to, i < order.length - 1 || near.size > 0); });
  for (const [el, s] of near) { const b = boxOf(el); add(el, { y: s.y, h: b.h }, { y: b.y, h: b.h }, false); }
  const steps = Math.max(1, ...items.map((i) => stepsTo(m.spring, i.from, i.to, i.vel, m.duration, [1, 1, 1])));
  const composite = items.some((i) => i.own) ? 'add' : 'replace';
  write(() => {
    const all = items.map((i) => play(i, m.spring, m.duration, steps, composite, m.dip).finished);
    void Promise.allSettled(all).then(() => {
      if (h.turn === turn) { for (const i of items) { halt(i.el); if (!leaving.has(i.el)) still(i.el); } finish(host, h); }
      done();
    });
  });
}
