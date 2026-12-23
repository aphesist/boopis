import { reducedMotion, standardMove } from '../motion';

const CHOSEN = '[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"], [aria-current]:not([aria-current="false"]), [data-selected]';
const STATES = ['aria-checked', 'aria-selected', 'aria-pressed', 'aria-current', 'data-selected'];
const TILE = ':scope > .k7-selmark[data-variant="tile"]';
const WIRED = new WeakSet<HTMLElement>();
let anchors = 0;

const tileOf = (group: Element): HTMLElement | null => group.querySelector<HTMLElement>(TILE);
const pieces = (tile: HTMLElement): HTMLElement[] => [...tile.children] as HTMLElement[];
const anchored = (group: Element): boolean => !group.hasAttribute('data-sel-measure') && typeof CSS !== 'undefined' && CSS.supports('anchor-name', '--a');

function mark(group: HTMLElement, tile: HTMLElement): HTMLElement | null {
  const to = group.querySelector<HTMLElement>(CHOSEN), at = group.querySelector<HTMLElement>('[data-sel-at]');
  if (at === to) return to;
  at?.removeAttribute('data-sel-at'); to?.setAttribute('data-sel-at', '');
  tile.toggleAttribute('data-at', !!to && !tile.hasAttribute('data-measured'));
  tile.dataset['dip'] = tile.dataset['dip'] === 'a' ? 'b' : 'a';
  return to;
}
function measure(group: HTMLElement, tile: HTMLElement, to: HTMLElement): void {
  const g = group.getBoundingClientRect(), r = to.getBoundingClientRect();
  const x = r.left - g.left - group.clientLeft + group.scrollLeft, y = r.top - g.top - group.clientTop + group.scrollTop;
  tile.style.width = 'calc(' + String(r.width) + 'px + 2 * var(--sel-pad))';
  tile.style.height = 'calc(' + String(r.height) + 'px + 2 * var(--sel-pad))';
  tile.style.transform = 'translate(' + String(x) + 'px, ' + String(y) + 'px)';
  tile.setAttribute('data-at', '');
}

export function sync(group: HTMLElement): void {
  const tile = tileOf(group);
  if (!tile) return;
  const was = tile.hasAttribute('data-at'), from = pieces(tile).map((p) => p.getBoundingClientRect());
  for (const p of pieces(tile)) for (const a of p.getAnimations()) a.cancel();
  mark(group, tile);
  const to = group.querySelector<HTMLElement>('[data-sel-at]');
  if (!to) return;
  if (tile.hasAttribute('data-measured')) measure(group, tile, to);
  tile.setAttribute('data-at', '');
  const now = pieces(tile).map((p) => p.getBoundingClientRect());
  if (!was || reducedMotion()) { for (const p of pieces(tile)) standardMove(p, null); return; }
  pieces(tile).forEach((p, i) => {
    const a = from[i], b = now[i];
    if (!a || !b || (a.left === b.left && a.top === b.top && a.width === b.width)) return;
    const k = i === 1 && b.width > 0 ? ' scaleX(' + String(a.width / b.width) + ')' : '';
    standardMove(p, [{ transform: 'translate(' + String(a.left - b.left) + 'px, ' + String(a.top - b.top) + 'px)' + k }, { transform: 'none' }]);
  });
}

export function wireTile(tile: HTMLElement): void {
  const group = tile.parentElement;
  if (!group) return;
  group.append(tile);
  const measured = !anchored(group);
  tile.toggleAttribute('data-measured', measured);
  const to = mark(group, tile);
  tile.toggleAttribute('data-at', !!to && !measured);
  if (to && measured) measureWhenPlaced(group);
  if (WIRED.has(group)) return;
  WIRED.add(group);
  group.setAttribute('data-sel-group', '');
  group.style.setProperty('--sel-anchor', '--k7-sel-' + String(++anchors));
  let pending = false;
  group.addEventListener('ui:change', (e) => { pending = true; queueMicrotask(() => { pending = false; if (!e.defaultPrevented) sync(group); }); });
  new MutationObserver(() => { const t = tileOf(group); if (!pending && t) mark(group, t); }).observe(group, { subtree: true, attributes: true, attributeFilter: STATES });
}
function measureWhenPlaced(group: HTMLElement, tries = 30): void {
  requestAnimationFrame(() => {
    const tile = tileOf(group), to = group.querySelector<HTMLElement>('[data-sel-at]');
    if (!tile || !to) return;
    if (group.isConnected) { measure(group, tile, to); return; }
    if (tries > 1) measureWhenPlaced(group, tries - 1);
  });
}
