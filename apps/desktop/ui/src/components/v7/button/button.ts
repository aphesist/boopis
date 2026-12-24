import { attrs, esc, glyph, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

export const BUTTON_VARIANTS = ['secondary', 'primary', 'ghost', 'tint', 'danger', 'split'] as const;
export type ButtonVariant = typeof BUTTON_VARIANTS[number];
export const BUTTON_SIZES = [36, 32, 28] as const;
export type ButtonSize = typeof BUTTON_SIZES[number];
export interface ButtonOpts {
  label: string; variant?: U<ButtonVariant>; size?: U<ButtonSize>; icon?: U<string>; leadHTML?: U<string>; disabled?: U<boolean>;
  hold?: U<boolean>; iconEnd?: U<string>; tip?: U<string>; keys?: U<string>; type?: U<'button' | 'submit'>; attrs?: U<Attrs>;
  menuLabel?: U<string>;
  busy?: U<boolean>;
}
export function setBusy(b: HTMLElement, on: boolean): void {
  b.toggleAttribute('data-busy', on);
  if (on) { b.setAttribute('aria-busy', 'true'); b.setAttribute('aria-disabled', 'true'); } else { b.removeAttribute('aria-busy'); b.removeAttribute('aria-disabled'); }
}
export function button(o: ButtonOpts): string {
  const v = o.variant ?? 'secondary', size = o.size ?? 36;
  const a = (extra: Attrs): string => attrs({ type: o.type ?? 'button', disabled: !!o.disabled, 'data-tip': o.tip, 'data-kbd': o.keys, ...extra });
  const inner = (o.leadHTML ?? glyph(o.icon)) + '<span class="k7-btn__label">' + esc(o.label) + '</span>' + glyph(o.iconEnd, 'k7-btn__end');
  if (v === 'split') {
    return '<span class="k7-split" ' + kitAttrs('Button', { 'data-variant': 'split', 'data-size': size, ...(o.attrs ?? {}) }).trim() + '>' +
      '<button class="k7-reset k7-btn k7-split__main"' + a({ 'data-variant': 'primary', 'data-size': size }) + '>' + inner + '</button>' +
      '<button class="k7-reset k7-btn k7-split__menu"' + a({ 'data-variant': 'primary', 'data-size': size, 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': o.menuLabel ?? 'More options' }) + '>' + glyph('chevron-down') + '</button></span>';
  }
  return '<button class="k7-reset k7-btn"' + kitAttrs('Button') + a({ 'data-variant': v, 'data-size': size, 'data-hold': o.hold ? '' : null, ...(o.busy ? { 'data-busy': '', 'aria-busy': 'true', 'aria-disabled': 'true' } : {}), ...(o.attrs ?? {}) }) + '>' +
    (o.hold ? '<span class="k7-btn__sweep" aria-hidden="true"></span>' : '') + inner + '</button>';
}

export interface ActionsOpts { buttonsHTML: U<string>; column?: U<boolean>; attrs?: U<Attrs> }
export function actions(o: ActionsOpts): string {
  return '<div class="k7-acts"' + partAttrs('Actions', { 'data-column': o.column ? '' : null, ...(o.attrs ?? {}) }) + '>' + o.buttonsHTML + '</div>';
}

export const contract = defineContract<ButtonOpts>({
  name: 'Button',
  folder: 'button',
  layer: 'control',
  summary: 'The one button: secondary, primary, ghost, tint, danger and split, at 36, 32 or 28. A Button that holds asks for a 1 s press before it acts. Its label is centred inside its padding and it never shrinks below them; the buttons that stand together are drawn in Actions, equal in width and height.',
  exports: ['button', 'actions'],
  props: {
    label: 'the words on it, and its accessible name',
    variant: 'secondary (the default), primary, ghost, tint, danger or split (a primary with a menu half)',
    size: '36 (the default), 32 or 28',
    icon: 'a glyph of the kit\'s icon set, before the words',
    iconEnd: 'a glyph after the words: where pressing it goes',
    leadHTML: 'trusted kit markup that leads it in place of a glyph (an orb, a model\'s mark)',
    disabled: 'it cannot be pressed now',
    hold: 'hold to confirm: the fill sweeps over --dur-hold (1 s) and fires ui:commit',
    tip: 'its tooltip\'s words',
    keys: 'the keys that do the same, shown in its tooltip',
    type: 'button (the default) or submit',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)',
    menuLabel: 'split: the menu half\'s accessible name',
    busy: 'working on it: a ring turns before the label, which stays readable (aria-busy); setBusy(button, on) turns it on and off'
  },
  events: ['ui:commit'],
  states: [
    'data-variant', 'data-size', 'disabled', 'data-hold', 'data-holding', 'data-held', 'data-armed',
    'aria-expanded (the split menu half)', 'data-busy', 'aria-busy', 'data-stack (Actions: too narrow for a row)', 'data-column (Actions: always a column)'
  ],
  parts: ['k7-split__main', 'k7-split__menu', 'k7-btn__sweep', 'k7-btn__end', 'Actions'],
  tokens: [
    '--bg-3', '--bg-4', '--ctl', '--ctl-card', '--ctl-s', '--dur-1', '--dur-breathe', '--dur-hold', '--dur-spin', '--ease-io', '--focus-w', '--hold-a', '--hold-a-on', '--icon-s', '--dur-out', '--ease-out',
    '--ease-sharp', '--fill-2', '--fs-m', '--fs-s', '--gap-hair', '--gap-s', '--hl', '--hover', '--icon-off', '--line',
    '--on-danger', '--pad-btn', '--pad-btn-card', '--pad-btn-s', '--r-pill', '--red', '--selected', '--selected-hover',
    '--selected-off', '--sp-1', '--sp-2', '--text', '--text-dim', '--text-on-light', '--track'
  ],
  a11y: 'A native <button>, named by its words. A hold is pressed and held, or Space held, for 1 s; from the keyboard Enter twice confirms too (the first press says "Press again to confirm" for 4 s). The split half is its own button with aria-haspopup="menu".',
  boards: [
    '11-botchat', '12-room', 'K02-12-held', '17-working', 'S17-newsession', 'S23-finished', 'S36-engine', 'S37-nomodel',
    'S38-gate', 'S41-noproject', '14-settings'
  ]
});
