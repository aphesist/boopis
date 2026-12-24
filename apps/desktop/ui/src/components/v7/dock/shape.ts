export const DOCK_GEOMETRY = {
  row: { w: 640, h: 72, R: 30, F: 30, pad: 30, orb: 40, grow: [52, 46] as const, gap: 14, slot: 110, more: 56 },
  compact: { w: 380, h: 48, R: 24, F: 24, pad: 24, orb: 24, grow: null, gap: 8, slot: 64, more: 40 },
  open: { w: 640, h: 432, R: 30, F: 30, pad: 8, orb: 40, grow: [52, 46] as const, gap: 14, slot: 110, more: 56 },
  card: { head: 36, line: 28, lines: 4, composer: 40, inset: 8, gap: 8, foot: 12 }
} as const;
export type DockKind = 'row' | 'compact' | 'open';

export const HOVER_SIZE = DOCK_GEOMETRY.row.grow[1];

export interface NotchInput {
  kind: DockKind;
  n: number;
  more?: boolean;
  slot?: boolean;
  hover?: number;
  grow?: boolean;
  room?: number;
  openH?: number;
  slotW?: number;
  moreW?: number;
}
export interface NotchShape {
  kind: DockKind;
  w: number; h: number; R: number; F: number;
  rowH: number; pad: number; gap: number; orb: number;
  orbs: { x: number; s: number; k: number }[];
  more: { x: number; w: number } | null;
  slot: { x: number; w: number } | null;
}

const even = (v: number): number => 2 * Math.floor(v / 2);

export function slotRoomLeft(n: number, room: number): number {
  const g = DOCK_GEOMETRY.row, group = n * g.orb + Math.max(0, n - 1) * g.gap;
  return Math.max(0, Math.floor((Math.min(room, g.w) - 2 * g.pad - group) / 2 - g.gap));
}

export function cardHeight(lines: number, ask: boolean): number {
  const c = DOCK_GEOMETRY.card;
  if (ask) return DOCK_GEOMETRY.open.h;
  const n = Math.max(1, Math.min(c.lines, lines));
  return DOCK_GEOMETRY.row.h + c.inset + c.head + c.gap + n * c.line + c.gap + c.composer + c.foot;
}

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
  const more = i.more ? { x: -group / 2 - g.gap - MW, w: MW } : null;
  return {
    kind: i.kind, w, h, R: open ? o.R : g.R, F: open ? o.F : g.F, rowH: g.h, pad: g.pad, gap: g.gap, orb: g.orb,
    orbs, more, slot: slot ? { x: group / 2 + g.gap, w: SW } : null
  };
}

export function fitRow(total: number, room: number, slotW?: number): { shown: number; more: number } {
  if (total <= 0) return { shown: 0, more: 0 };
  const width = (n: number): number => notchShape({ kind: 'row', n, slot: true, ...(slotW != null ? { slotW } : {}) }).w;
  const max = Math.min(room, DOCK_GEOMETRY.row.w);
  let n = total;
  while (n > 1 && width(n) > max) n--;
  return { shown: n, more: total - n };
}
