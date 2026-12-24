import { chip } from '../chip/chip';
import { statusWord } from '../status-word/status-word';
import type { StatusTone } from '../status-word/status-word';
import { attrs, esc, glyph, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

export interface Tile {
  label: string; value: string; icon?: U<string>; leadHTML?: U<string>; chosen?: U<boolean>; colour?: U<string>;
  word?: U<{ text: string; tone?: U<StatusTone> }>;
  opens?: U<boolean>;
}
export interface TilesOpts {
  variant?: U<'goals' | 'bots' | 'labs'>; tiles: readonly Tile[]; label: string;
  compact?: U<boolean>;
  enter?: U<number>;
  head?: U<string>; headEndHTML?: U<string>;
  max?: U<number>;
  action?: U<{ label: string; on?: U<boolean>; value?: U<string> }>; note?: U<string>;
  attrs?: U<Attrs>;
}
function labs(o: TilesOpts): string {
  const cells = o.tiles.map((t, i) => '<button class="k7-reset k7-tiles__lab"' + partAttrs('LabTile', { type: 'button', 'data-value': t.value, 'aria-expanded': t.opens ? String(!!t.chosen) : null, style: '--i:' + String(o.compact ? Math.floor(i / 3) : i) }) + '>' +
    '<span class="k7-tiles__lead" aria-hidden="true">' + (t.leadHTML ?? '<span class="k7-tiles__ic">' + glyph(t.icon ?? 'dot') + '</span>') + '</span>' +
    '<span class="k7-tiles__name">' + esc(t.label) + '</span>' +
    (t.word ? statusWord({ text: t.word.text, tone: t.word.tone }) : o.compact ? '' : '<span class="k7-tiles__noword" aria-hidden="true"></span>') + '</button>').join('');
  return '<div class="k7-tiles"' + kitAttrs('Tiles', { role: 'group', 'aria-label': o.label, 'data-variant': 'labs', 'data-compact': o.compact ? '' : null, 'data-enter': o.enter != null ? '' : null, style: o.enter != null ? '--enter-at:' + String(o.enter) : null, ...(o.attrs ?? {}) }) + '>' +
    '<div class="k7-tiles__grid" style="--n:' + String(Math.max(1, Math.min(o.tiles.length, o.compact ? 3 : 4))) + '">' + cells + '</div></div>';
}
export function tiles(o: TilesOpts): string {
  const v = o.variant ?? 'goals';
  if (v === 'labs') return labs(o);
  const action = o.action ?? { label: 'Next' };
  const cells = o.tiles.map((t) => v === 'bots'
    ? '<div class="k7-tiles__bot"' + partAttrs('TileBot', { 'data-value': t.value }) + '>' + (t.leadHTML ?? '') + chip({ label: t.label, attrs: { tabindex: '-1', 'aria-disabled': 'true', 'data-static': '' } }) + '</div>'
    : '<button class="k7-reset k7-tiles__tile"' + partAttrs('Tile', { type: 'button', 'aria-pressed': String(!!t.chosen), 'data-value': t.value, style: t.colour ? '--tile-bot:' + t.colour : null }) + '>' +
      '<span class="k7-tiles__lead" aria-hidden="true">' + (t.chosen && t.leadHTML ? t.leadHTML : '<span class="k7-tiles__ic">' + glyph(t.icon ?? 'dot') + '</span>') + '</span><span class="k7-tiles__name">' + esc(t.label) + '</span></button>').join('');
  const n = o.tiles.filter((t) => t.chosen).length;
  return '<div class="k7-tiles k7-block"' + kitAttrs('Tiles', { role: 'group', 'aria-label': o.label, 'data-variant': v, 'data-max': v === 'goals' ? String(o.max ?? 3) : null, 'data-sq': '', 'data-sq-mode': 'frame', ...(o.attrs ?? {}) }) + '>' +
    (v === 'goals' && o.head ? '<div class="k7-tiles__head"><span class="k7-ell">' + esc(o.head) + '</span>' + (o.headEndHTML ? '<span class="k7-tiles__free">' + o.headEndHTML + '</span>' : '') + '</div>' : '') +
    '<div class="k7-tiles__grid">' + cells + '</div>' +
    '<div class="k7-tiles__foot">' + chip({ label: action.label, variant: 'answer', chosen: action.on !== false, attrs: { 'data-tiles-act': action.value ?? 'next', 'data-value': action.value ?? 'next', ...(action.on === false ? { 'aria-disabled': 'true' } : {}) } }) +
    '<span class="k7-tiles__note"' + attrs({ 'aria-live': v === 'goals' ? 'polite' : null }) + '>' + esc(o.note ?? (v === 'goals' ? String(n) + ' of ' + String(o.max ?? 3) : '')) + '</span></div></div>';
}

export const contract = defineContract<TilesOpts>({
  name: 'Tiles',
  folder: 'tiles',
  layer: 'block',
  summary: 'A Block of three columns: goals to pick, up to three, each becoming its bot once chosen; or bots, each over a chip of its job. A foot with one action. Or labs: a grid of tiles, each a lab\'s mark, its name and a status word.',
  exports: ['tiles'],
  props: {
    variant: 'goals (the default: tiles to pick), bots (a bot over its job), labs (a lab\'s mark, name and status word)',
    tiles: 'each tile: its words, its value, its glyph or lead, chosen, the colour it takes once chosen; labs: its status word, and whether it opens something in place',
    compact: 'labs: a mark beside its name, three across',
    enter: 'labs: stagger the tiles in, the first at this place in the page\'s order',
    label: 'the group\'s accessible name',
    head: 'goals: the head line',
    headEndHTML: 'goals: what stands at the head\'s end (the bots still free)',
    max: 'goals: how many may be chosen (3)',
    action: 'the foot\'s chip: its words, on once it can be pressed, its value (goals and bots)',
    note: 'the quiet words at the foot\'s end ("2 of 3" unless said)',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: ['ui:change'],
  states: ['aria-pressed', 'data-variant', 'data-max', 'aria-disabled', 'aria-expanded', 'data-compact', 'data-enter'],
  parts: ['Tile', 'TileBot', 'LabTile', 'k7-tiles__head', 'k7-tiles__foot', 'k7-tiles__noword'],
  tokens: [
    '--accent', '--bg-3', '--bg-4', '--hover', '--ctl', '--ctl-s', '--dur-1', '--dur-2', '--dur-out', '--ease-out', '--ease-sharp', '--fill-2',
    '--focus-w', '--fs-l', '--fs-m', '--fs-s', '--fs-xs', '--gap-row', '--gap-s', '--hl', '--hover-ctl', '--icon', '--icon-s', '--lh-l',
    '--lh-m', '--lh-xs', '--line', '--pad-block', '--pad-chip', '--r-bubble', '--r-card', '--r-pill', '--shadow-inline', '--sp-1',
    '--sp-2', '--sp-3', '--sp-4', '--sp-6', '--stagger', '--text', '--text-dim', '--text-strong', '--tile-h'
  ],
  a11y: 'A group named by its label; a goal is a toggle button (aria-pressed), and a goal past the most that may be chosen is refused; the count is a polite live region. A lab tile is a button named by its name and word; one that opens something says so with aria-expanded.',
  boards: ['O-B02', 'O-B03', 'O-B03b']
});
