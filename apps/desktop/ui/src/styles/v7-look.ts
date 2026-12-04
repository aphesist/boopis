/* The v7 look a person chooses in Settings › Appearance (board 14: Theme, Corners; and Motion, owner Q-3). The rounder corners are the tokens' own `data-radii="c"` values, read once
   from the tokens and written as one stylesheet after the tokens, over every v7 root (the app's surfaces, its menus and
   dialogs, the dock), with the tokens' own selectors. The accent is Iris, the tokens' own, and so are the standard corners: nothing is
   written for them.
   "Follow system" follows the system's light or dark through the theme's own switch (`setState({ theme })`). */
import { loadLook, saveLook } from '../core/settings';
import type { LookPrefs } from '../core/settings';
import { emit } from '../core/bus';

const RADII = ['--r-bubble', '--r-dialog', '--r-menu', '--r-card', '--r-tile', '--r-field', '--r-nav', '--r-tip', '--r-composer'] as const;

/** the rounder corners as the tokens set them (`[data-radii="c"]`), read from a probe; empty where no stylesheet is loaded */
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

/** the stylesheet for a look; '' for the tokens' own (standard corners) */
export function lookCSS(p: Pick<LookPrefs, 'corners'>, radii = rounder): string {
  const out: string[] = [];
  if (p.corners === 'rounder') { const d = radii(); if (d) out.push('[data-ui="v7"], [data-ui="v7"] [data-theme]{' + d + '}'); }
  return out.join('\n');
}

let mq: MediaQueryList | null = null;
let follow: ((scheme: 'dark' | 'light') => void) | null = null;
const onSystem = (): void => { if (mq && follow) follow(mq.matches ? 'light' : 'dark'); };
/** write the look (the stylesheet, and following the system or not); `setScheme` is the theme's switch */
export function applyLook(p: LookPrefs = loadLook(), setScheme?: (scheme: 'dark' | 'light') => void): void {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('hx-v7-look') as HTMLStyleElement | null;
  const css = lookCSS(p);
  if (!css) el?.remove();
  else { if (!el) { el = document.createElement('style'); el.id = 'hx-v7-look'; } document.head.appendChild(el); el.textContent = css; }
  /* the standard motion's spring: the tokens swap it on every v7 root under this attribute */
  document.documentElement.setAttribute('data-motion', p.motion);
  if (setScheme) follow = setScheme;
  if (typeof matchMedia !== 'function') return;
  mq ??= matchMedia('(prefers-color-scheme: light)');
  mq.removeEventListener('change', onSystem);
  if (p.followSystem) { mq.addEventListener('change', onSystem); onSystem(); }
}
/** keep a change and write it */
export function setLook(patch: Partial<LookPrefs>): LookPrefs {
  const next = { ...loadLook(), ...patch };
  saveLook(next);
  applyLook(next);
  emit('hx:look', {});
  return next;
}
