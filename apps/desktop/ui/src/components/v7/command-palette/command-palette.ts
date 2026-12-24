import { field } from '../field/field';
import { kbd } from '../kbd/kbd';
import { scrollFrame } from '../scroll-frame/scroll-frame';
import { statusWord } from '../status-word/status-word';
import { attrs, esc, glyph, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

export interface CommandPaletteRow {
  value: string;
  label: string; meta?: U<string>;
  trail?: U<string>; attn?: U<boolean>;
  icon?: U<string>; leadHTML?: U<string>;
  keys?: U<string>; attrs?: U<Attrs>;
}
export interface CommandPaletteGroup { label: string; rows: readonly CommandPaletteRow[] }
export interface CommandPaletteListOpts {
  id: string;
  groups: readonly CommandPaletteGroup[]; active?: U<number>;
  query?: U<string>;
  empty?: U<string>;
}
export interface CommandPaletteOpts extends CommandPaletteListOpts {
  label: string; placeholder: string; value?: U<string>; attrs?: U<Attrs>;
}

function marked(label: string, q: string): string {
  const w = q.split(/\s+/).filter(Boolean)[0];
  const i = w ? label.toLowerCase().indexOf(w.toLowerCase()) : -1;
  if (!w || i < 0) return esc(label);
  return esc(label.slice(0, i)) + '<mark class="k7-cpal__hit">' + esc(label.slice(i, i + w.length)) + '</mark>' + esc(label.slice(i + w.length));
}
export function commandPaletteList(o: CommandPaletteListOpts): string {
  const active = o.active ?? 0;
  let n = 0;
  const body = o.groups.filter((g) => g.rows.length).map((g) => '<div class="k7-cpal__head" role="presentation"' + attrs({ 'data-key': 'g-' + g.label }) + '>' + esc(g.label) + '</div>' + g.rows.map((r) => {
    const i = n++;
    return '<div class="k7-cpal__row"' + partAttrs('CommandPaletteRow', { role: 'option', id: o.id + '-' + i, 'data-i': String(i), 'data-value': r.value, 'aria-selected': String(i === active), 'data-key': 'r-' + r.value, ...(r.attrs ?? {}) }) + '>' +
      '<span class="k7-cpal__lead" aria-hidden="true">' + (r.leadHTML ?? glyph(r.icon)) + '</span>' +
      '<span class="k7-cpal__label">' + marked(r.label, o.query ?? '') + '</span>' +
      (r.meta ? ' <span class="k7-cpal__meta">' + esc(r.meta) + '</span>' : '') +
      (r.trail ? ' ' + statusWord({ text: r.trail, tone: r.attn ? 'owe' : 'neutral' }) : '') +
      (r.keys ? kbd({ keys: r.keys }) : '') + '</div>';
  }).join('')).join('');
  return n ? body : '<p class="k7-cpal__empty" role="status" data-key="empty">' + esc(o.empty ?? 'Nothing matches.') + '</p>';
}
export function commandPalette(o: CommandPaletteOpts): string {
  const rows = o.groups.reduce((a, g) => a + g.rows.length, 0);
  const list = rows ? { role: 'listbox', 'aria-label': 'Results' } : {};
  return '<div class="k7-cpal"' + kitAttrs('CommandPalette', { role: 'dialog', 'aria-modal': 'true', 'aria-label': o.label, 'data-sq': '', 'data-sq-mode': 'surface', ...(o.attrs ?? {}) }) + '>' +
    field({ id: o.id + '-input', kind: 'search', ariaLabel: o.label, placeholder: o.placeholder, value: o.value, keys: 'esc',
      attrs: { role: 'combobox', 'aria-expanded': 'true', 'aria-controls': o.id + '-list', 'aria-autocomplete': 'list', 'aria-activedescendant': rows ? o.id + '-' + String(o.active ?? 0) : null, autocomplete: 'off', spellcheck: 'false' } }) +
    scrollFrame({ ground: 'float', class: 'k7-cpal__frame', body: commandPaletteList(o), attrs: { class: 'k7-cpal__list', id: o.id + '-list', ...list } }) + '</div>';
}

export const contract = defineContract<CommandPaletteOpts>({
  name: 'CommandPalette',
  folder: 'command-palette',
  layer: 'surface',
  summary: 'mod+K\'s search over sessions, bots and commands: a search Field over one list of rows under group heads, the row the keys are on named by the field. `commandPaletteList` draws the rows again as the query changes.',
  exports: ['commandPalette', 'commandPaletteList'],
  props: {
    id: 'the ids its parts are named by (<id>-input, <id>-list, <id>-<n>)',
    groups: 'its groups, each a head and its rows (a value, a label, a meta word, a trail word, a glyph or lead, keys)',
    active: 'the row the keys are on, counted over every group',
    query: 'the words typed: the first is marked in a label',
    empty: 'the one line where no row matches',
    label: 'its accessible name',
    placeholder: 'the field\'s placeholder',
    value: 'what the field holds',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: ['ui:select'],
  states: ['aria-selected (the row the keys are on)', 'aria-activedescendant (on the field)'],
  parts: ['CommandPaletteRow', 'k7-cpal__head', 'k7-cpal__list', 'k7-cpal__empty'],
  tokens: [
    '--bg-3', '--float-line', '--fs-s', '--fs-xs', '--gap-row', '--hl', '--hover', '--icon', '--icon-s', '--lh-s', '--lh-xs', '--pad-palette', '--pad-row-x',
    '--pad-row-y', '--palette-h', '--palette-w', '--r-card', '--r-floor', '--row-h', '--shadow-pop', '--sp-1', '--sp-2', '--sp-5', '--text', '--text-dim',
    '--current', '--accent-text', '--track-s'
  ],
  a11y: 'A modal dialog named by its label; the field is a combobox over the listbox. Up and Down (or Tab and Shift+Tab) move the row the keys are on, Enter chooses it (ui:select, cancelable), a press on a row chooses it; Esc is the screen\'s to close it. Nothing matching is one status line.',
  boards: []
});
