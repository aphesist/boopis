import { iconButton } from '../icon-button/icon-button';
import { kitAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

export interface HoverAction { value: string; icon: string; label: string; tip?: U<string>; keys?: U<string>; menu?: U<boolean> }
export interface HoverBarOpts { label: string; actions: readonly HoverAction[]; attrs?: U<Attrs> }
export function hoverBar(o: HoverBarOpts): string {
  return '<div class="k7-hoverbar"' + kitAttrs('HoverBar', { role: 'group', 'aria-label': o.label, ...(o.attrs ?? {}) }) + '>' +
    o.actions.map((a) => iconButton({ icon: a.icon, label: a.label, tip: a.tip ?? a.label, variant: 'ghost', keys: a.keys, haspopup: a.menu ? 'menu' : undefined, attrs: { 'data-act': a.value, tabindex: '-1' } })).join('') + '</div>';
}

export const contract = defineContract<HoverBarOpts>({
  name: 'HoverBar',
  folder: 'hover-bar',
  layer: 'thread',
  summary: 'What a turn offers while the pointer or the focus is on it: ghost IconButtons beside its last bubble, on that bubble\'s middle.',
  exports: ['hoverBar'],
  props: {
    label: 'the group\'s accessible name ("Actions on kai\'s message")',
    actions: 'its actions: a value, a glyph, a name, a tip, keys, whether it opens a menu',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: ['ui:act'],
  states: [],
  parts: ['k7-hoverrow'],
  tokens: ['--bubble-max', '--dur-1', '--ease-out', '--focus-w', '--gap-hair', '--gap-s', '--icon-quiet', '--sp-2'],
  a11y: 'role="group" named for the message; each action is a named IconButton, out of the Tab order (the turn\'s menu offers the same actions), moved between with the arrows; it shows on focus as well as hover.',
  boards: ['11-botchat', '12-room', '17-working', 'S20-running', 'S23-finished', '14-settings']
});
