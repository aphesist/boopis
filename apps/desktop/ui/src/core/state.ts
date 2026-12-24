import { emit } from './bus';
import { DOCK, LEFT, RIGHT, TABS, COLLAPSE, loadShell, writeJSON, KEYS } from './settings';
import type { CollapseMode, Tab } from './settings';
import type { AppState, ThemeScheme } from './types';
import { themeApi } from '../styles/theme';

export type { AppState };

export interface Prefs { collapse: CollapseMode }

const saved = loadShell();
const query = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); } })();
const pick = <T extends string>(k: string, allowed: readonly T[], fallback: T): T => {
  const q = query.get(k);
  if (q && (allowed as readonly string[]).includes(q)) return q as T;
  const s = (saved as Record<string, unknown>)[k];
  if (typeof s === 'string' && (allowed as readonly string[]).includes(s)) return s as T;
  return fallback;
};
const hashTab: Tab | null = (TABS as readonly string[]).includes((location.hash || '').slice(1)) ? (location.hash.slice(1) as Tab) : null;
const innerW = typeof window !== 'undefined' ? window.innerWidth || 1920 : 1920;
export const autoLeft = (w: number): AppState['left'] => (w < 640 ? 'closed' : w < 900 ? 'rail' : 'open');
const queryLeft = (LEFT as readonly string[]).includes(query.get('left') ?? '') ? (query.get('left') as AppState['left']) : null;
const userLeft = saved.leftBy === 'user' && saved.left && LEFT.includes(saved.left) && !(saved.left === 'open' && innerW < 900) ? saved.left : null;
let leftAuto = !queryLeft && !userLeft;
export const isLeftAuto = (): boolean => leftAuto;

export const state: AppState = {
  tab: hashTab ?? pick('tab', TABS, 'session'),
  left: queryLeft ?? userLeft ?? autoLeft(innerW),
  right: innerW < 1200 && !query.get('right') ? 'closed' : pick('right', RIGHT, 'closed'),
  dock: pick('dock', DOCK, 'on'),
  theme: themeApi.scheme(),
  orbGrow: saved.orbGrow !== false,
  dockCentred: saved.dockCentred === true,
  dockCompact: saved.dockCompact === true
};
export const prefs: Prefs = { collapse: saved.collapse && COLLAPSE.includes(saved.collapse) ? saved.collapse : 'rail' };
export const urlQuery = query;

export function saveState(): void {
  writeJSON(KEYS.shell, { tab: state.tab, left: leftAuto ? undefined : state.left, leftBy: leftAuto ? undefined : 'user', right: state.right, dock: state.dock, theme: state.theme, collapse: prefs.collapse, orbGrow: state.orbGrow, dockCentred: state.dockCentred, dockCompact: state.dockCompact });
}

export interface StatePatch {
  tab?: string; left?: string; right?: string; dock?: string; orbGrow?: boolean; dockCentred?: boolean; dockCompact?: boolean;
  theme?: string;
  _fromHistory?: boolean;
  _auto?: boolean;
}
export interface StateHooks {
  apply(changed: ReadonlyArray<keyof AppState>): void;
  after(changed: ReadonlyArray<keyof AppState>, patch: StatePatch): void;
}
let hooks: StateHooks | null = null;
export function setStateHooks(h: StateHooks): void { hooks = h; }

let mounting = false;
export function setMounting(v: boolean): void { mounting = v; }

const KEYS_OF_STATE: ReadonlyArray<keyof AppState> = ['tab', 'left', 'right', 'dock', 'theme', 'orbGrow', 'dockCentred', 'dockCompact'];
const has = (a: readonly string[], v: string | undefined): v is string => !!v && a.includes(v);

export function setState(input: StatePatch): Readonly<AppState> {
  let patch = input;
  const auto = !!patch._auto;
  if (mounting && patch.tab) { patch = { ...patch }; delete patch.tab; }
  const next: Partial<AppState> = {};
  if (has(TABS, patch.tab)) next.tab = patch.tab as Tab;
  if (has(LEFT, patch.left)) next.left = patch.left as AppState['left'];
  if (has(RIGHT, patch.right)) next.right = patch.right as AppState['right'];
  if (has(DOCK, patch.dock)) next.dock = patch.dock as AppState['dock'];
  if (typeof patch.orbGrow === 'boolean') next.orbGrow = patch.orbGrow;
  if (typeof patch.dockCentred === 'boolean') next.dockCentred = patch.dockCentred;
  if (typeof patch.dockCompact === 'boolean') next.dockCompact = patch.dockCompact;
  if (patch.theme) {
    if (patch.theme === 'light' || patch.theme === 'dark') themeApi.use(patch.theme);
    patch = { ...patch }; delete patch.theme;
  }
  if ('left' in next && !auto) leftAuto = false;
  const changed = KEYS_OF_STATE.filter((k) => k in next && state[k] !== next[k]);
  if (!changed.length) { if ('left' in next && !auto) saveState(); return state; }
  Object.assign(state, next);
  hooks?.apply(changed);
  saveState();
  emit('hx:state', { state, changed });
  if (changed.includes('tab')) emit('hx:tab', { tab: state.tab });
  hooks?.after(changed, patch);
  return state;
}

export function followScheme(scheme: ThemeScheme): void {
  if (state.theme === scheme) return;
  state.theme = scheme;
  saveState();
  emit('hx:state', { state, changed: ['theme'] });
}

export function toggle(key: 'left' | 'right' | 'dock' | 'tab'): Readonly<AppState> {
  if (key === 'left') return setState({ left: state.left === 'open' ? prefs.collapse : 'open' });
  if (key === 'right') return setState({ right: state.right === 'open' ? 'closed' : 'open' });
  if (key === 'dock') return setState({ dock: state.dock === 'on' ? 'off' : 'on' });
  return setState({ tab: state.tab === 'session' ? 'bots' : 'session' });
}

import type { Layout } from './types';
let layout: Layout | null = null;
export const setLayout = (l: Layout): void => { layout = l; };
export const getLayout = (): Layout | null => layout;

export function followWindowWidth(W: number, wasW: number): void {
  if (!leftAuto && state.left === 'open' && W > 0 && W < 900 && wasW >= 900) leftAuto = true;
  if (leftAuto && W > 0 && state.left !== autoLeft(W)) setState({ left: autoLeft(W), _auto: true });
}
