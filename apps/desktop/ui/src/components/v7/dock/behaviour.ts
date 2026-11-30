/* Dock: its behaviour (docs/kit/RULES.md). The still dock's markup already holds its shape (dock.ts); a live dock that changes shape
   writes the new one with `placeDock`, the same variables the markup writes, so both draw a shape one way. State lives in ARIA and data
   attributes. */
import { DOCK_GEOMETRY } from './shape';
import type { NotchShape } from './shape';

const px = (v: number): string => (Math.round(v * 100) / 100) + 'px';
const set = (el: HTMLElement, name: string, v: string): void => { if (el.style.getPropertyValue(name) !== v) el.style.setProperty(name, v); };

/** write a shape on a dock: its box, its row's band (always the row's 72: the compact row stands 12 lower in it, so the band never
    jumps between the two), its end slots, and each item's place (`items[i]` stands where `sh.orbs[i]` says;
    `more` where "N more" goes). Only what changed is written, and nothing is measured */
export function placeDock(d: HTMLElement, sh: NotchShape, items: readonly HTMLElement[], more?: HTMLElement | null, o: { rowH?: number; /** the row's own variables are the live dock's motion's (it draws them on every frame) */ motion?: boolean } = {}): void {
  if (d.dataset['dk'] !== sh.kind) d.dataset['dk'] = sh.kind;
  const geom = sh.w + ',' + sh.h + ',' + sh.R + ',' + sh.F;
  if (d.dataset['geom'] !== geom) d.dataset['geom'] = geom;
  if (d.dataset['pad'] !== String(sh.pad)) d.dataset['pad'] = String(sh.pad);
  const band = o.rowH ?? DOCK_GEOMETRY.row.h;
  set(d, '--dk-w', sh.w + 'px'); set(d, '--dk-h', sh.h + 'px'); set(d, '--dk-row', band + 'px'); set(d, '--dk-panel', (sh.h - sh.rowH) + 'px');
  set(d, '--dk-r', sh.R + 'px'); set(d, '--dk-f', sh.F + 'px');
  const row = d.querySelector<HTMLElement>(':scope > .k7-dock__row');
  if (row && !o.motion) {
    /* a row in a band taller than its own (the compact row in the row's band) stands on its own middle line: down by the difference */
    set(row, '--y', px((band - sh.rowH) / 2));
    if (sh.slot) { set(row, '--dk-slot-x', px(sh.slot.x)); set(row, '--dk-slot-w', px(sh.slot.w)); }
  }
  items.forEach((el, i) => {
    const p = sh.orbs[i]; if (!p) return;
    set(el, '--x', px(p.x)); set(el, '--s', px(p.s)); set(el, '--k', String(p.k));
  });
  if (more && sh.more) { set(more, '--x', px(sh.more.x + sh.more.w / 2)); set(more, '--s', px(sh.more.w)); }
}
