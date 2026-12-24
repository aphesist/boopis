import { esc, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';
import { selectedMark } from '../selected-mark/selected-mark';

export interface SwatchItem {
  label: string; hex: string; value?: U<string>;
  face?: U<string>;
}
export interface SwatchesOpts { label: string; items: readonly SwatchItem[]; choose?: U<boolean>; value?: U<string>; attrs?: U<Attrs> }
export function swatches(o: SwatchesOpts): string {
  const pick = !!o.choose;
  return '<div class="k7-swatches"' + kitAttrs('Swatches', { role: pick ? 'radiogroup' : 'list', 'aria-label': o.label, ...(o.attrs ?? {}) }) + '>' + o.items.map((it, i) => {
    const v = it.value ?? it.hex, on = pick && o.value === v;
    const dot = it.face != null ? '<i class="k7-swatches__face" aria-hidden="true">' + it.face + '</i>' : '<i class="k7-swatches__dot" aria-hidden="true" style="background:' + esc(it.hex) + '"></i>';
    return pick
      ? '<button class="k7-reset k7-swatches__item"' + partAttrs('Swatch', { type: 'button', role: 'radio', 'aria-checked': String(on), tabindex: on || (o.value == null && i === 0) ? '0' : '-1', 'data-value': v, 'aria-label': it.label, 'data-tip': it.label }) + '>' +
        selectedMark({ variant: 'contour', face: dot, round: it.face == null }) + '</button>'
      : '<span class="k7-swatches__item"' + partAttrs('Swatch', { role: 'listitem', 'aria-label': it.label + ' ' + it.hex, 'data-tip': it.label }) + '>' + dot + '</span>';
  }).join('') + '</div>';
}

export const contract = defineContract<SwatchesOpts>({
  name: 'Swatches',
  folder: 'swatches',
  layer: 'control',
  summary: 'Colours as a row of named circles. With `choose` it is one choice (the chosen face marked by SelectedMark\'s contour); without, it only shows them.',
  exports: ['swatches'],
  props: {
    label: 'the group\'s accessible name',
    items: 'the colours: a label, a hex, the value it stands for, and a face shown in place of the colour (a bot\'s shape)',
    choose: 'a choice: a radio group',
    value: 'the chosen colour\'s value',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: ['ui:change'],
  states: ['aria-checked', 'tabindex'],
  parts: ['Swatch', 'k7-swatches__face'],
  tokens: [
    '--ctl-s', '--focus', '--focus-off', '--focus-w', '--gap-hair', '--hair', '--hl', '--icon-off', '--r-pill', '--selected-off',
    '--sp-2'
  ],
  a11y: 'A radiogroup of named radios when it chooses (one tab stop; the arrows, Home and End move and choose, a press chooses; ui:change {value}, cancelable), else a list whose items say their name and hex.',
  boards: []
});
