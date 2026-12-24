// HAZARD: redrawing the panel's orb canvases on a choice costs WebKitGTK the morph's first frames, so a choice only moves the selection.
import { cap1, el } from '../../core/dom';
import { drawnColour, kit } from '@boopis/ui';
import { paintOrbColour, SHAPES, SWATCHES } from './paint';

export type LookTab = 'colour' | 'shape';
export interface LookValue { shape: string; color: string }
export interface LookPickerOpts {
  value: LookValue;
  tab?: LookTab;
  onPick(what: 'color' | 'shape', look: LookValue): void;
  onTab?(tab: LookTab): void;
  aside?: HTMLElement | null;
  both?: boolean;
  class?: string;
}
export interface LookPicker {
  el: HTMLElement;
  readonly value: LookValue;
  set(look: LookValue): void;
}

export const offeredShapes = (): string[] => (window.OrbAvatar && window.OrbAvatar.bodyShapes ? window.OrbAvatar.bodyShapes.filter((s) => SHAPES.includes(String(s))).map(String) : SHAPES);
export const lookWords = (l: LookValue): string => (SWATCHES.find(([c]) => c === l.color)?.[1] ?? 'new colour').toLowerCase() + ' ' + l.shape;

export const evenCols = (n: number): number => { const rows = Math.max(1, Math.ceil(n / 7)); return Math.ceil(n / rows); };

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
  const groupOf = (kind: LookTab): HTMLElement | null => panel.querySelector<HTMLElement>('[data-look-kind="' + kind + '"]');
  const kinds = (): LookTab[] => (both ? ['shape', 'colour'] : [tab]);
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
    const items = kind === 'colour'
      ? SWATCHES.map(([hex, label]) => ({ label, hex: drawnColour(hex), value: hex }))
      : offeredShapes().map((s) => ({ label: cap1(s), hex: value.color, value: s, face: kit.html.avatar({ bot: { shape: s, color: value.color, name: cap1(s) }, size: both ? MINI_POPUP : 28, still: true, rest: true }) }));
    const g = kit.swatches({ label: cap1(kind), choose: true, value: current(kind), items, attrs: { 'data-look-kind': kind } });
    g.style.setProperty('--sw-cols', String(evenCols(items.length)));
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
    if (what === 'color') recolour();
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
