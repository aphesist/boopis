import { read, write } from '../core/frame';

export interface KeepPlaceOpts {
  end?: boolean;
  slack?: number;
  content?: () => Element;
  anchor?: () => Element | null;
  hold?: () => boolean;
}
export interface KeepPlace {
  mark(): void;
  disconnect(): void;
}

const shown = (sc: HTMLElement): boolean => sc.clientHeight > 0 && sc.clientWidth > 0;

function userScrolls(sc: HTMLElement): { now(): boolean; off(): void } {
  let at = -Infinity;
  const touch = (): void => { at = performance.now(); };
  const evs = ['wheel', 'keydown', 'pointerdown', 'touchstart'] as const;
  for (const e of evs) sc.addEventListener(e, touch, { passive: true });
  return { now: () => performance.now() - at < 700, off: () => { for (const e of evs) sc.removeEventListener(e, touch); } };
}

function firstInView(root: Element, top: number, height: number): Element | null {
  let at: Element = root;
  for (let depth = 0; depth < 6; depth++) {
    const kids = [...at.children].filter((k) => !(k instanceof HTMLElement) || k.offsetParent !== null || getComputedStyle(k).position === 'fixed');
    const next = kids.find((k) => k.getBoundingClientRect().bottom > top + 1);
    if (!next) return at === root ? null : at;
    at = next;
    if (next.getBoundingClientRect().height <= height / 2) return next;
  }
  return at;
}

// HAZARD: WebKitGTK has no scroll anchoring: content that grows above the view moves what the reader is on.
export function keepPlace(sc: HTMLElement, o: KeepPlaceOpts = {}): KeepPlace {
  const slack = o.slack ?? 48;
  const content = (): Element => o.content?.() ?? (sc.childElementCount === 1 && sc.firstElementChild ? sc.firstElementChild : sc);
  const user = userScrolls(sc);
  let known = false, atEnd = false, last = 0, anchor: Element | null = null, offset = 0, w = -1, h = -1, own = -1, busy = false, named = true;
  const mark = (): void => {
    if (!shown(sc)) return;
    known = true; own = -1; last = sc.scrollTop; w = sc.clientWidth; h = sc.clientHeight;
    atEnd = !!o.end && sc.scrollHeight - sc.scrollTop - sc.clientHeight < slack;
    anchor = null;
    if (atEnd) return;
    const box = sc.getBoundingClientRect(), focused = document.activeElement;
    const pick = [named ? o.anchor?.() ?? null : null, focused && focused !== sc && sc.contains(focused) ? focused : null].find((e) => {
      if (!e || !sc.contains(e)) return false;
      const r = e.getBoundingClientRect();
      return r.height > 0 && r.bottom > box.top && r.top < box.bottom;
    });
    anchor = pick ?? firstInView(content(), box.top, box.height);
    if (anchor) offset = anchor.getBoundingClientRect().top - box.top;
  };
  const onScroll = (): void => {
    const theirs = user.now();
    read(() => {
      const was = last; last = sc.scrollTop;
      if (!shown(sc)) return;
      if (theirs) { named = false; busy = false; mark(); return; }
      if (busy || sc.clientWidth !== w || sc.clientHeight !== h || sc.scrollTop === own) return;
      if (atEnd && sc.scrollHeight - sc.scrollTop - sc.clientHeight >= slack && sc.scrollTop >= was) return;
      if (o.hold?.()) return;
      mark();
    });
  };
  const restore = (): void => {
    if (!shown(sc)) { known = false; w = -1; h = -1; return; }
    if (!known) { mark(); return; }
    if (o.hold?.()) { w = sc.clientWidth; h = sc.clientHeight; return; }
    if (sc.clientWidth === w) { if (!busy && sc.scrollTop !== own && !atEnd) mark(); else h = sc.clientHeight; return; }
    w = sc.clientWidth; h = sc.clientHeight;
    let to: number | null = null;
    if (atEnd) { if (sc.scrollHeight - sc.scrollTop - sc.clientHeight > 0.5) to = sc.scrollHeight; }
    else if (anchor?.isConnected) {
      const d = anchor.getBoundingClientRect().top - sc.getBoundingClientRect().top - offset;
      if (Math.abs(d) >= 1) to = sc.scrollTop + d;
    }
    if (to === null) return;
    const top = to;
    busy = true;
    write(() => { if (!busy) return; sc.scrollTop = top; read(() => { own = sc.scrollTop; busy = false; }); });
  };
  sc.addEventListener('scroll', onScroll, { passive: true });
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entries) => {
    const box = entries.some((e) => e.target === sc);
    read(() => {
      if (box) { restore(); return; }
      if (shown(sc) && !busy && !o.hold?.() && sc.clientWidth === w && sc.clientHeight === h && sc.scrollTop !== own && !atEnd) mark();
    });
  }) : null;
  ro?.observe(sc);
  const c = content();
  for (const t of c === sc ? [...sc.children] : [c]) ro?.observe(t);
  read(() => { mark(); });
  return { mark: () => { read(() => { mark(); }); }, disconnect: () => { sc.removeEventListener('scroll', onScroll); user.off(); ro?.disconnect(); } };
}
