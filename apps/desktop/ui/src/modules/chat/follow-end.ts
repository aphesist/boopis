import { on as heard } from '../../core/bus';
import { read } from '../../core/frame';

const NEAR = 48, STILL = 2, THEIRS = 700, PRESS = 1500, END = 1e7;
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);

export interface FollowEnd {
  following(): boolean;
  toEnd(): void;
  openAt(el: HTMLElement): void;
  grew(): void;
  release(): void;
  redraw(draw: () => void): void;
  disconnect(): void;
}
export interface FollowEndOpts {
  held?: () => boolean;
  changed?: () => void;
}

export const seen = (sc: HTMLElement): boolean => typeof sc.checkVisibility !== 'function' || sc.checkVisibility({ visibilityProperty: true });
export const fromEnd = (sc: HTMLElement): number => sc.scrollHeight - sc.scrollTop - sc.clientHeight;

export function followEnd(sc: HTMLElement, content: Element, o: FollowEndOpts = {}): FollowEnd {
  let on = true, top = 0, tall = 0, room = 0, touched = -Infinity, upward = -Infinity, hidden = false, kept = 0, sized = false, sizes = 0;
  const set = (to: boolean): void => { on = to; sc.toggleAttribute('data-read-up', !to); };
  let press: ReturnType<typeof setTimeout> | null = null;
  const go = (): void => { if (press === null) { sc.scrollTop = END; top = END; } };
  const onScroll = (): void => { read(() => {
    if (!sc.clientHeight || !seen(sc)) return;
    const was = top, same = !sized && sc.scrollHeight === tall && sc.clientHeight === room, now = performance.now(), left = fromEnd(sc);
    top = sc.scrollTop; tall = sc.scrollHeight; room = sc.clientHeight; sized = false;
    if (left > STILL && (now - upward < THEIRS || (top < was - 1 && (same || now - touched < THEIRS)))) set(false);
    else if (left < NEAR && top > was + 1) set(true);
    o.changed?.();
  }); };
  const resized = (): void => {
    const n = ++sizes;
    sized = true;
    requestAnimationFrame(() => { requestAnimationFrame(() => { if (n === sizes) sized = false; }); });
  };
  const onSize = (entries: readonly ResizeObserverEntry[]): void => {
    const box = entries.find((e) => e.target === sc)?.contentRect;
    if (box && box.height === 0) { if (!hidden) { hidden = true; kept = top; } return; }
    const shown = hidden;
    hidden = false; resized();
    if (on) { if (shown || !o.held?.()) go(); } else if (shown) sc.scrollTop = kept;
    o.changed?.();
  };
  const touch = (e: Event): void => {
    touched = performance.now();
    if ((e as WheelEvent).deltaY < 0 || UP_KEYS.has((e as KeyboardEvent).key)) upward = touched;
    else if ((e as WheelEvent).deltaY > 0) upward = -Infinity;
  };
  const back = heard('hx:tab', () => { requestAnimationFrame(() => {
    if (!seen(sc) || !sc.clientHeight) return;
    if (on) go(); else read(() => { if (!on && sc.scrollHeight === tall && sc.clientHeight === room) sc.scrollTop = top; });
    o.changed?.();
  }); });
  const released = (): void => {
    if (press === null) return;
    clearTimeout(press); press = null;
    setTimeout(() => { if (on) { go(); o.changed?.(); } }, 0);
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
    toEnd: () => { hidden = false; set(true); upward = -Infinity; go(); o.changed?.(); },
    openAt: (el) => {
      hidden = false; upward = -Infinity;
      sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top - (parseFloat(getComputedStyle(sc).getPropertyValue('--sp-5')) || 0);
      top = sc.scrollTop;
      set(fromEnd(sc) <= STILL);
      o.changed?.();
    },
    grew: () => { if (on) go(); o.changed?.(); },
    release: () => { set(false); top = sc.scrollTop; },
    redraw: (draw) => { const at = sc.scrollTop; draw(); if (on) go(); else { if (sc.scrollTop !== at) sc.scrollTop = at; top = at; } o.changed?.(); },
    disconnect: () => { back(); if (press !== null) clearTimeout(press); sc.removeEventListener('pointerdown', pressed); for (const e of ends) window.removeEventListener(e, released); ro?.disconnect(); sc.removeEventListener('scroll', onScroll); for (const e of touches) sc.removeEventListener(e, touch); }
  };
}
