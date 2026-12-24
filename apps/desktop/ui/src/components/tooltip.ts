import { tooltipInner } from './v7/tooltip/tooltip';
import { parsePos, placeAt } from './place';
import { keyboardFocus } from './modality';
import { afterResize } from './layer';
import { read } from '../core/frame';
import type { Side } from './place';

export interface Preview { markHTML: string; name: string; text: string }
let previewOf: ((t: HTMLElement) => Preview | null) | null = null;
let node: HTMLElement | null = null, timer = 0, warm = 0, cur: Element | null = null, enabled = false;
const host = (t: Element): Element => t.closest('dialog, [data-layer-host]') ?? document.getElementById('hx-app') ?? document.body;
const tipTarget = (e: Event): HTMLElement | null => { const t = e.target; return t instanceof Element ? t.closest<HTMLElement>('[data-tip]') : null; };

function show(t: HTMLElement, now: boolean): void {
  clearTimeout(timer);
  const label = t.getAttribute('data-tip'); if (!label) return;
  timer = window.setTimeout(() => {
    if (!t.isConnected || t.closest('[inert]')) return;
    if (!node) { node = document.createElement('span'); node.className = 'k7-tip'; node.setAttribute('data-kit', 'Tooltip'); node.setAttribute('data-floating', ''); node.setAttribute('aria-hidden', 'true'); }
    const into = host(t);
    if (node.parentElement !== into) into.appendChild(node);
    const n = node;
    cur = t;
    const state = t.getAttribute('data-tip-state'), tone = t.getAttribute('data-tip-tone'), kbd = t.getAttribute('data-kbd');
    const preview = t.hasAttribute('data-tip-bot') ? previewOf?.(t) ?? null : null;
    n.toggleAttribute('data-wrap', t.hasAttribute('data-tip-wrap') || !!preview);
    n.toggleAttribute('data-preview', !!preview);
    n.innerHTML = tooltipInner({ label, ...(kbd ? { keys: kbd } : {}), ...(state ? { state: { text: state, tone } } : {}), ...(preview ? { preview } : {}) });
    const pref = parsePos(t.closest('[data-tip-pos]')?.getAttribute('data-tip-pos'));
    const side: Side = pref ? pref.side : t.getBoundingClientRect().top > innerHeight - 160 ? 'top' : 'bottom';
    const p = placeAt(n, t, { side, align: pref?.align ?? 'center' });
    n.style.setProperty('--tip-dy', p.side === 'top' ? '3px' : p.side === 'bottom' ? '-3px' : '0px');
    requestAnimationFrame(() => { if (cur === t) placeAt(n, t, { side: p.side, align: p.align }); n.classList.add('is-in'); });
  }, now || performance.now() < warm ? 0 : 480);
}
function hide(): void { clearTimeout(timer); if (cur) warm = performance.now() + 700; cur = null; if (node) node.classList.remove('is-in'); }
function enable(): void {
  if (enabled) return; enabled = true;
  document.addEventListener('pointerover', (e) => { const t = tipTarget(e); if (!t || t === cur || e.pointerType === 'touch') return; show(t, false); });
  document.addEventListener('pointerout', (e) => { const t = tipTarget(e); if (t && (!e.relatedTarget || !t.contains(e.relatedTarget as Node))) hide(); });
  document.addEventListener('focusin', (e) => { const t = tipTarget(e); if (t && keyboardFocus(t)) show(t, true); else hide(); });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); }, true);
  window.addEventListener('resize', () => {
    const t = cur; hide();
    if (t instanceof HTMLElement && t === document.activeElement && keyboardFocus(t)) afterResize(t, () => { read(() => { if (document.activeElement === t && keyboardFocus(t) && !cur) show(t, true); }); });
  });
}
export const tooltip = { enable, previewWith: (fn: ((t: HTMLElement) => Preview | null) | null): void => { previewOf = fn; }, show: (t: HTMLElement): void => show(t, true), hide, refresh: (t: HTMLElement): void => { if (cur === t) show(t, true); } };
