import { emit } from '../../core/bus';
import { getDockApi, viewHasDetails } from '../../core/registry';
import { setState, state, toggle } from '../../core/state';
import { themeApi } from '../../styles/theme';
import { kit } from '@boopis/ui';
import type { Tab } from '../../core/types';
import { data } from '../../data';
import { sh } from './ctx';

export function newThing(tab?: Tab): void {
  const t = tab ?? state.tab;
  if (t !== state.tab) setState({ tab: t });
  emit('hx:new', { tab: t });
  if (t === 'bots') emit('hx:new-bot', { from: 'shell' }); else emit('hx:new-session', { from: 'shell' });
}
export function openNewMenu(anchor: HTMLElement): void {
  if (state.tab !== 'bots') { newThing(); return; }
  const why = data().groups.note();
  kit.openMenu(anchor, {
    label: 'New', place: 'below', align: 'end',
    entries: [{ label: 'New bot', value: 'bot', icon: 'plus', keys: 'mod+shift+O' }, { label: 'New group', value: 'group', icon: 'group', ...(why ? { desc: why, disabled: true } : {}) }],
    onSelect: (v) => { if (v === 'group') emit('hx:new-group', { from: 'shell' }); else newThing('bots'); }
  });
}
export function openPanel(panel: string): void {
  if (!viewHasDetails(state.tab)) return;
  setState({ right: 'open' });
  emit('hx:open-panel', { panel, from: 'shell' });
}
export function togglePanel(): void {
  if (state.right !== 'open' && !viewHasDetails(state.tab)) return;
  toggle('right');
}
export const dockMode = (): string | null => { const r = sh.app.querySelector<HTMLElement>('#hx-dock [data-mode]'); return r ? r.dataset['mode'] ?? null : null; };
export function toggleDockExpand(): void {
  if (state.dock !== 'on') setState({ dock: 'on' });
  const api = getDockApi();
  if (api) api.setMode(dockMode() === 'expanded' ? 'normal' : 'expanded');
  else emit('hx:dock-expand', { toggle: true, from: 'keyboard' });
}
export function toggleLightDark(): void {
  themeApi.toggle();
  kit.notify(themeApi.scheme() === 'light' ? 'Light theme' : 'Dark theme');
}
export function toggleOrbGrow(): void {
  setState({ orbGrow: !state.orbGrow });
  kit.notify(state.orbGrow ? 'Bots grow on hover' : 'Bots keep their size on hover');
}
