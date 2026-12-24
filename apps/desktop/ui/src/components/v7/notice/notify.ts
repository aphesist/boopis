import { frag, tokenMs } from '../../../core/dom';
import { wire } from '../wire';
import { keyboardFocus } from '../../modality';
import { topDialog } from '../dialog/over';
import { notice } from './notice';

export interface NotifyOpts {
  action?: { label: string; onClick?: () => void } | undefined; ms?: number | undefined; tone?: 'neutral' | 'owe' | 'accent' | 'red' | undefined;
  title?: string | undefined;
  icon?: string | undefined;
}
interface Item { text: string; o: NotifyOpts }
const Q = { wait: [] as Item[], cur: null as Item | null, pending: null as Item | null, node: null as HTMLElement | null, timer: 0, next: 0, holdMs: 3000 };

const fadeMs = (): number => Math.max(1, tokenMs('--dur-2', 200));
const KEYS_MS = 20_000;
const arm = (ms = Q.holdMs): void => { clearTimeout(Q.timer); Q.timer = window.setTimeout(() => { go(false); }, ms); };
const hold = (): void => { clearTimeout(Q.timer); };
const byKeys = (): boolean => { const a = document.activeElement; return !!a && !!Q.node?.contains(a) && keyboardFocus(a); };
const rest = (): void => { if (Q.cur) arm(byKeys() ? Math.max(KEYS_MS, Q.holdMs) : Q.holdMs); };
let back: HTMLElement | null = null, dialogs: MutationObserver | null = null;
const giveBack = (): void => {
  if (!Q.node?.contains(document.activeElement)) return;
  if (back?.isConnected && !back.closest('[inert]')) back.focus({ preventScroll: true }); else (document.activeElement as HTMLElement).blur();
};

function mount(n: HTMLElement): void {
  const into = topDialog() ?? document.querySelector('[data-notify-host]') ?? document.getElementById('hx-app') ?? document.body;
  if (n.parentElement !== into) into.appendChild(n);
}
function host(): HTMLElement {
  if (Q.node) { mount(Q.node); return Q.node; }
  const n = document.createElement('div');
  n.className = 'k7-notify';
  n.setAttribute('role', 'status'); n.setAttribute('aria-live', 'polite');
  mount(n);
  n.addEventListener('pointerenter', hold); n.addEventListener('pointerleave', rest);
  n.addEventListener('focusin', (e) => { if (e.relatedTarget instanceof HTMLElement && !n.contains(e.relatedTarget)) back = e.relatedTarget; rest(); });
  n.addEventListener('focusout', rest);
  n.addEventListener('keydown', (e) => { if (e.key === 'Escape' && Q.cur) { e.preventDefault(); e.stopPropagation(); go(true); } else rest(); });
  Q.node = n;
  return n;
}

function draw(): void {
  const t = Q.cur, n = Q.node;
  if (!t || !n) return;
  const o = t.o;
  const el = wire(frag(notice({
    text: t.text, place: 'floating', tone: o.tone ?? 'neutral', dismiss: true, more: Q.wait.length,
    ...(o.title ? { title: o.title } : {}), ...(o.icon ? { icon: o.icon } : {}), ...(o.action ? { actions: [{ label: o.action.label }] } : {}),
    attrs: { role: o.tone === 'red' ? 'alert' : 'none' }
  })));
  const focused = byKeys();
  if (!focused) giveBack();
  n.replaceChildren(el);
  el.querySelector<HTMLElement>('[data-kit~="Button"]')?.addEventListener('click', () => { o.action?.onClick?.(); go(true); });
  el.querySelector<HTMLElement>('[data-dismiss]')?.addEventListener('click', () => { go(true); });
  if (focused) (el.querySelector<HTMLElement>('[data-kit~="Button"]') ?? el.querySelector<HTMLElement>('[data-dismiss]'))?.focus({ preventScroll: true });
}

function show(t: Item): void {
  clearTimeout(Q.next);
  Q.pending = null; Q.cur = t;
  const n = host();
  draw();
  dialogs ??= new MutationObserver(() => { if (Q.node) mount(Q.node); });
  dialogs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  requestAnimationFrame(() => { if (Q.cur === t) n.setAttribute('data-in', ''); });
  Q.holdMs = t.o.ms || (t.o.action ? 6000 : 3000);
  arm();
}

function go(dismissed: boolean): void {
  clearTimeout(Q.timer);
  if (!Q.cur) return;
  const next = Q.wait.shift();
  if (next && dismissed) { show(next); return; }
  Q.cur = null;
  giveBack();
  dialogs?.disconnect();
  Q.node?.removeAttribute('data-in');
  if (next) { Q.pending = next; Q.next = window.setTimeout(() => { show(next); }, fadeMs()); }
}

export function notify(text: string, o: NotifyOpts = {}): HTMLElement {
  const n = host();
  if (Q.cur && !Q.wait.length && Q.cur.text === text && Q.cur.o.title === o.title) { arm(); return n; }
  if (Q.cur || Q.pending) { Q.wait.push({ text, o }); draw(); return n; }
  show({ text, o });
  return n;
}
export const notifyText = (): string => (Q.cur ? Q.node?.querySelector('.k7-notice__text')?.textContent ?? '' : '');
export const notifyQueued = (): { showing: string | null; waiting: readonly string[] } => ({ showing: Q.cur?.text ?? null, waiting: Q.wait.map((t) => t.text) });
export const notifyDismiss = (): void => { go(true); };
export function notifyReset(): void { clearTimeout(Q.timer); clearTimeout(Q.next); Q.wait = []; Q.cur = null; Q.pending = null; Q.node?.remove(); Q.node = null; dialogs?.disconnect(); back = null; }
