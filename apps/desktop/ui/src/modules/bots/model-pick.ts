import { kit, markHTML, modelMark } from '@boopis/ui';

type MenuEntry = Parameters<typeof kit.openMenu>[1]['entries'][number];

const lead = (m: string, size: number): string => markHTML(m, { size, color: 'brand', label: false });

export const modelName = (m: string): string => modelMark.called(m) || m;
export function modelFieldHTML(name: string, label: string, value: string, o: { disabled?: boolean } = {}): string {
  return kit.html.selectorItem({ variant: 'field', label, value: value ? modelMark.called(value) || value : 'Choose a model', ...(value ? { leadHTML: lead(value, 14) } : {}),
    attrs: { 'data-model-pick': name, 'data-label': label, 'data-value': value, ...(o.disabled ? { disabled: '', 'aria-disabled': 'true' } : {}) } });
}

export function modelMenuEntries(models: readonly string[], value: string): MenuEntry[] {
  const groups = new Map<string, { name: string; list: string[] }>();
  for (const m of new Set(models)) {
    const f = modelMark.family(m);
    const g = groups.get(f.id) ?? { name: f.name, list: [] };
    g.list.push(m); groups.set(f.id, g);
  }
  const row = (m: string): MenuEntry => ({ label: modelMark.called(m) || m, value: m, role: 'menuitemradio', checked: m === value, leadHTML: lead(m, 16) });
  return groups.size < 2 ? [...groups.values()].flatMap((g) => g.list.map(row)) : [...groups.values()].flatMap((g) => [{ heading: g.name } as MenuEntry, ...g.list.map(row)]);
}

export function openModelMenu(field: HTMLElement, o: { label: string; models: readonly string[]; value: string; onPick: (value: string) => void }): void {
  if (field.hasAttribute('disabled')) return;
  kit.openMenu(field, {
    label: o.label, variant: 'list', entries: modelMenuEntries(o.models, o.value), place: 'below', align: 'start',
    onSelect: (v) => { paintModelField(field, v); o.onPick(v); }
  });
}

export function wireModelField(field: HTMLElement, open: () => void): void {
  field.addEventListener('click', open);
  field.addEventListener('keydown', (e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); open(); } });
}

export function paintModelField(field: HTMLElement, value: string): void {
  const label = field.dataset['label'] ?? 'Model';
  const next = document.createRange().createContextualFragment(modelFieldHTML(field.dataset['modelPick'] ?? '', label, value)).firstElementChild;
  if (!next) return;
  field.dataset['value'] = value;
  field.setAttribute('aria-label', next.getAttribute('aria-label') ?? label);
  field.replaceChildren(...next.childNodes);
}
