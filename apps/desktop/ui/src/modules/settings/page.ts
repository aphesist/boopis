/* A Settings page: the kit's Page (settings variant: its title, the scope where it has one, its sections) as an element the dialog
   keeps. `refresh` reads again what moved while the dialog was closed; `reveal` scrolls to a part a caller named. */
import { kit } from '@boopis/ui';
import type { SegItem } from '@boopis/ui';
import { frag } from '../../core/dom';
import { morph } from '../../core/morph';

export interface Page {
  el: HTMLElement;
  refresh?: () => Promise<void>;
  reveal?: (o: { find?: string; focus?: string }) => Promise<void> | void;
  destroy?: () => void;
}

/** the page's element; its body is filled by the page module (`body`) */
export function pageEl(id: string, title: string, scope?: { items: readonly SegItem[]; value: string }): { el: HTMLElement; body: HTMLElement } {
  const el = frag(kit.html.page({ variant: 'settings', title, ...(scope ? { scope: { ...scope, attrs: { 'data-scope': '' } } } : {}), attrs: { id: 'hx-set-' + id, 'data-page': id } }));
  kit.wire(el);
  return { el, body: el.querySelector<HTMLElement>('.k7-page__body') as HTMLElement };
}

/* a page part is drawn only while it can be seen, and in place (owner test 1, 15: the hidden Settings › Bots page drew its twelve orbs
   again on every roster poll, every 15 s): a hidden page keeps what it was last given and draws it when it shows (`flushPage`, from
   the dialog's `show`); a page in sight is patched (core/morph), so a row that stays keeps its element and its orb */
const pending = new WeakMap<HTMLElement, string>();
const parts = new WeakMap<HTMLElement, Set<HTMLElement>>();
const shown = (host: HTMLElement): boolean => host.isConnected && !host.closest('[hidden]') && (!host.closest('dialog') || !!host.closest('dialog[open]'));
/** fill a page part with kit markup, wired */
export function fill(host: HTMLElement, html: string): void {
  const page = host.closest<HTMLElement>('[data-page]');
  if (host.firstChild && page && !shown(host)) {
    pending.set(host, html);
    let set = parts.get(page); if (!set) parts.set(page, (set = new Set())); set.add(host);
    return;
  }
  pending.delete(host);
  if (host.firstChild) morph(host, html); else host.innerHTML = html;
  kit.wire(host);
}
/** a page shows: what it was given while hidden is drawn now */
export function flushPage(page: HTMLElement): void {
  const set = parts.get(page); if (!set) return;
  for (const host of set) { const html = pending.get(host); if (html != null) fill(host, html); }
  set.clear();
}

/** scroll a part into view in the dialog's page, and move the focus to it */
export function revealPart(el: Element | null): void {
  if (!(el instanceof HTMLElement)) return;
  el.scrollIntoView?.({ block: 'nearest' });
  const f = el.matches('input, textarea, button, [tabindex]') ? el : el.querySelector<HTMLElement>('input, textarea, button, [tabindex="0"]');
  f?.focus({ preventScroll: true });
}

/** close the dialog a page is in (a <dialog>; where the platform has no close, its open attribute goes) */
export function closeDialog(d: HTMLDialogElement | Element | null): void {
  if (!(d instanceof HTMLElement)) return;
  const dlg = d as HTMLDialogElement;
  if (typeof dlg.close === 'function') dlg.close(); else { dlg.removeAttribute('open'); dlg.dispatchEvent(new Event('close')); }
}
