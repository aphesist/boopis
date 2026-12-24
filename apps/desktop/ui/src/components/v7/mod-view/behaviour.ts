import { isMac } from '../../../core/dom';
import { on as onBus } from '../../../core/bus';
import { emit } from '../events';
import { wireActions } from '../button/behaviour';
import type { MenuOpts } from '../menu/menu';
import { paintLiterals } from './colours';
import type { Surface } from './colours';
import { modView, normKey } from './mod-view';
import { validateTree } from './tree';

type Opener = (anchor: HTMLElement, o: MenuOpts & { place?: 'above' | 'below'; align?: 'start' | 'end' | 'center'; onSelect?: (value: string) => void }) => HTMLElement | null;
let openMenu: Opener | null = null;
export function setModMenu(fn: Opener): void { openMenu = fn; }

const surfaceOf = (root: HTMLElement): Surface => { const s = root.dataset['surface']; return s === 'row' || s === 'band' ? s : 'pane'; };
const LIVE = new Set<HTMLElement>();
onBus('hx:theme', () => { for (const r of LIVE) { if (!r.isConnected) { LIVE.delete(r); continue; } paintLiterals(r, surfaceOf(r)); } });

export function matchesKey(e: KeyboardEvent, spec: string): boolean {
  const parts = normKey(spec).split('+'), key = parts.pop() ?? '';
  const want = { mod: parts.includes('mod'), shift: parts.includes('shift'), alt: parts.includes('alt') };
  const mod = isMac ? e.metaKey : e.ctrlKey, other = isMac ? e.ctrlKey : e.metaKey;
  if (other || mod !== want.mod || e.shiftKey !== want.shift || e.altKey !== want.alt) return false;
  return e.key.toLowerCase() === key;
}

const say = (root: HTMLElement, type: 'ui.press' | 'ui.input' | 'ui.select' | 'ui.submit', id: string | undefined, value?: string): void => {
  if (id) emit(root, 'ui:mod', { type, id, ...(value != null ? { value } : {}) });
};
const fieldValue = (f: Element | null): string => (f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement ? f.value : '');

export function wireModView(root: HTMLElement): void {
  LIVE.add(root);
  paintLiterals(root, surfaceOf(root));
  root.addEventListener('click', (e) => {
    const t = e.target as Element;
    const press = t.closest<HTMLButtonElement>('[data-mv-press]');
    if (press && root.contains(press)) { if (!press.disabled) say(root, 'ui.press', press.dataset['mvPress']); return; }
    const send = t.closest<HTMLElement>('[data-mv-send]');
    if (send && root.contains(send)) { say(root, 'ui.submit', send.dataset['mvSend'], fieldValue(root.querySelector('#' + CSS.escape(send.dataset['mvFor'] ?? '')))); return; }
    const sel = t.closest<HTMLElement>('[data-mv-select]');
    if (sel && root.contains(sel) && openMenu) {
      let opts: Array<{ label: string; value: string }> = [];
      try { opts = JSON.parse(sel.dataset['mvOptions'] ?? '[]') as typeof opts; } catch { opts = []; }
      const cur = sel.dataset['mvValue'] ?? '';
      sel.setAttribute('aria-expanded', 'true');
      openMenu(sel, {
        label: sel.getAttribute('aria-label')?.replace(/:.*$/, '') ?? 'Choose', variant: 'list', place: 'below', align: 'start',
        entries: opts.map((o) => ({ label: o.label, value: o.value, role: 'menuitemradio', checked: o.value === cur })),
        onSelect: (v) => { sel.setAttribute('aria-expanded', 'false'); say(root, 'ui.select', sel.dataset['mvSelect'], v); }
      });
    }
  });
  root.addEventListener('input', (e) => {
    const f = (e.target as Element).closest<HTMLElement>('[data-mv-input]');
    if (f && root.contains(f)) say(root, 'ui.input', f.dataset['mvInput'], fieldValue(f));
  });
  root.addEventListener('keydown', (e) => {
    const f = (e.target as Element).closest<HTMLElement>('[data-mv-submit]');
    if (f && e.key === 'Enter' && !e.isComposing && (f.dataset['mvMulti'] == null || e.ctrlKey || e.metaKey)) { e.preventDefault(); say(root, 'ui.submit', f.dataset['mvSubmit'], fieldValue(f)); return; }
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-mv-hotkey]')) {
      const spec = b.dataset['mvHotkey'];
      if (spec && !b.disabled && matchesKey(e, spec)) { e.preventDefault(); say(root, 'ui.press', b.dataset['mvPress']); return; }
    }
  });
}

export function modViewUpdate(root: HTMLElement, tree: unknown): boolean {
  if (!validateTree(tree).ok) return false;
  const a = document.activeElement as (HTMLInputElement & HTMLTextAreaElement) | null;
  const key = a && root.contains(a) ? a.getAttribute('data-mv-key') : null;
  const sel = key && a && a.selectionStart != null ? [a.selectionStart, a.selectionEnd] as const : null;
  const tpl = document.createElement('template');
  tpl.innerHTML = modView({ tree, surface: surfaceOf(root) });
  root.replaceChildren(...(tpl.content.firstElementChild?.childNodes ?? []));
  paintLiterals(root, surfaceOf(root));
  for (const g of root.querySelectorAll<HTMLElement>('.k7-acts')) wireActions(g);
  if (key) {
    const n = root.querySelector<HTMLInputElement>('[data-mv-key="' + CSS.escape(key) + '"]');
    if (n) {
      n.focus({ preventScroll: true });
      if (sel && n.setSelectionRange) { try { n.setSelectionRange(sel[0], sel[1]); } catch { } }
    }
  }
  return true;
}
