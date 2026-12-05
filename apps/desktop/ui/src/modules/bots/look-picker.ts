/* The look picker: Colour and Shape, as the kit's Segmented tabs over one panel of choices (the kit's Swatches: the colours as circles, the
   shapes as the bot itself in that shape at 28, in its colour: the rest pose at the home, drawn once, as a miniature). The new-bot form makes a look with it and a bot's settings change one with it (the
   look editor), so a look is chosen the same way in both. Each panel is the Swatches' radio group (a press, the arrows, Home and End
   choose; ui:change). The panel is drawn when the tab changes, never on a choice: rebuilding 15 orb canvases (each with its 3D body) on
   every click cost 45-90 ms in WebKitGTK right as the morph started, so its first frames dropped and the change read as a jump. A choice
   moves the selection; a new colour repaints the shape faces in place. Eyes are never offered: they belong to the state, never to a look
   (owner decision, 19 November 2026). The palettes are the kit's (bot data, not interface colour). */
import { cap1, el } from '../../core/dom';
import { drawnColour, kit } from '@boopis/ui';
import { paintOrbColour, SHAPES, SWATCHES } from './paint';

export type LookTab = 'colour' | 'shape';
export interface LookValue { shape: string; color: string }
export interface LookPickerOpts {
  value: LookValue;
  tab?: LookTab;
  /** a choice was made: the look as it is now, and which part changed */
  onPick(what: 'color' | 'shape', look: LookValue): void;
  onTab?(tab: LookTab): void;
  /** sits at the end of the tabs' line (the look editor's dice) */
  aside?: HTMLElement | null;
  /** the shapes and the colours both on show, one over the other, with no tabs (the New bot popup, after the reference app); the line
      above them says "Look" and holds `aside` */
  both?: boolean;
  class?: string;
}
export interface LookPicker {
  el: HTMLElement;
  /** the look the picker shows now */
  readonly value: LookValue;
  /** shows another look (a roll, a suggestion, a save undone) without calling `onPick` */
  set(look: LookValue): void;
}

/** the shapes on offer: the picker's list, narrowed by what this orb2 can draw */
export const offeredShapes = (): string[] => (window.OrbAvatar && window.OrbAvatar.bodyShapes ? window.OrbAvatar.bodyShapes.filter((s) => SHAPES.includes(String(s))).map(String) : SHAPES);
/** "mint circle": a look in words (an announcement, a section's meta) */
export const lookWords = (l: LookValue): string => (SWATCHES.find(([c]) => c === l.color)?.[1] ?? 'new colour').toLowerCase() + ' ' + l.shape;

/** columns that give even rows: as many as fit in seven, then evened out (12 colours: two rows of six; 13 shapes: seven and six) */
export const evenCols = (n: number): number => { const rows = Math.max(1, Math.ceil(n / 7)); return Math.ceil(n / rows); };

/** the popup's shapes: 36 (--ctl), as the reference's selector measures them against its dialog (8% of it, 13% apart: bots.css) */
const MINI_POPUP = 36;
let seq = 0;
export function lookPicker(o: LookPickerOpts): LookPicker {
  const value: LookValue = { shape: o.value.shape, color: o.value.color };
  let tab: LookTab = o.tab ?? 'colour';
  const panelId = 'bt-look-' + (++seq);
  const both = !!o.both;
  const tabs = both ? el('span', { class: 'k7-field__label', text: 'Look' }) : kit.segmented({ variant: 'tabs', label: 'Look', value: tab, items: [{ value: 'colour', label: 'Colour', controls: panelId }, { value: 'shape', label: 'Shape', controls: panelId }] });
  const panel = el('div', { class: 'bt-look__panel', ...(both ? { role: 'group', 'aria-label': 'Look' } : { role: 'tabpanel' }), id: panelId });
  const head = el('div', { class: 'bt-look__head' }, o.aside ? [tabs, o.aside] : [tabs]);
  const root = el('div', { class: 'bt-look' + (o.class ? ' ' + o.class : ''), 'data-look': '' }, [head, panel]);

  const current = (kind: LookTab = tab): string => (kind === 'colour' ? value.color : value.shape);
  /** the Swatches of one kind (the one shown, or either of the two with `both`) */
  const groupOf = (kind: LookTab): HTMLElement | null => panel.querySelector<HTMLElement>('[data-look-kind="' + kind + '"]');
  const kinds = (): LookTab[] => (both ? ['shape', 'colour'] : [tab]);
  /** the selection follows the look without redrawing the panel */
  function sync(): void {
    for (const kind of kinds()) {
      const g = groupOf(kind);
      for (const b of g?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []) { const on = b.dataset['value'] === current(kind); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }
      if (g) kit.syncSelectedMark(g);
    }
  }
  function recolour(): void {
    const shapes = groupOf('shape'); if (!shapes) return;
    for (const orb of shapes.querySelectorAll('orb-avatar')) paintOrbColour(orb, value.color);
  }
  function swatchesOf(kind: LookTab): HTMLElement {
    /* the picker's faces are the one place orbs stay still: 28px, many at once, a choice not a creature; no id, so a face is never taken
       for the bot itself when its look is repainted */
    const items = kind === 'colour'
      ? SWATCHES.map(([hex, label]) => ({ label, hex: drawnColour(hex), value: hex }))   /* the shade the theme draws (Bone, Ink), the swatch as the value */
      : offeredShapes().map((s) => ({ label: cap1(s), hex: value.color, value: s, face: kit.html.avatar({ bot: { shape: s, color: value.color, name: cap1(s) }, size: both ? MINI_POPUP : 28, still: true, rest: true }) }));
    const g = kit.swatches({ label: cap1(kind), choose: true, value: current(kind), items, attrs: { 'data-look-kind': kind } });
    g.style.setProperty('--sw-cols', String(evenCols(items.length)));   /* even rows (QA on 0.1.10, D16: 11 + 1 in New bot, 8 + 5 in the sheet) */
    return g;
  }
  function paint(): void {
    if (!both) { panel.setAttribute('aria-label', cap1(tab)); panel.dataset['kind'] = tab; }
    panel.replaceChildren(...kinds().map(swatchesOf));
  }
  panel.addEventListener('ui:change', (e) => {
    const g = (e.target as Element).closest<HTMLElement>('[data-look-kind]');
    if (!g || e.target !== g) return;
    const kind = g.dataset['lookKind'] as LookTab;
    const val = String((e as CustomEvent<{ value: string }>).detail.value);
    const what = kind === 'colour' ? 'color' : 'shape';
    if (value[what] === val) return;
    value[what] = val;
    if (what === 'color') recolour();   /* with both on show, the shapes take the new hue at once */
    o.onPick(what, { ...value });
  });
  if (!both) tabs.addEventListener('ui:change', (e) => { tab = (e as CustomEvent<{ value: string }>).detail.value as LookTab; paint(); o.onTab?.(tab); });
  paint();
  return {
    el: root,
    get value() { return { ...value }; },
    set(look) { value.shape = look.shape; value.color = look.color; recolour(); sync(); }
  };
}
