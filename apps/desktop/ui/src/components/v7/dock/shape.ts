/* The dock's shape: one pure function from what the dock holds to where everything is (the owner's "badly drawn" dock, 29 November).
   The notch's width, height, corner and shoulders, and where each orb, "N more" and the end slot stand, come from the count, the
   geometry's constants and the state alone: never from a measured element, which may not have painted yet. The same input always
   gives the same shape, and every renderer draws it this way (the kit's still dock, the app's live one, the lab).

   - The orbs are one group on the notch's centre axis, with the same padding on both sides.
   - The end slots are of a fixed width, one on each side of the orbs: "N more" in the left one, and in the right one a hovered
     bot's name and state, or the ask pill. The orbs never leave the axis, so a hover never moves the orb under the pointer.
   - A hover grows the orb in place (a scale about its own centre); its neighbours do not move.
   - Open, the notch is the open width and the panel's height: a bot's card is as tall as its lines, the asks are the one open size. */

export const DOCK_GEOMETRY = {
  row: { w: 640, h: 72, R: 30, F: 30, pad: 30, orb: 40, grow: [52, 46] as const, gap: 14, slot: 110, more: 56 },
  compact: { w: 380, h: 48, R: 24, F: 24, pad: 24, orb: 24, grow: null, gap: 8, slot: 64, more: 40 },
  open: { w: 640, h: 432, R: 30, F: 30, pad: 8, orb: 40, grow: [52, 46] as const, gap: 14, slot: 110, more: 56 },
  /** a bot's card: its head, up to `lines` messages of one line each, its composer, `foot` over the row */
  card: { head: 36, line: 28, lines: 4, composer: 40, inset: 8, gap: 8, foot: 12 }
} as const;
export type DockKind = 'row' | 'compact' | 'open';

/** the hovered orb's size in the row: a gentle growth in place (46 of 40), never a spread that moves its neighbours */
export const HOVER_SIZE = DOCK_GEOMETRY.row.grow[1];

export interface NotchInput {
  kind: DockKind;
  /** the orbs the row shows */
  n: number;
  /** "N more" (in the left end slot) */
  more?: boolean;
  /** the right end slot is drawn (the ask pill, or a hovered bot's name and state): the row and compact only. "N more" draws both too */
  slot?: boolean;
  /** the hovered orb's index in the row, -1 for none */
  hover?: number;
  /** "Grow bots on hover" (the owner's setting); never in the compact row */
  grow?: boolean;
  /** the most the notch may take, in px (the room between the bars); the open width is at most this */
  room?: number;
  /** open: the panel's height and the row under it (a card's `cardHeight`, the asks the open size) */
  openH?: number;
  /** the end slots' width: what their words take (`dockLabels`, from the words and the fonts, never a laid-out element); the
      geometry's `slot` without it */
  slotW?: number;
  /** "N more"'s width, the same way; the geometry's `more` without it */
  moreW?: number;
}
export interface NotchShape {
  kind: DockKind;
  /** the notch's body, flares excluded */
  w: number; h: number; R: number; F: number;
  /** the row's band at the notch's foot */
  rowH: number; pad: number; gap: number; orb: number;
  /** each orb: its centre's offset from the axis, its drawn size, its scale (1, or the hover's growth) */
  orbs: { x: number; s: number; k: number }[];
  /** "N more": its left edge's offset from the axis and its width */
  more: { x: number; w: number } | null;
  /** the end slots: the right one's left edge's offset from the axis, and their width (the left one mirrors it: its right edge at -x) */
  slot: { x: number; w: number } | null;
}

/** an even number of px at most `v` (the notch's halves are whole pixels, so the axis and every orb's centre are too) */
const even = (v: number): number => 2 * Math.floor(v / 2);

/** the end slots' room left for a hovered bot's words in a row of `n` orbs: what the room leaves either side */
export function slotRoomLeft(n: number, room: number): number {
  const g = DOCK_GEOMETRY.row, group = n * g.orb + Math.max(0, n - 1) * g.gap;
  return Math.max(0, Math.floor((Math.min(room, g.w) - 2 * g.pad - group) / 2 - g.gap));
}

/** a bot's card's height (the open notch) for `lines` messages and whether it carries an ask (an ask is the one open size: its
    words and command are not one line) */
export function cardHeight(lines: number, ask: boolean): number {
  const c = DOCK_GEOMETRY.card;
  if (ask) return DOCK_GEOMETRY.open.h;
  const n = Math.max(1, Math.min(c.lines, lines));   /* no messages yet: one quiet line */
  return DOCK_GEOMETRY.row.h + c.inset + c.head + c.gap + n * c.line + c.gap + c.composer + c.foot;
}

/** the shape: see the head of this file */
export function notchShape(i: NotchInput): NotchShape {
  const open = i.kind === 'open';
  const g = DOCK_GEOMETRY[i.kind === 'compact' ? 'compact' : 'row'], o = DOCK_GEOMETRY.open;
  const n = Math.max(0, i.n | 0);
  const items: number[] = Array<number>(n).fill(g.orb);
  const group = items.reduce((a, b) => a + b, 0) + Math.max(0, items.length - 1) * g.gap;
  const slot = !open && (!!i.slot || !!i.more);
  const SW = Math.ceil(i.slotW ?? g.slot), MW = Math.ceil(i.moreW ?? g.more);
  const room = i.room && i.room > 0 ? i.room : open ? o.w : g.w;
  const w = open ? even(Math.min(o.w, room)) : 2 * g.pad + group + (slot ? 2 * (g.gap + SW) : 0);
  const h = open ? Math.max(DOCK_GEOMETRY.row.h, Math.round(i.openH ?? o.h)) : g.h;
  const hov = i.kind !== 'compact' && i.grow !== false && i.hover != null ? i.hover : -1;
  let at = -group / 2;
  const orbs = items.slice(0, n).map((s, k) => { const c = at + s / 2; at += s + g.gap; return { x: c, s, k: k === hov ? HOVER_SIZE / g.orb : 1 }; });
  /* "N more" against the orbs in the left end slot, as far from the first orb as the right slot's content from the last */
  const more = i.more ? { x: -group / 2 - g.gap - MW, w: MW } : null;
  return {
    kind: i.kind, w, h, R: open ? o.R : g.R, F: open ? o.F : g.F, rowH: g.h, pad: g.pad, gap: g.gap, orb: g.orb,
    orbs, more, slot: slot ? { x: group / 2 + g.gap, w: SW } : null
  };
}

/** how many of `total` bots the row shows, and how many "N more" counts: the most whose row (with both end slots: "N more" takes the
    left one) fits
    the room; at least one. Counted in the row's geometry in every state, so the compact row and the open one show the same bots */
export function fitRow(total: number, room: number, slotW?: number): { shown: number; more: number } {
  if (total <= 0) return { shown: 0, more: 0 };
  const width = (n: number): number => notchShape({ kind: 'row', n, slot: true, ...(slotW != null ? { slotW } : {}) }).w;
  const max = Math.min(room, DOCK_GEOMETRY.row.w);
  let n = total;
  while (n > 1 && width(n) > max) n--;
  return { shown: n, more: total - n };
}
