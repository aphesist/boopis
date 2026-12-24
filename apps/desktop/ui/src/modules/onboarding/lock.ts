import { on } from '../../core/bus';
import { reduced, tokenMs } from '../../core/dom';
import { data } from '../../data';
import { ledger, metBoopis } from './ledger';

type LockMode = 'sessions' | 'bots' | null;
export const lockHold = { off: false };
const OUT = ['#hx-chrome .k7-chrome__start', '#hx-chrome .k7-chrome__centre', '#hx-chrome .k7-chrome__end > :not(.k7-chrome__wc)', '#hx-btn-new',
  '#hx-sidebar-list', '#hx-foot', '#hx-rail', '#hx-dock', '#hx-right-shell', '#hx-view-session .ss-new__zone'];
let mode: LockMode = null, held = new Set<Element>();

function lockNow(): LockMode {
  if (lockHold.off) return null;
  try {
    const l = ledger(), part = !!data().onboarding;
    if (l.sessions === 'careful' || l.sessions === 'ready') return 'sessions';
    if (l.bots === 'todo' && part && metBoopis()) return 'bots';
  } catch { }
  return null;
}
function apply(): void {
  const app = document.getElementById('hx-app');
  if (!app) return;
  if (mode) app.setAttribute('data-first-run', mode); else app.removeAttribute('data-first-run');
  const want = new Set<Element>();
  if (mode) for (const s of [...OUT, ...(mode === 'sessions' ? ['#hx-seg'] : ['#hx-tab-session'])]) for (const e of document.querySelectorAll(s)) want.add(e);
  for (const e of held) if (!want.has(e)) { e.removeAttribute('inert'); if (e.id === 'hx-tab-session') e.removeAttribute('aria-disabled'); }
  for (const e of want) { e.setAttribute('inert', ''); if (e.id === 'hx-tab-session') e.setAttribute('aria-disabled', 'true'); }
  held = want;
  if (mode !== 'sessions') document.getElementById('hx-seg')?.removeAttribute('data-shown');
}
export function syncLock(): void { mode = lockNow(); apply(); }
function releaseLock(): void { lockHold.off = true; syncLock(); }

export function showSwitch(): void {
  const seg = document.getElementById('hx-seg');
  if (!seg || seg.hasAttribute('data-shown')) return;
  seg.setAttribute('data-shown', '');
  if (typeof seg.animate !== 'function') return;
  const red = reduced(), y = getComputedStyle(seg).getPropertyValue('--sp-2').trim() || '8px', from = red ? { opacity: 0 } : { opacity: 0, transform: 'translateY(-' + y + ')' };
  seg.animate([from, red ? { opacity: 1 } : { opacity: 1, transform: 'none' }], { duration: red ? tokenMs('--dur-dip', 160) : tokenMs('--dur-3', 300), fill: 'backwards' });
}

let installed = false;
export function installLock(): void {
  if (installed) return;
  installed = true;
  for (const e of ['hx:ready', 'hx:onboarding', 'hx:chrome', 'hx:tab', 'hx:rail-drawn', 'hx:bot-select'] as const) on(e, syncLock);
  try { data().onboarding?.part?.subscribe(syncLock); } catch { }
  const out = (): void => { if (mode) releaseLock(); };
  window.addEventListener('error', out); window.addEventListener('unhandledrejection', out);
  syncLock();
}
