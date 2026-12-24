import { loadLook, saveLook } from '../core/settings';
import type { LookPrefs } from '../core/settings';
import { emit } from '../core/bus';

const RADII = ['--r-bubble', '--r-dialog', '--r-menu', '--r-card', '--r-tile', '--r-field', '--r-nav', '--r-tip', '--r-composer'] as const;

function rounder(): string {
  if (typeof document === 'undefined' || !document.body) return '';
  const probe = document.createElement('div');
  probe.setAttribute('data-ui', 'v7'); probe.setAttribute('data-radii', 'c'); probe.hidden = true;
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const decl = RADII.map((k) => [k, cs.getPropertyValue(k).trim()] as const).filter(([, v]) => v).map(([k, v]) => k + ':' + v).join(';');
  probe.remove();
  return decl;
}

export function lookCSS(p: Pick<LookPrefs, 'corners'>, radii = rounder): string {
  const out: string[] = [];
  if (p.corners === 'rounder') { const d = radii(); if (d) out.push('[data-ui="v7"], [data-ui="v7"] [data-theme]{' + d + '}'); }
  return out.join('\n');
}

let mq: MediaQueryList | null = null;
let follow: ((scheme: 'dark' | 'light') => void) | null = null;
const onSystem = (): void => { if (mq && follow) follow(mq.matches ? 'light' : 'dark'); };
export function applyLook(p: LookPrefs = loadLook(), setScheme?: (scheme: 'dark' | 'light') => void): void {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('hx-v7-look') as HTMLStyleElement | null;
  const css = lookCSS(p);
  if (!css) el?.remove();
  else { if (!el) { el = document.createElement('style'); el.id = 'hx-v7-look'; } document.head.appendChild(el); el.textContent = css; }
  document.documentElement.setAttribute('data-motion', p.motion);
  if (setScheme) follow = setScheme;
  if (typeof matchMedia !== 'function') return;
  mq ??= matchMedia('(prefers-color-scheme: light)');
  mq.removeEventListener('change', onSystem);
  if (p.followSystem) { mq.addEventListener('change', onSystem); onSystem(); }
}
export function setLook(patch: Partial<LookPrefs>): LookPrefs {
  const next = { ...loadLook(), ...patch };
  saveLook(next);
  applyLook(next);
  emit('hx:look', {});
  return next;
}
