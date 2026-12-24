import { kit } from '@boopis/ui';
import type { NotifyOpts } from '@boopis/ui';
import { on } from '../../core/bus';

const STACKS = '#hx-view-session.is-active .ss-composer, #hx-view-session.is-active .ss-new__composer, #hx-view-bots.is-active .bt-composer-zone';
function stack(): HTMLElement | null {
  for (const c of document.querySelectorAll<HTMLElement>(STACKS)) {
    if (c.closest('[hidden], #hx-dock')) continue;
    const r = c.getBoundingClientRect();
    if (r.height > 0 && r.width > 0) return c;
  }
  return null;
}
function stackTop(c: HTMLElement): number {
  let top = c.getBoundingClientRect().top;
  for (const k of c.children) {
    const r = k.getBoundingClientRect();
    if (r.height > 0 && r.width > 0) top = Math.min(top, r.top);
  }
  return top;
}
export function placeNotice(host: HTMLElement | null = document.getElementById('hx-notify')): void {
  if (!host) return;
  const c = stack(), box = host.getBoundingClientRect();
  watch(c);
  if (!c || box.height === 0) host.style.removeProperty('--hx-notify-bottom');
  else host.style.setProperty('--hx-notify-bottom', Math.max(0, Math.round(box.bottom - stackTop(c))) + 'px');
  makeRoom(host);
}
function makeRoom(host: HTMLElement): void {
  const app = document.getElementById('hx-app');
  if (!app) return;
  const n = host.querySelector<HTMLElement>('.k7-notify[data-in]');
  const want = n ? Math.round(n.getBoundingClientRect().height) + 'px' : '';
  const scrollers = [...document.querySelectorAll<HTMLElement>('.hx-view.is-active :is(.ss-scroll, .bt-scroll)')];
  const room = n ? n.getBoundingClientRect().height : 0;
  if (app.style.getPropertyValue('--hx-notify-room') !== want) { if (want) app.style.setProperty('--hx-notify-room', want); else app.style.removeProperty('--hx-notify-room'); }
  if (room) for (const sc of scrollers) if (!sc.hasAttribute('data-read-up') && sc.scrollHeight - sc.scrollTop - sc.clientHeight <= room + 8) sc.scrollTop = sc.scrollHeight;
}

let sizes: ResizeObserver | null = null, watched: HTMLElement | null = null;
function watch(c: HTMLElement | null): void {
  if (c === watched || typeof ResizeObserver === 'undefined') return;
  sizes?.disconnect();
  watched = c;
  if (!c) return;
  sizes = new ResizeObserver(() => { requestAnimationFrame(() => { const host = document.getElementById('hx-notify'); if (host?.querySelector('.k7-notify[data-in]')) placeNotice(host); }); });
  sizes.observe(c);
  for (const k of c.children) sizes.observe(k);
}

export function mountNotices(): void {
  const host = document.getElementById('hx-notify');
  if (!host) return;
  new MutationObserver((list) => {
    if (list.some((m) => m.type === 'childList' || (m.target instanceof HTMLElement && m.target.hasAttribute('data-in')))) placeNotice(host);
  }).observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-in'] });
  on('hx:layout', () => { if (host.querySelector('.k7-notify[data-in]')) placeNotice(host); });
}

const owed: Array<{ text: string; o: NotifyOpts }> = [];
const booting = (): boolean => !!document.getElementById('hx-app')?.classList.contains('is-booting');
on('hx:ready', () => { for (const t of owed.splice(0)) kit.notify(t.text, t.o); });
export function notifyWhenReady(text: string, o: NotifyOpts = {}): void { if (booting()) owed.push({ text, o }); else kit.notify(text, o); }
