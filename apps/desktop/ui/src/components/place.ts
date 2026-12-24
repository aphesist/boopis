export type Side = 'top' | 'bottom' | 'left' | 'right';
export type Align = 'start' | 'center' | 'end';
export interface Box { left: number; top: number; right: number; bottom: number }
export interface PlaceInput {
  anchor: Box;
  w: number; h: number;
  view: { w: number; h: number };
  side: Side;
  align?: Align | undefined;
  overhang?: number | undefined;
  gap?: number | undefined;
  margin?: number | undefined;
  avoid?: readonly Box[] | undefined;
}
export interface Placement { x: number; y: number; side: Side; align: Align }

export const FLOAT = { gap: 8, margin: 8 };
let floatRead = false;
function readFloat(): void {
  if (floatRead || typeof getComputedStyle !== 'function') return;
  const cs = getComputedStyle(document.documentElement), g = parseFloat(cs.getPropertyValue('--float-gap')), m = parseFloat(cs.getPropertyValue('--float-margin'));
  if (g >= 0) FLOAT.gap = g;
  if (m >= 0) FLOAT.margin = m;
  floatRead = g >= 0 && m >= 0;
}
const OPP: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
const vertical = (s: Side): boolean => s === 'top' || s === 'bottom';
const overlaps = (a: Box, b: Box): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const holds = (a: Box, b: Box): boolean => a.left <= b.left && a.top <= b.top && a.right >= b.right && a.bottom >= b.bottom;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function parsePos(v: string | null | undefined): { side: Side; align: Align } | null {
  const m = /^(top|bottom|left|right)(?:-(start|end|center))?$/.exec(v ?? '');
  return m ? { side: m[1] as Side, align: (m[2] as Align | undefined) ?? 'center' } : null;
}

export function placeRect(i: PlaceInput): Placement {
  const a = i.anchor, w = i.w, h = i.h, m = i.margin ?? FLOAT.margin, align = i.align ?? 'center', over = i.overhang ?? 0;
  const avoid = (i.avoid ?? []).filter((b) => !holds(b, a));
  const cross = (s: Side): number => {
    if (vertical(s)) {
      const x = align === 'start' ? a.left - over : align === 'end' ? a.right - w + over : (a.left + a.right) / 2 - w / 2;
      return clamp(x, m, i.view.w - w - m);
    }
    const y = align === 'start' ? a.top - over : align === 'end' ? a.bottom - h + over : (a.top + a.bottom) / 2 - h / 2;
    return clamp(y, m, i.view.h - h - m);
  };
  const along = (s: Side, c: number): number => {
    const g = i.gap ?? FLOAT.gap;
    let p = s === 'top' ? a.top - g - h : s === 'bottom' ? a.bottom + g : s === 'left' ? a.left - g - w : a.right + g;
    for (let n = 0; n < 8; n++) {
      const r: Box = vertical(s) ? { left: c, right: c + w, top: p, bottom: p + h } : { left: p, right: p + w, top: c, bottom: c + h };
      const hit = avoid.find((b) => overlaps(r, b));
      if (!hit) break;
      p = s === 'top' ? hit.top - g - h : s === 'bottom' ? hit.bottom + g : s === 'left' ? hit.left - g - w : hit.right + g;
    }
    return p;
  };
  const fits = (s: Side, p: number): boolean => (vertical(s) ? p >= m && p + h <= i.view.h - m : p >= m && p + w <= i.view.w - m);
  const room = (s: Side, p: number): number => (vertical(s) ? Math.min(p - m, i.view.h - m - (p + h)) : Math.min(p - m, i.view.w - m - (p + w)));
  let best: { s: Side; p: number; c: number } | null = null;
  for (const s of [i.side, OPP[i.side]]) {
    const c = cross(s), p = along(s, c);
    if (fits(s, p)) { best = { s, p, c }; break; }
    if (!best || room(s, p) > room(best.s, best.p)) best = { s, p, c };
  }
  const b = best as { s: Side; p: number; c: number };
  const lim = vertical(b.s) ? i.view.h - h - m : i.view.w - w - m;
  const p = clamp(b.p, m, Math.max(m, lim));
  return vertical(b.s) ? { x: b.c, y: p, side: b.s, align } : { x: p, y: b.c, side: b.s, align };
}

export function avoidRects(anchor: Element): Box[] {
  const host = anchor.closest('[data-overlay-avoid]');
  const sel = host?.getAttribute('data-overlay-avoid');
  if (!host || !sel) return [];
  const out: Box[] = [];
  for (const el of host.querySelectorAll(sel)) { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) out.push(r); }
  return out;
}

export interface PlaceAtOpts { side: Side; align?: Align | undefined; overhang?: number | undefined; gap?: number | undefined }
export function placeAt(node: HTMLElement, anchor: Element, o: PlaceAtOpts): Placement {
  readFloat();
  node.style.left = '0px'; node.style.top = '0px';
  const r = anchor.getBoundingClientRect(), avoid = avoidRects(anchor);
  let w = node.offsetWidth, h = node.offsetHeight;
  const roomBelow = innerHeight - FLOAT.margin - (r.bottom + FLOAT.gap), roomAbove = r.top - FLOAT.gap - FLOAT.margin;
  if ((o.side === 'top' || o.side === 'bottom') && h > Math.max(roomBelow, roomAbove)) {
    const side: Side = roomAbove > roomBelow ? 'top' : 'bottom';
    node.style.setProperty('--float-room', Math.max(roomAbove, roomBelow) + 'px');
    w = node.offsetWidth; h = node.offsetHeight; o = { ...o, side };
  } else node.style.removeProperty('--float-room');
  const p = placeRect({ anchor: r, w, h, view: { w: innerWidth, h: innerHeight }, side: o.side, align: o.align, overhang: o.overhang, gap: o.gap, avoid });
  node.style.left = p.x + 'px'; node.style.top = p.y + 'px';
  node.dataset['place'] = p.side === 'top' ? 'above' : p.side === 'bottom' ? 'below' : p.side;
  return p;
}
