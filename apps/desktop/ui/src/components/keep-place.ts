/* keepPlace (L-scroll-16): through a resize (the window, the dock or Details changing width), a conversation shown to its end stays
   there, else the element at the view's top (named, focused or first) stays where it stood. WebKitGTK has no scroll anchoring. */
import { read, write } from '../core/frame';

export interface KeepPlaceOpts {
  /** a conversation: at its end (within `slack`) it stays at its end */
  end?: boolean;
  slack?: number;
  /** where the first element in view is looked for, and whose size changes are content changes (default: the scroller's one child) */
  content?: () => Element;
  /** the element the view names as the place (a section it opened at); else the focused element inside, else the first one in view */
  anchor?: () => Element | null;
}
export interface KeepPlace {
  /** read the place again now (after the view scrolled itself to where a reader should be) */
  mark(): void;
  disconnect(): void;
}

const shown = (sc: HTMLElement): boolean => sc.clientHeight > 0 && sc.clientWidth > 0;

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
  /* the place (read on the reader's scrolls and on content changes at one size) and the box it was read in; `own` is where a
     restore left the view, so the scroll it causes is not read as the reader's */
  let known = false, atEnd = false, anchor: Element | null = null, offset = 0, w = -1, h = -1, own = -1, busy = false;
  /* a scroll or a content change is the reader's only in the box the place was read in, with no restore between its read and its write */
  const theirs = (): boolean => shown(sc) && !busy && sc.clientWidth === w && sc.clientHeight === h && sc.scrollTop !== own;
  const mark = (): void => {
    if (!shown(sc)) return;
    known = true; own = -1; w = sc.clientWidth; h = sc.clientHeight;
    atEnd = !!o.end && sc.scrollHeight - sc.scrollTop - sc.clientHeight < slack;
    anchor = null;
    if (atEnd) return;
    const box = sc.getBoundingClientRect();
    const named = o.anchor?.() ?? null, focused = document.activeElement;
    const pick = [named, focused && focused !== sc && sc.contains(focused) ? focused : null].find((e) => {
      if (!e || !sc.contains(e)) return false;
      const r = e.getBoundingClientRect();
      return r.height > 0 && r.bottom > box.top && r.top < box.bottom;
    });
    anchor = pick ?? firstInView(content(), box.top, box.height);
    if (anchor) offset = anchor.getBoundingClientRect().top - box.top;
  };
  /* in a read pass (core/frame.ts): the place is not read again here, so a size that clamps it (a phone's width) gives it back after */
  const restore = (): void => {
    if (!shown(sc)) { w = -1; h = -1; return; }   /* hidden: its next size, shown, is a resize */
    if (!known) { mark(); return; }
    /* only a new width is a resize (the window, the dock, Details); a new height alone (a foot that grows, a theme's type) leaves the view as
       the engine has it, and the place is read again there */
    if (sc.clientWidth === w) { if (!busy && sc.scrollTop !== own) mark(); else h = sc.clientHeight; return; }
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
    write(() => { sc.scrollTop = top; read(() => { own = sc.scrollTop; busy = false; }); });
  };
  const onScroll = (): void => { read(() => { if (theirs()) mark(); }); };
  sc.addEventListener('scroll', onScroll, { passive: true });
  /* the box: put the place back; the content alone at one size (a reply, a list that loads): read the place again, move nothing */
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entries) => {
    const box = entries.some((e) => e.target === sc);
    read(() => { if (box) restore(); else if (theirs()) mark(); });
  }) : null;
  ro?.observe(sc);
  const c = content();
  for (const t of c === sc ? [...sc.children] : [c]) ro?.observe(t);
  read(() => { mark(); });
  return { mark: () => { read(() => { mark(); }); }, disconnect: () => { sc.removeEventListener('scroll', onScroll); ro?.disconnect(); } };
}
