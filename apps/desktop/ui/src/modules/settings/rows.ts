import { kit } from '@boopis/ui';
import type { RowOpts, SegItem } from '@boopis/ui';
import { esc } from '../../core/dom';

type MenuEntry = Parameters<typeof kit.openMenu>[1]['entries'][number];

export type { RowOpts };

export { esc };
const attrsOf = (a?: Record<string, string>): string => Object.entries(a ?? {}).map(([k, v]) => ' ' + k + '="' + esc(v) + '"').join('');

export const section = (title: string, rows: readonly RowOpts[], attrs?: Record<string, string>): string =>
  kit.section(title, kit.html.card({ variant: 'settings', rows, ...(attrs ? { attrs } : {}) }));

export const sectionOf = (title: string, body: string, attrs?: Record<string, string>): string =>
  '<div class="k7-section"' + attrsOf(attrs) + '>' + kit.html.sectionHead({ title }) + body + '</div>';

export const switchHTML = (name: string, label: string, checked: boolean, disabled = false): string =>
  kit.html.switch({ label, checked, disabled, attrs: { 'data-set': name } });

export const segHTML = (name: string, label: string, items: readonly SegItem[], value: string): string =>
  kit.html.segmented({ label, items, value, attrs: { 'data-set': name } });

export const selectHTML = (name: string, label: string, value: string, leadHTML?: string): string =>
  kit.html.selectorItem({ variant: 'field', label, value, ...(leadHTML ? { leadHTML } : {}), attrs: { 'data-select': name } });

export const valueHTML = (text: string, attrs?: Record<string, string>): string =>
  '<span class="k7-row__value"' + attrsOf(attrs) + '>' + esc(text) + '</span>';

export const actionsHTML = (...buttons: string[]): string => '<span class="hx-set__acts">' + (buttons.some(Boolean) ? kit.html.actions({ buttonsHTML: buttons.filter(Boolean).join('') }) : '') + '</span>';
export const buttonHTML = (label: string, o: { variant?: 'primary' | 'ghost' | 'tint' | 'danger'; attrs?: Record<string, string | null> } = {}): string =>
  kit.html.button({ label, variant: o.variant ?? 'tint', size: 28, ...(o.attrs ? { attrs: o.attrs } : {}) });

export interface SelectChoice { value: string; label: string; desc?: string; leadHTML?: string }
export function openSelect(anchor: HTMLElement, o: { label: string; choices: readonly SelectChoice[]; value: string; heading?: string; onPick: (value: string) => void }): void {
  const entries: MenuEntry[] = [
    ...(o.heading ? [{ heading: o.heading }] : []),
    ...o.choices.map((c) => ({ label: c.label, value: c.value, role: 'menuitemradio' as const, checked: c.value === o.value, ...(c.desc ? { desc: c.desc } : {}), ...(c.leadHTML ? { leadHTML: c.leadHTML } : {}) }))
  ];
  kit.openMenu(anchor, { label: o.label, entries, place: 'below', align: 'end', onSelect: o.onPick });
}

export const said = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'That did not work');
