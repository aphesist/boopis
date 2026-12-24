import { kit } from '@boopis/ui';

export const LIMIT_CHOICES: readonly number[] = [5, 20, 30, 60, 100];

export interface LimitMenu {
  title: string;
  label: string;
  kept: number | null;
  fallback: number;
  onPick(value: number | null): void;
}

export const limitWords = (kept: number | null, fallback: number): string => (kept === null ? 'Default (' + fallback + ')' : String(kept));

export function openLimitMenu(anchor: HTMLElement, o: LimitMenu): void {
  const choices = o.kept !== null && !LIMIT_CHOICES.includes(o.kept) ? [...LIMIT_CHOICES, o.kept].sort((a, b) => a - b) : LIMIT_CHOICES;
  kit.openMenu(anchor, {
    label: o.label, place: 'below', align: 'end',
    entries: [{ heading: o.title }, { label: limitWords(null, o.fallback), value: 'default', ...(o.kept === null ? { icon: 'check' } : {}) }, ...choices.map((n) => ({ label: String(n), value: String(n), ...(o.kept === n ? { icon: 'check' } : {}) }))],
    onSelect: (v) => { o.onPick(v === 'default' ? null : Number(v)); }
  });
}
