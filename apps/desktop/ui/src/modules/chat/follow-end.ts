import { reduced } from '../../core/dom';
import { read } from '../../core/frame';

const NEAR = 48, STILL = 2, THEIRS = 700, GLIDE = 700, PRESS = 1500, END = 1e7;
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);

export interface FollowEnd {
  following(): boolean;
  toEnd(o?: { smooth?: boolean }): void;
  grew(o?: { smooth?: boolean }): void;
  release(): void;
  redraw(draw: () => void): void;
  disconnect(): void;
}
export interface FollowEndOpts {
  held?: () => boolean;
  changed?: () => void;
}

export const fromEnd = (sc: HTMLElement): number => sc.scrollHeight - sc.scrollTop - sc.clientHeight;

export function followEnd(sc: HTMLElement, content: Element, o: FollowEndOpts = {}): FollowEnd {
  let on = true, top = 0, tall = 0, room = 0, touched = -Infinity, upward = -Infinity, hidden = false, kept = 0;
  let glide: ReturnType<typeof setTimeout> | null = null;
  const land = (): void => { if (glide !== null) { clearTimeout(glide); glide = null; } };
  const set = (to: boolean): void => { on = to; sc.toggleAttribute('data-read-up', !to); if (!to) land(); };
  let press: ReturnType<typeof setTimeout> | null = null;
  const pin = (): void => { sc.scrollTop = END; top = END; };
  const go = (smooth: boolean): void => {
    if (press !== null) return;
    if (!smooth || reduced() || typeof sc.scrollTo !== 'function') { pin(); return; }
    sc.scrollTo({ top: END, behavior: 'smooth' });
    glide ??= setTimeout(() => { glide = null; if (on) { pin(); o.changed?.(); } }, GLIDE);
  };
  const onScroll = (): void => { read(() => {
    if (!sc.clientHeight) return;
    const was = top, same = sc.scrollHeight === tall && sc.clientHeight === room, now = performance.now(), left = fromEnd(sc);
    top = sc.scrollTop; tall = sc.scrollHeight; room = sc.clientHeight;
    if (left > STILL && (now - upward < THEIRS || (top < was - 1 && (same || now - touched < THEIRS)))) set(false);
    else if (left < NEAR && top > was + 1) set(true);
    o.changed?.();
  }); };
  const onSize = (entries: readonly ResizeObserverEntry[]): void => {
    const box = entries.find((e) => e.target === sc)?.contentRect;
    if (box && box.height === 0) { if (!hidden) { hidden = true; kept = top; } return; }
    const shown = hidden;
    hidden = false;
    if (on) { if (shown || !o.held?.()) go(glide !== null); } else if (shown) sc.scrollTop = kept;
    o.changed?.();
  };
  const touch = (e: Event): void => {
    touched = performance.now();
    if ((e as WheelEvent).deltaY < 0 || UP_KEYS.has((e as KeyboardEvent).key)) upward = touched;
    else if ((e as WheelEvent).deltaY > 0) upward = -Infinity;
  };
  const released = (): void => {
    if (press === null) return;
    clearTimeout(press); press = null;
    setTimeout(() => { if (on) { go(false); o.changed?.(); } }, 0);
  };
  const pressed = (e: Event): void => { if (e.target !== sc) { if (press !== null) clearTimeout(press); press = setTimeout(released, PRESS); } };
  const ends = ['pointerup', 'pointercancel'] as const;
  sc.addEventListener('pointerdown', pressed, { passive: true });
  for (const e of ends) window.addEventListener(e, released, { passive: true });
  const touches = ['wheel', 'keydown', 'pointerdown', 'touchmove'] as const;
  for (const e of touches) sc.addEventListener(e, touch, { passive: true });
  sc.addEventListener('scroll', onScroll, { passive: true });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onSize) : null;
  ro?.observe(sc); ro?.observe(content);
  return {
    following: () => on,
    toEnd: (x) => { set(true); upward = -Infinity; go(!!x?.smooth); o.changed?.(); },
    grew: (x) => { if (on) go(!!x?.smooth || glide !== null); o.changed?.(); },
    release: () => { set(false); top = sc.scrollTop; },
    redraw: (draw) => { const at = sc.scrollTop; draw(); if (on) go(false); else { if (sc.scrollTop !== at) sc.scrollTop = at; top = at; } o.changed?.(); },
    disconnect: () => { land(); if (press !== null) clearTimeout(press); sc.removeEventListener('pointerdown', pressed); for (const e of ends) window.removeEventListener(e, released); ro?.disconnect(); sc.removeEventListener('scroll', onScroll); for (const e of touches) sc.removeEventListener(e, touch); }
  };
}
