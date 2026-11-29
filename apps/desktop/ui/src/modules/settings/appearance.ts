/* Settings › Appearance (board 14's Appearance card; its page is derived from those rows). The owner (test 1, 10) put every look option
   here, under four heads: Theme (Theme: Follow system, Dark, Light; Accent: Iris and the other candidates board P1 drew, each a colour
   beside its name; Corners: Standard, Rounder), Size (Interface size, Rail size), Dock (Grow bots on hover, Compact dock when idle, Keep
   the dock centred in the window) and Window (Window controls, with no hint: Automatic is the value). General keeps none of them (it
   drew board 14's Appearance card, the dock's two and Window before). Each row keeps its storage and its behaviour.
   v6's theme customizer (its presets, fonts, case, density, colour editing, contrast list and JSON) is gone: the app is a v7 root since
   the repass, and those changed only v6's tokens, which no converted screen reads. */
import { kit } from '@boopis/ui';
import { on } from '../../core/bus';
import { emit } from '../../core/bus';
import { setState, state } from '../../core/state';
import { ACCENTS, UI_SIZES, loadChrome, loadLook, saveChrome } from '../../core/settings';
import type { AccentId, UiSize, WindowControlsPref } from '../../core/settings';
import { onWindowChange, setWindowPref, windowPref } from '../shell/window';
import { setLook } from '../../styles/v7-look';
import { themeApi } from '../../styles/theme';
import { canZoom, onUiSizeChange, setUiSize, uiSize } from '../shell/ui-size';
import { pageEl, fill } from './page';
import type { Page } from './page';
import { openSelect, section, segHTML, selectHTML, switchHTML } from './rows';
import type { RowOpts } from './rows';

const THEMES = [{ value: 'system', label: 'Follow system' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }] as const;
const themeNow = (): string => (loadLook().followSystem ? 'system' : themeApi.scheme());
const dot = (hex: string): string => kit.html.swatchDot(hex);
const accentNow = (): (typeof ACCENTS)[number] => ACCENTS.find((a) => a.id === loadLook().accent) ?? { id: 'iris', label: 'Iris', hex: '' };

/** the three look rows (board 14): Theme, Accent, Corners */
export function lookRows(): RowOpts[] {
  const a = accentNow();
  return [
    { label: 'Theme', control: selectHTML('theme', 'Theme', THEMES.find((t) => t.value === themeNow())?.label ?? 'Dark') },
    { label: 'Accent', control: kit.html.selectorItem({ variant: 'field', label: 'Accent', value: a.label, swatch: a.hex, attrs: { 'data-select': 'accent' } }) },
    { label: 'Corners', control: segHTML('corners', 'Corners', [{ value: 'standard', label: 'Standard' }, { value: 'rounder', label: 'Rounder' }], loadLook().corners) }
  ];
}

/** wire the look rows under `host`; `redraw` draws them again after a choice (a select's value changes) */
export function wireLook(host: HTMLElement, redraw: () => void): void {
  host.addEventListener('click', (e) => {
    const sel = (e.target as Element).closest<HTMLElement>('[data-select="theme"], [data-select="accent"]');
    if (!sel || !host.contains(sel)) return;
    if (sel.dataset['select'] === 'theme') {
      openSelect(sel, { label: 'Theme', value: themeNow(), choices: THEMES, onPick: (v) => {
        if (v === 'system') setLook({ followSystem: true });
        else { setLook({ followSystem: false }); setState({ theme: v }); }
        redraw();
      } });
    } else {
      openSelect(sel, { label: 'Accent', value: loadLook().accent, choices: ACCENTS.map((x) => ({ value: x.id, label: x.label, leadHTML: dot(x.hex) })), onPick: (v) => { setLook({ accent: v as AccentId }); redraw(); } });
    }
  });
  host.addEventListener('ui:change', (e) => {
    const t = e.target as HTMLElement;
    if (t.dataset['set'] === 'corners') setLook({ corners: (e as CustomEvent<{ value: string }>).detail.value === 'rounder' ? 'rounder' : 'standard' });
  });
}

const SIZE_LABELS: Readonly<Record<UiSize, string>> = { default: 'Default', larger: 'Larger', largest: 'Largest' };
/* the size needs words only where it cannot apply (a browser, the lab): the label says the rest (RULES section 7) */
const sizeHint = (): string | undefined => (canZoom() ? undefined : 'Applies in the desktop app.');
const setRail = (v: unknown): void => { saveChrome({ ...loadChrome(), rail: v === 'a' || v === 'b' ? v : 'auto' }); emit('hx:chrome', {}); };

export function appearancePage(): Page {
  const { el, body } = pageEl('appearance', 'Appearance');
  const draw = (): void => {
    const hint = sizeHint();
    fill(body,
      section('Theme', lookRows(), { 'data-part': 'look' }) +
      section('Size', [
        { label: 'Interface size', ...(hint ? { sub: hint } : {}), control: segHTML('size', 'Interface size', UI_SIZES.map((s) => ({ value: s, label: SIZE_LABELS[s] })), uiSize()) },
        { label: 'Rail size', control: segHTML('rail', 'Rail size', [{ value: 'auto', label: 'Automatic' }, { value: 'a', label: 'Standard' }, { value: 'b', label: 'Compact' }], loadChrome().rail) }
      ], { 'data-part': 'size' }) +
      section('Dock', [
        { label: 'Grow bots on hover', control: switchHTML('orb-grow', 'Grow bots on hover', state.orbGrow) },
        { label: 'Compact dock when idle', sub: 'Smaller until something needs you.', control: switchHTML('dock-compact', 'Compact dock when idle', state.dockCompact) },
        { label: 'Keep the dock centred in the window', control: switchHTML('dock-centre', 'Keep the dock centred in the window', state.dockCentred) }
      ], { 'data-part': 'dock' }) +
      section('Window', [{ label: 'Window controls', control: segHTML('window', 'Window controls', [{ value: 'auto', label: 'Automatic' }, { value: 'close', label: 'Close only' }, { value: 'all', label: 'All' }], windowPref()) }], { 'data-part': 'window' }));
  };
  draw();
  wireLook(body, draw);
  body.addEventListener('ui:change', (e) => {
    const t = e.target as HTMLElement, v = (e as CustomEvent<{ value: unknown }>).detail.value;
    switch (t.dataset['set']) {
      case 'size': setUiSize(v as UiSize); return;
      case 'rail': setRail(v); return;
      case 'orb-grow': setState({ orbGrow: !!v }); return;
      case 'dock-compact': setState({ dockCompact: !!v }); return;
      case 'dock-centre': setState({ dockCentred: !!v }); return;
      case 'window': setWindowPref(v as WindowControlsPref); return;
      default: break;
    }
  });
  onUiSizeChange(() => { if (!body.contains(document.activeElement)) draw(); });
  /* the theme and the dock move from elsewhere too (mod+shift+L, the system, mod+J): the rows follow, unless the person is in one */
  on('hx:state', (d) => { if (d?.changed.some((k) => k === 'theme' || k === 'orbGrow' || k === 'dockCentred' || k === 'dockCompact') && !body.contains(document.activeElement)) draw(); });
  onWindowChange(() => { if (!body.contains(document.activeElement)) draw(); });
  return { el, refresh: async () => { draw(); } };
}
