import { loadUiSize, saveUiSize, UI_ZOOM } from '../../core/settings';
import type { UiSize } from '../../core/settings';
import { kit } from '@boopis/ui';
import { logger } from '../../core/log';
import { inTauri } from '../../host/bridge';
import { setWebviewZoom } from '../../host/window';

const log = logger('ui-size');
let size: UiSize = 'default';
const listeners = new Set<() => void>();

export const uiSize = (): UiSize => size;
export const uiZoomPercent = (s: UiSize = size): number => Math.round(UI_ZOOM[s] * 100);
export const canZoom = (): boolean => inTauri();
export function onUiSizeChange(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

async function apply(): Promise<void> {
  if (!canZoom()) return;
  try { await setWebviewZoom(UI_ZOOM[size]); }
  catch (e) { log.warn('the interface size was not applied', e); kit.notify('The interface size did not change'); }
}
export function setUiSize(next: UiSize): void {
  if (next === size) return;
  size = next;
  saveUiSize(next);
  void apply();
  for (const fn of listeners) fn();
}
export function wireUiSize(): void {
  size = loadUiSize();
  if (size !== 'default') void apply();
}
