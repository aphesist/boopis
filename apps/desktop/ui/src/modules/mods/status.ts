import type { LineItem } from '@boopis/ui';
import type { ModStatus } from '../../data';
import { surface } from './surfaces';

let shown: readonly ModStatus[] = [];

export const statusItems = (): LineItem[] => shown.map((s) => ({ plain: true, still: true, icon: 'mod', mono: true, fold: true, label: s.plugin + ' mod', value: s.plugin + ' ' + s.text, attrs: { 'data-mod-status': s.plugin } }));

export function setStatus(list: readonly ModStatus[]): void {
  const same = list.length === shown.length && list.every((s, i) => s.plugin === shown[i]?.plugin && s.text === shown[i]?.text);
  shown = list;
  if (!same) surface.redrawLine?.();
}
