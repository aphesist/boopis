import { icon, kit } from '@boopis/ui';
import { on } from '../core/bus';
import { loadWindowPref, saveWindowPref } from '../core/settings';
import { logger } from '../core/log';
import { inTauri } from './bridge';
import { resolveControls, tauriWindowHost } from './window';
import type { ControlsLayout, ControlsPref, WindowHost, WindowInfo } from './window';

const log = logger('window');

type Which = 'min' | 'max' | 'close';
type WinState = { maximized: boolean; fullscreen: boolean };

const part = (group: HTMLElement, which: Which): HTMLElement | null => group.querySelector<HTMLElement>(`[data-win="${which}"]`);

export function windowGroup(): HTMLElement {
  const group = document.createElement('div');
  group.className = 'hx-win';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Window');
  group.append(
    kit.iconButton({ icon: 'minimize', label: 'Minimize', variant: 'ghost', attrs: { 'data-win': 'min' } }),
    kit.iconButton({ icon: 'maximize', label: 'Maximize', variant: 'ghost', attrs: { 'data-win': 'max' } }),
    kit.iconButton({ icon: 'close', label: 'Close window', variant: 'ghost', attrs: { 'data-win': 'close' } }));
  return group;
}

export function layoutGroup(group: HTMLElement, layout: ControlsLayout): void {
  const min = part(group, 'min'), max = part(group, 'max'), close = part(group, 'close');
  if (!min || !max || !close) return;
  group.dataset['layout'] = layout;
  min.hidden = max.hidden = layout === 'close';
  group.append(...(layout === 'mac' ? [close, min, max] : [min, max, close]));
}

export function maxLabel(state: WinState | null, layout: ControlsLayout, pageFull = false): { label: string; icon: 'maximize' | 'restore' } {
  const full = state ? state.fullscreen : pageFull;
  const onNow = state ? state.maximized || state.fullscreen : full;
  return { label: full ? 'Exit full screen' : onNow ? 'Restore' : layout === 'mac' ? 'Full screen' : 'Maximize', icon: onNow ? 'restore' : 'maximize' };
}

function syncMax(group: HTMLElement, state: WinState | null): void {
  const b = part(group, 'max');
  if (!b) return;
  const { label, icon: glyph } = maxLabel(state, (group.dataset['layout'] as ControlsLayout | undefined) ?? 'all', !!document.fullscreenElement);
  b.innerHTML = icon(glyph, { size: 'm', class: 'k7-ic' });
  b.dataset['tip'] = label;
  b.setAttribute('aria-label', label);
}

export interface WindowControls {
  attach(group: HTMLElement): () => void;
  pref(): ControlsPref;
  setPref(next: ControlsPref): void;
  info(): WindowInfo | null;
  layout(): ControlsLayout;
  onChange(fn: () => void): () => void;
  force(layout: ControlsLayout): void;
}

export interface WindowControlsDeps {
  host: WindowHost | null;
  notify: (text: string) => void;
  loadPref?: () => ControlsPref;
  savePref?: (next: ControlsPref) => void;
}

export function createWindowControls(deps: WindowControlsDeps): WindowControls {
  const { host } = deps;
  let pref: ControlsPref = deps.loadPref?.() ?? 'auto';
  let info: WindowInfo | null = null;
  let forced: ControlsLayout | null = null;
  let state: WinState | null = host ? { maximized: false, fullscreen: false } : null;
  let asked = false;
  const groups = new Set<HTMLElement>();
  const listeners = new Set<() => void>();
  const layout = (): ControlsLayout => forced ?? resolveControls(pref, info);
  const draw = (): void => { const l = layout(); for (const g of groups) { layoutGroup(g, l); syncMax(g, state); } };
  const changed = (): void => { draw(); for (const fn of listeners) fn(); };
  const fail = (what: string) => (e: unknown): void => { log.warn(what, e); deps.notify(e instanceof Error ? e.message : what); };
  const ask = (): void => {
    if (asked) return;
    asked = true;
    if (!host) { document.addEventListener('fullscreenchange', draw); return; }
    host.info().then((i) => { info = i; state = { maximized: i.maximized, fullscreen: i.fullscreen }; changed(); })
      .catch((e: unknown) => { log.warn('the desktop was not detected; all three buttons show', e); });
    host.onState((s) => { state = s; draw(); }).catch((e: unknown) => { log.warn('the window state is not followed', e); });
  };
  const act = (which: Which): void => {
    if (host) {
      if (which === 'min') host.control('minimize').catch(fail('The window did not minimize'));
      else if (which === 'max') host.control('toggle_maximize').catch(fail('The window did not change size'));
      else host.control('close').catch(fail('The window did not close'));
      return;
    }
    if (which === 'min') deps.notify('Minimize works in the desktop app');
    else if (which === 'close') deps.notify('Close works in the desktop app');
    else void toggleFullscreen(deps.notify);
  };
  return {
    attach(group) {
      const onClick = (e: Event): void => {
        const b = (e.target as Element | null)?.closest<HTMLElement>('[data-win]');
        const which = b?.dataset['win'];
        if (b && group.contains(b) && (which === 'min' || which === 'max' || which === 'close')) act(which);
      };
      group.addEventListener('click', onClick);
      groups.add(group);
      layoutGroup(group, layout());
      syncMax(group, state);
      ask();
      return () => { group.removeEventListener('click', onClick); groups.delete(group); };
    },
    pref: () => pref,
    setPref(next) { pref = next; forced = null; deps.savePref?.(next); changed(); },
    info: () => info,
    layout,
    onChange(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    force(l) { forced = l; draw(); }
  };
}

async function toggleFullscreen(notify: (t: string) => void): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { notify('Full screen is not available in this view'); }
}

let page: WindowControls | null = null;
export function windowControls(): WindowControls {
  if (!page) {
    const made = createWindowControls({ host: inTauri() ? tauriWindowHost() : null, notify: (t) => { kit.notify(t); }, loadPref: loadWindowPref, savePref: (p) => { saveWindowPref(p); } });
    page = made;
    on('hx:window-controls', (d) => { made.force(d.layout); });
  }
  return page;
}

export function windowBar(controls: WindowControls = windowControls()): { node: HTMLElement; detach: () => void } {
  const node = document.createElement('div');
  node.className = 'hx-bar hx-bar--layer';
  node.setAttribute('data-tauri-drag-region', 'deep');
  const end = document.createElement('div');
  end.className = 'hx-bar__end';
  const group = windowGroup();
  end.append(group);
  node.append(end);
  return { node, detach: controls.attach(group) };
}
