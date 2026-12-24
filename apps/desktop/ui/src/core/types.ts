import type { Tab, LeftMode, RightMode, DockSwitch } from './settings';
export type { Tab, LeftMode, RightMode, DockSwitch };
export type ThemeScheme = 'dark' | 'light';

export interface AppState {
  tab: Tab;
  left: LeftMode;
  right: RightMode;
  dock: DockSwitch;
  theme: ThemeScheme;
  orbGrow: boolean;
  dockCentred: boolean;
  dockCompact: boolean;
}

export interface Layout {
  centerX: number; colLeft: number; colWidth: number;
  viewportW: number; viewportH: number;
  appLeft: number; appTop: number; appW: number; appH: number;
  viewLeft: number; viewRight: number;
  leftW: number; rightW: number;
  leftMode: 'push' | 'overlay'; rightMode: 'push' | 'overlay';
  chromeH: number; dockSpace: number; marginW: number; composerW: number;
  dock: DockSwitch; tab: Tab; left: LeftMode; right: RightMode;
  duration: number; easing: string; animate: boolean;
  resized?: boolean;
}
