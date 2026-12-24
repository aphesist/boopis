import type { WindowControlsPref } from '../../core/settings';
import { windowControls } from '../../host/window-controls';
import type { WindowInfo } from '../../host/window';
import { els } from './ctx';

export const windowPref = (): WindowControlsPref => windowControls().pref();
export const windowInfo = (): WindowInfo | null => windowControls().info();
export function onWindowChange(fn: () => void): () => void { return windowControls().onChange(fn); }

export function setWindowPref(next: WindowControlsPref): void { windowControls().setPref(next); }

export function wireWindowControls(): void {
  const group = els().btnClose.parentElement;
  if (group) windowControls().attach(group);
}
