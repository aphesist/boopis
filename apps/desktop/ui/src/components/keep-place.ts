/* keepPlace (L-scroll-16): through a resize (the window, the dock or Details changing width), a conversation shown to its end stays
   there, else the element at the view's top (named, focused or first) stays where it stood. WebKitGTK has no scroll anchoring. */
import { read, write } from '../core/frame';

export interface KeepPlaceOpts {
  /** a conversation: at its end (within `slack`) it stays at its end */
  end?: boolean;
  slack?: number;
  /** where the first element in view is looked for, and whose size changes are content changes (default: the scroller's one child) */
  content?: () => Element;
  /** the element the view names as the place (a section it opened at), until the reader's first own scroll; else the focused one, else the
   *  first in view */
  anchor?: () => Element | null;
  /** true while the view's own follow holds the end (the session's, in the frame a reply grows): the place is left to it */
  hold?: () => boolean;
}
export interface KeepPlace {
  /** read the place again: a view calls it right after it places itself (a divider centred, a field brought into view) */
  mark(): void;
  disconnect(): void;
}

const shown = (sc: HTMLElement): boolean => sc.clientHeight > 0 && sc.clientWidth > 0;

/** whether the person moved `sc` just now (a wheel, a key, a press or a drag on it), as against the view or the engine scrolling it */
function userScrolls(sc: HTMLElement): { now(): boolean; off(): void } {
  let at = -Infinity;
  const touch = (): void => { at = performance.now(); };
  const evs = ['wheel', 'keydown', 'pointerdown', 'touchstart'] as const;
  for (const e of evs) sc.addEventListener(e, touch, { passive: true });
  return { now: () => performance.now() - at < 700, off: () => { for (const e of evs) sc.removeEventListener(e, touch); } };
}

/** the first element in view: down from the content, the first child whose foot is below the view's top, until one fits the view */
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

export function keepPlace(sc: HTMLElement, o: KeepPlaceOpts = {}): KeepPlace {
  const slack = o.slack ?? 48;
  const content = (): Element => o.content?.() ?? (sc.childElementCount === 1 && sc.firstElementChild ? sc.firstElementChild : sc);
  const user = userScrolls(sc);
  /* the place and the box it was read in; `own` is where a restore left the view, so the scroll that causes is not read as the reader's;
     `named` holds until the reader's first own scroll */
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
  /* a scroll the reader made wins over the stored place and the named section, whatever the box is doing; one the view or the engine made
     is read only in the box the place was read in, never between a restore's read and its write, and never takes a conversation off its end */
  const onScroll = (): void => {
    const theirs = user.now();
    read(() => {
      const was = last; last = sc.scrollTop;
      if (!shown(sc)) return;
      if (theirs) { named = false; busy = false; mark(); return; }
      if (busy || sc.clientWidth !== w || sc.clientHeight !== h || sc.scrollTop === own) return;
      /* a scroll down past the end (a smooth one on its way) keeps the end; one up and away (a focus bringing a mention into view) is a new place */
      if (atEnd && sc.scrollHeight - sc.scrollTop - sc.clientHeight >= slack && sc.scrollTop >= was) return;
      if (o.hold?.()) return;   /* the end is followed by the view: no walk of the turns on every streaming frame */
      mark();
    });
  };
  /* in a read pass (core/frame.ts): the place is not read again here, so a size that clamps it (a phone's width) gives it back after */
  const restore = (): void => {
    if (!shown(sc)) { known = false; w = -1; h = -1; return; }   /* hidden: the place goes; shown again, the view places itself first */
    if (!known) { mark(); return; }   /* the observer's first report (at mount, or shown again) moves nothing */
    if (o.hold?.()) { w = sc.clientWidth; h = sc.clientHeight; return; }
    /* only a new width is a resize (the window, the dock, Details); a new height alone (a foot that grows, a theme's type) leaves the view as
       the engine has it, and the place is read again there */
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
  /* the box: put the place back; the content alone at one size (a reply, a list that loads): read the place again, move nothing */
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
