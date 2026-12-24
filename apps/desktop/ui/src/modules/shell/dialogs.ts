import { $, $$ } from '../../core/dom';
import { state, toggle } from '../../core/state';
import { logger } from '../../core/log';
import { kit, layer, tooltip } from '@boopis/ui';
import { data } from '../../data';
import { els, sh } from './ctx';
import { FOCUSABLE, visible } from './regions';
import { keysTableHTML } from './keymap';
import { closePalette } from './palette';
import { openSettings as openSettingsDialog } from '../settings';

const log = logger('dialogs');

export const closeMenu = (returnFocus?: boolean): void => layer.close(returnFocus);

const KEYS_NOTE = 'Every action is also in the palette.';
function drawKeys(d: HTMLDialogElement): void {
  if (d.querySelector('.k7-dialog')) return;
  const filter = kit.html.field({ id: 'hx-keys-filter', kind: 'search', ariaLabel: 'Filter shortcuts', placeholder: 'Filter' });
  d.replaceChildren(kit.dialog({ variant: 'wide', title: 'Keyboard shortcuts', id: 'hx-keys-card', scrim: false, headEnd: filter, body: '<div class="hx-keys" id="hx-keys-body"></div><p class="k7-page__note">' + KEYS_NOTE + '</p>', bodyAttrs: { tabindex: '0', role: 'region', 'aria-label': 'Keyboard shortcuts' } }));
}
export function openKeys(): void {
  closePalette(true); closeMenu(false);
  const d = $<HTMLDialogElement>('#hx-keys-sheet', sh.app);
  drawKeys(d);
  const input = $<HTMLInputElement>('#hx-keys-filter', d);
  input.value = '';
  const body = $('#hx-keys-body', d);
  body.innerHTML = keysTableHTML('');
  kit.wire(body);
  if (!d.open) { try { d.showModal(); } catch { d.setAttribute('open', ''); } }
  input.focus();
}

export function openSettings(section?: string, find?: string, focus?: string): void {
  closePalette(); closeMenu(false);
  openSettingsDialog(section, { ...(find ? { find } : {}), ...(focus ? { focus } : {}) });
}

let storeView: import('../store/view').StoreView | null = null;
let storeMounting: Promise<void> | null = null;
const storeDialog = (): HTMLDialogElement => $<HTMLDialogElement>('#hx-store', sh.app);
function drawStore(d: HTMLDialogElement): void {
  if (d.querySelector('.k7-dialog')) return;
  d.replaceChildren(kit.dialog({ variant: 'wide', title: 'Store', id: 'hx-store-card', scrim: false, headEnd: '<span hidden></span>', body: '', bodyAttrs: { id: 'hx-store-body', tabindex: '-1', role: 'region', 'aria-label': 'Store' } }));
}
export function openStore(screen: 'browse' | 'installed' | 'sources' = 'browse', item?: string): void {
  closePalette(); closeMenu(false);
  const d = storeDialog();
  drawStore(d);
  if (els().settings.open) els().settings.close();
  const ret = document.activeElement as HTMLElement | null;
  const go = (mounted = false): void => { if (!mounted || screen !== 'browse' || item) storeView?.show(screen, item); void storeView?.readDue(); };
  if (!d.open) { try { d.showModal(); } catch { d.setAttribute('open', ''); } }
  d.addEventListener('close', () => { ret?.focus?.(); }, { once: true });
  if (storeView) { go(); } else {
    const mounts = !storeMounting;
    storeMounting ??= import('../store/view').then((m) => {
      storeView = m.mountStore($('#hx-store-body', d), { store: data().store, notify: (t) => { kit.notify(t); }, project: () => data().details.environment.get().cwd || null });
    }).catch((e: unknown) => { log.warn('the store did not mount', e); storeMounting = null; });
    void storeMounting.then(() => { go(mounts); });
  }
  const card = $<HTMLElement>('.k7-dialog', d); card.tabIndex = -1; card.focus({ preventScroll: true });
}

export function openMenu(): void {
  tooltip.hide();
  const U = data().user.get();
  kit.openMenu(els().btnAccount, {
    label: 'Account', variant: 'list', place: 'above', align: 'start', onSelect: menuAction,
    entries: [
      { heading: U.name },
      { label: 'Settings', value: 'settings', keys: 'mod+,' },
      { label: 'Keyboard shortcuts', value: 'shortcuts', keys: 'mod+/' },
      '-',
      { label: 'Show the dock', value: 'dock', checked: state.dock === 'on', keys: 'mod+J' },
      { label: 'Show session details', value: 'right', checked: state.right === 'open', keys: 'mod+I', disabled: state.tab !== 'session' }
    ]
  });
  els().btnAccount.ownerDocument.querySelector<HTMLElement>('.k7-menu[data-floating] [data-kit~="MenuRow"]:not([aria-disabled="true"])')?.focus({ preventScroll: true });
}
function menuAction(act: string): void {
  if (act === 'settings') setTimeout(() => openSettings(), 0);
  else if (act === 'shortcuts') setTimeout(openKeys, 0);
  else if (act === 'dock') toggle('dock');
  else if (act === 'right') toggle('right');
}

export function wireDialogs(): void {
  const el = els();
  const sd = storeDialog(), ks = $<HTMLDialogElement>('#hx-keys-sheet', sh.app);
  drawStore(sd); drawKeys(ks);
  const shut = (d: HTMLDialogElement): void => { if (d.open) d.close(); };
  for (const d of [sd, ks, el.settings]) {
    d.addEventListener('click', (e) => { if (e.target === d) shut(d); else if (d !== el.settings && (e.target as Element).closest('[data-dialog-close]')) shut(d); });
  }
  ks.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement; if (t.id !== 'hx-keys-filter') return;
    const b = $('#hx-keys-body', ks); b.innerHTML = keysTableHTML(t.value); kit.wire(b);
  });
  for (const d of [ks, el.settings, sd]) d.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d.open && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); shut(d); } });
  const tabStops = (d: HTMLElement): HTMLElement[] => $$(FOCUSABLE, d).filter((n) => {
    const r = n as HTMLInputElement;
    return visible(n) && n.tabIndex >= 0 && !(r.type === 'radio' && !r.checked && $$<HTMLInputElement>('input[type="radio"][name="' + r.name + '"]', d).some((x) => x.checked));
  });
  for (const d of [ks, el.settings, sd]) kit.keepTab(d, () => tabStops(d));
}
