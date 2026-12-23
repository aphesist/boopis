import { read, write } from '../../core/frame';
import { flip } from './flip';
import { dipFade, readMotion } from './motion';
import type { MotionRead } from './motion';
import { drive, stopTrack, trackNow } from './spring';

export type Shift = (change: () => void) => void;
const KEY = 'reveal', LEAVING = 'data-leaving', NEAR = 24;
const HELD = ['position', 'left', 'top', 'width', 'margin', 'box-sizing', 'display', 'overflow', 'pointer-events'];
interface Was { tall: number; x: number; y: number; w: number; h: number; shows: string; free: boolean; clips: boolean }
interface Turn { clips: boolean }
const turns = new WeakMap<HTMLElement, Turn>();
const placed = new WeakSet<HTMLElement>();

const parts = (host: Element): HTMLElement[] => [...host.children].filter((c): c is HTMLElement => c instanceof HTMLElement);
const bodyOf = (d: HTMLElement): HTMLElement | undefined => parts(d).find((c) => /__(body|list)\b/.test(c.className));
const animates = (el: HTMLElement): boolean => typeof el.animate === 'function' && !!document.timeline && el.isConnected && document.visibilityState !== 'hidden' && el.getClientRects().length > 0;

function around(d: HTMLElement): HTMLElement[] {
  const near = (way: 'previousElementSibling' | 'nextElementSibling'): HTMLElement[] => {
    const out: HTMLElement[] = [];
    for (let at: Element | null = d; at && !at.matches('.ui-scroll, dialog, [popover], body'); at = at.parentElement) {
      for (let n = at[way]; n && out.length < NEAR; n = n[way]) if (n instanceof HTMLElement && !n.hidden) out.push(n);
    }
    return out;
  };
  return [d, ...near('nextElementSibling'), ...near('previousElementSibling')];
}
function look(d: HTMLElement, body: HTMLElement): Was {
  const cs = getComputedStyle(body), inside = body.offsetParent === d;
  return {
    tall: d.offsetHeight, w: body.offsetWidth, h: body.offsetHeight, shows: cs.display, free: getComputedStyle(d).position === 'static', clips: turns.get(d)?.clips ?? cs.overflowY !== 'visible',
    x: body.offsetLeft - (inside ? 0 : d.offsetLeft + d.clientLeft), y: body.offsetTop - (inside ? 0 : d.offsetTop + d.clientTop)
  };
}
function settle(d: HTMLElement, body: HTMLElement): void {
  for (const p of HELD) body.style.removeProperty(p);
  body.removeAttribute(LEAVING);
  body.inert = false;
  if (placed.delete(d)) d.style.removeProperty('position');
}
function halt(body: HTMLElement): void { for (const el of [body, ...parts(body)]) stopTrack(el, KEY); }

function run(d: HTMLElement, body: HTMLElement, open: boolean, room: number, m: MotionRead, now: ReturnType<typeof trackNow>, turn: Turn): void {
  const o = { from: [now?.value[0] ?? (open ? 0 : 1)], to: [open ? 1 : 0], velocity: [now?.velocity[0] ?? 0], rest: [1 / room], spring: m.spring, duration: m.duration, hold: !open };
  const anim = drive(body, KEY, { ...o, frame: ([p = 1]) => ({ translate: '0px ' + String(-room * (1 - p)) + 'px' }) });
  for (const k of parts(body)) drive(k, KEY, { ...o, frame: ([p = 1]) => ({ translate: '0px ' + String(room * (1 - p)) + 'px' }) });
  void anim.finished.then(() => { if (turns.get(d) === turn) { turns.delete(d); settle(d, body); halt(body); } }, () => undefined);
}

function turnTo(d: HTMLElement, body: HTMLElement, open: boolean, was: Was, m: MotionRead): void {
  const turn = { clips: was.clips }, now = trackNow(body, KEY);
  turns.set(d, turn);
  settle(d, body);
  d.toggleAttribute('data-open', open);
  if (m.dips) { turns.delete(d); halt(body); if (open) dipFade(body, m.dip); return; }
  if (!open) {
    if (was.free) { d.style.position = 'relative'; placed.add(d); }
    Object.assign(body.style, { position: 'absolute', left: String(was.x) + 'px', top: String(was.y) + 'px', width: String(was.w) + 'px', margin: '0', boxSizing: 'border-box', display: was.shows });
    body.setAttribute(LEAVING, '');
    body.inert = true;
  }
  if (!was.clips) body.style.overflow = 'visible clip';
  body.style.pointerEvents = 'none';
  read(() => {
    const tall = d.offsetHeight, high = open ? body.offsetHeight : was.h, moved = Math.abs(tall - was.tall);
    write(() => { if (turns.get(d) === turn) run(d, body, open, Math.max(1, high, moved), m, now, turn); });
  });
}

export function reveal(d: HTMLElement, btn: HTMLElement, open: boolean, shift?: Shift): void {
  const body = bodyOf(d), shown = animates(d);
  btn.setAttribute('aria-expanded', String(open));
  if (!body || !shown) { d.toggleAttribute('data-open', open); return; }
  let before: { was: Was; m: MotionRead } | null = null;
  read(() => { before = { was: look(d, body), m: readMotion(d) }; });
  const change = (): void => {
    if (btn.getAttribute('aria-expanded') !== String(open)) return;
    if (before && d.isConnected) turnTo(d, body, open, before.was, before.m); else d.toggleAttribute('data-open', open);
  };
  if (shift) shift(change); else void flip(around(d), change);
}
