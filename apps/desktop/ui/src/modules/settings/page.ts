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

export function pageEl(id: string, title: string, scope?: { items: readonly SegItem[]; value: string }): { el: HTMLElement; body: HTMLElement } {
  const el = frag(kit.html.page({ variant: 'settings', title, ...(scope ? { scope: { ...scope, attrs: { 'data-scope': '' } } } : {}), attrs: { id: 'hx-set-' + id, 'data-page': id } }));
  kit.wire(el);
  return { el, body: el.querySelector<HTMLElement>('.k7-page__body') as HTMLElement };
}

const pending = new WeakMap<HTMLElement, string>();
const parts = new WeakMap<HTMLElement, Set<HTMLElement>>();
const shown = (host: HTMLElement): boolean => host.isConnected && !host.closest('[hidden]') && (!host.closest('dialog') || !!host.closest('dialog[open]'));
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
export function flushPage(page: HTMLElement): void {
  const set = parts.get(page); if (!set) return;
  for (const host of set) { const html = pending.get(host); if (html != null) fill(host, html); }
  set.clear();
}

export function revealPart(el: Element | null): void {
  if (!(el instanceof HTMLElement)) return;
  el.scrollIntoView?.({ block: 'nearest' });
  const f = el.matches('input, textarea, button, [tabindex]') ? el : el.querySelector<HTMLElement>('input, textarea, button, [tabindex="0"]');
  f?.focus({ preventScroll: true });
}

export function closeDialog(d: HTMLDialogElement | Element | null): void {
  if (!(d instanceof HTMLElement)) return;
  const dlg = d as HTMLDialogElement;
  if (typeof dlg.close === 'function') dlg.close(); else { dlg.removeAttribute('open'); dlg.dispatchEvent(new Event('close')); }
}
