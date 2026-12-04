/* SelectedMark's tile (Q-10 A): one per group, under the items, anchored at rest to the chosen item by CSS (no reads on reflow). A move
   slides two caps and slides and stretches a middle, by transform alone, so the corners stay round as the width changes. */
import { reducedMotion, standardMove } from '../motion';

const CHOSEN = '[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"], [aria-current]:not([aria-current="false"]), [data-selected]';
const STATES = ['aria-checked', 'aria-selected', 'aria-pressed', 'aria-current', 'data-selected'];
const TILE = ':scope > .k7-selmark[data-variant="tile"]';
let anchors = 0;

const tileOf = (group: Element): HTMLElement | null => group.querySelector<HTMLElement>(TILE);
const pieces = (tile: HTMLElement): HTMLElement[] => [...tile.children] as HTMLElement[];

/** the tile goes to the chosen item at once (an item marked from code, a redraw); no item chosen, no tile. Writes only */
function place(group: HTMLElement, tile: HTMLElement): HTMLElement | null {
  const to = group.querySelector<HTMLElement>(CHOSEN), at = group.querySelector<HTMLElement>('[data-sel-at]');
  if (at !== to) { at?.removeAttribute('data-sel-at'); to?.setAttribute('data-sel-at', ''); }
  tile.toggleAttribute('data-at', !!to);
  return to;
}

/** slide a group's tile to its chosen item from where it is seen now (also mid-move): read every piece, place, read again, then move
    each piece from the old box to the new one on the standard motion. A tile that was hidden appears where it lands */
export function sync(group: HTMLElement): void {
  const tile = tileOf(group);
  if (!tile) return;
  const was = tile.hasAttribute('data-at'), from = pieces(tile).map((p) => p.getBoundingClientRect());
  for (const p of pieces(tile)) for (const a of p.getAnimations()) a.cancel();
  if (!place(group, tile)) return;
  const to = pieces(tile).map((p) => p.getBoundingClientRect());
  /* the pieces fade, not the tile, which holds the alpha */
  if (!was || reducedMotion()) { for (const p of pieces(tile)) standardMove(p, null); return; }
  pieces(tile).forEach((p, i) => {
    const a = from[i], b = to[i];
    if (!a || !b || !b.width) return;
    const k = i === 1 ? ' scaleX(' + String(a.width / b.width) + ')' : '';
    if (a.left === b.left && a.top === b.top && a.width === b.width) return;
    standardMove(p, [{ transform: 'translate(' + String(a.left - b.left) + 'px, ' + String(a.top - b.top) + 'px)' + k }, { transform: 'none' }]);
  });
}

/** a tile: placed now, slid on a choice (ui:change, not cancelled; read at the input), and placed at once when code marks an item */
export function wireTile(tile: HTMLElement): void {
  const group = tile.parentElement;
  if (!group) return;
  group.style.setProperty('--sel-anchor', '--k7-sel-' + String(++anchors));
  group.append(tile);
  place(group, tile);
  /* while a choice waits for its slide, the observer leaves the tile where it is seen, so the slide starts from there */
  let pending = false;
  group.addEventListener('ui:change', (e) => { pending = true; queueMicrotask(() => { pending = false; if (!e.defaultPrevented) sync(group); }); });
  new MutationObserver(() => { if (!pending) place(group, tile); }).observe(group, { subtree: true, attributes: true, attributeFilter: STATES });
}
