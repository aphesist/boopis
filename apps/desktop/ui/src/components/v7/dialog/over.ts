import { popover } from '../../layer';
import { closeDialog, openDialog } from './presence';

export interface OverOpts { name?: string; leave?(): void; focus?: string }
export interface Over { readonly el: HTMLDialogElement; draw(card: HTMLElement): void; close(): void }

const STOPS = 'button, input, textarea, select, a[href], [tabindex]';
const stops = (d: HTMLElement): HTMLElement[] => [...d.querySelectorAll<HTMLElement>(STOPS)].filter((n) => n.tabIndex >= 0 && !n.hasAttribute('disabled') && !n.closest('[inert], [hidden]'));

export function keepTab(d: HTMLElement, find: () => HTMLElement[] = () => stops(d)): void {
  d.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.defaultPrevented || popover.current) return;
    const f = find(), first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (!first || !last) return;
    if (e.shiftKey && (a === first || !f.includes(a as HTMLElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (a === last || !d.contains(a))) { e.preventDefault(); first.focus(); }
  });
}

export const topDialog = (): HTMLDialogElement | null => [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop() ?? null;

export function openOver(o: OverOpts = {}): Over {
  const d = document.createElement('dialog');
  d.className = 'k7-over' + (o.name ? ' ' + o.name : '');
  const from = document.activeElement;
  let gone = false;
  const close = (): void => {
    if (gone) return;
    gone = true;
    const end = (): void => {
      d.remove();
      const under = topDialog(), to = from instanceof HTMLElement && from.isConnected && !from.closest('[inert]') ? from : under && stops(under)[0];
      if (!under?.contains(document.activeElement)) to?.focus({ preventScroll: true });
    };
    if (typeof d.close === 'function' && d.open) void closeDialog(d).then(end); else end();
  };
  const leave = (): void => { if (gone) return; if (o.leave) o.leave(); else close(); };
  d.addEventListener('cancel', (e) => { e.preventDefault(); e.stopImmediatePropagation(); leave(); });
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); leave(); } });
  d.addEventListener('click', (e) => { if (e.target === d || (e.target as Element).closest('[data-dialog-close]')) { e.stopPropagation(); leave(); } });
  keepTab(d);
  const focus = (): void => {
    const f = (o.focus ? d.querySelector<HTMLElement>(o.focus) : null) ?? d.querySelector<HTMLElement>('input:not([disabled])') ?? stops(d).filter((n) => n.closest('.k7-dialog__foot')).pop() ?? stops(d)[0];
    f?.focus({ preventScroll: true });
  };
  return {
    el: d,
    draw(card) {
      if (gone) return;
      d.setAttribute('aria-label', card.querySelector('.k7-dialog__title')?.textContent ?? '');
      card.classList.add('ui-scroll');
      d.replaceChildren(card);
      if (!d.isConnected) (document.getElementById('hx-app') ?? document.body).append(d);
      if (!d.open) { if (typeof d.showModal === 'function') openDialog(d); else d.setAttribute('open', ''); }
      focus();
    },
    close
  };
}
