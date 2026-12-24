import { el, reduced } from '../../core/dom';
import { glance, liven as livenOrb, orb, orbHtml, settle } from '@boopis/ui';
import type { OrbOpts } from '@boopis/ui';
import { oc } from '@boopis/ui';
import type { BotLike } from '@boopis/ui';
import { S } from './model';

type Live = HTMLElement & { _hover?: boolean; _held?: boolean; _faceOn?: boolean };
export function liven(o: Live | null, size: number): Live | null {
  if (!o) return o;
  livenOrb(o, { size });
  const r = o.getAttribute('reaction') ?? 'idle';
  o.dataset['base'] = r === 'pose' ? 'idle' : r;
  play(o);
  return o;
}
export function orbEl(b: BotLike, size: number, opts?: OrbOpts): HTMLElement {
  const w = orb(b, { size, ...(opts ?? {}) });
  liven(w.querySelector('orb-avatar'), size);
  return w;
}
export const orbHTML = (b: BotLike, size: number, opts?: OrbOpts): string => orbHtml(b, { size, ...(opts ?? {}) });
export const livenIn = <E extends HTMLElement>(root: E): E => { for (const o of root.querySelectorAll<Live>('orb-avatar:not(.is-live)')) liven(o, +(o.getAttribute('size') ?? 20) || 20); return root; };
export function setReact(o: Live | null | undefined, r: string): void {
  if (!o) return;
  o.dataset['base'] = r;
  if (!o._hover) settle(o, r);
}
const EMOTES = ['curious', 'winkswap', 'doubletake', 'shapeshift', 'calibrate'];
const EMOTES_CALM = ['curious', 'winkswap', 'slowblink', 'calibrate'];
function play(o: Live): void {
  if (o.classList.contains('is-live')) return;
  o.classList.add('is-live');
  o.setAttribute('aria-hidden', 'true');
  o.addEventListener('click', () => oc(o, 'poke', reduced() ? 0.5 : 0.9));
  o.addEventListener('dblclick', (e) => { e.preventDefault(); const l = reduced() ? EMOTES_CALM : EMOTES; oc(o, 'emote', l[Math.floor(Math.random() * l.length)] as string); });
  o.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch') return;
    o._hover = true;
    const base = o.dataset['base'] || 'idle';
    if (base === 'idle' || base === 'happy' || base === 'done' || base === 'sleeping') { if (base === 'sleeping') oc(o, 'wakeUp'); settle(o, 'listening'); }
    oc(o, 'lookAt', e.clientX, e.clientY);
  });
  o.addEventListener('pointermove', (e) => { if (o._hover) oc(o, 'lookAt', e.clientX, e.clientY); }, { passive: true });
  o.addEventListener('pointerleave', () => {
    o._hover = false;
    settle(o, o.dataset['base'] || 'idle');
    oc(o, 'lookAt');
  });
}
export type Work = 'compute' | 'thinking';
const SPIN_EVERY = 2400;
export function orbWork(o: Element | null | undefined, kind: Work | null, rest = 'idle'): void {
  if (!o) return;
  const w = o as Live & { _work?: number };
  window.clearInterval(w._work); w._work = 0;
  if (!kind) { if (rest !== 'idle' || !o.closest('.k7-lrow, .k7-tile')) setReact(w, rest); return; }
  const on = (): void => {
    if (!w.isConnected) { window.clearInterval(w._work); w._work = 0; return; }
    w.dataset['base'] = kind;
    if (w.getAttribute('idle-motion') === 'off') w.setAttribute('idle-motion', 'calm');
    if (!w._hover && w.getAttribute('reaction') !== kind) w.setAttribute('reaction', kind);
    if (kind === 'compute' && !reduced()) oc(w, 'spin');
  };
  on();
  w._work = window.setInterval(on, SPIN_EVERY);
}
export function botWork(id: string, kind: Work | null, rest = 'idle'): void {
  const sel = String(id).replace(/["\\]/g, '');
  for (const o of document.querySelectorAll('.ui-orb[data-bot="' + sel + '"] > orb-avatar')) { if (!o.closest('[data-iv-busy]')) orbWork(o, kind, rest); }
}
export function orbButton(b: BotLike, size: number, label: string, opts?: OrbOpts): HTMLButtonElement & { orb: Live } {
  const w = orbEl(b, size, opts);
  const btn = el('button', { class: 'ui-orb-btn bt-orb-btn', type: 'button', 'aria-label': label }, w) as HTMLButtonElement & { orb: Live };
  const o = w.querySelector('orb-avatar') as Live;
  btn.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); oc(o, 'poke', reduced() ? 0.5 : 0.9); } });
  btn.addEventListener('focus', () => { if (!o._hover && (o.dataset['base'] || 'idle') === 'idle') settle(o, 'listening'); });
  btn.addEventListener('blur', () => { if (!o._hover) settle(o, o.dataset['base'] || 'idle'); });
  btn.orb = o;
  return btn;
}
let leadDone = false;
export function leadOrb(): void {
  if (leadDone) return;
  leadDone = true;
  glance.lead(() => (S.log?.querySelector('.bt-iv-head orb-avatar') ?? S.presence), { skip: (o) => !!(o as Live)._hover || !!(o as Live)._held });
}
export function repaintOrbs(): void {
  for (const root of [S.viewRoot, S.listWrap]) {
    if (!root) continue;
    for (const o of root.querySelectorAll('orb-avatar')) for (const a of ['color', 'eye-color']) { const v = o.getAttribute(a); if (v) o.setAttribute(a, v); }
  }
}
export interface Follower {
  track(): void;
  hold(px: number, py: number): void;
  release(): void;
  glance(px: number, py: number, ms?: number): void;
  faceOn(ms?: number): void;
  dispose(): void;
}
const FOLLOWERS = new Set<Follower>();
let followPt: { x: number; y: number } | null = null, followRaf = 0, followOn = false;
function listenForPointer(): void {
  if (followOn) return;
  followOn = true;
  addEventListener('pointermove', (e) => {
    followPt = { x: e.clientX, y: e.clientY };
    if (!followRaf) followRaf = requestAnimationFrame(() => { followRaf = 0; for (const f of FOLLOWERS) f.track(); });
  }, { passive: true });
}
export function capLook(vx: number, vy: number, width: number): { x: number; y: number } {
  const max = 0.3 * Math.max(250, width * 1.65), len = Math.hypot(vx, vy);
  return len > max ? { x: vx * max / len, y: vy * max / len } : { x: vx, y: vy };
}
export function gentleFollow(getOrb: () => Live | null, k: number): Follower {
  listenForPointer();
  let rest = 0, held = false, holdT = 0;
  const aim = (o: Live, px: number, py: number): void => {
    const r = o.getBoundingClientRect(); if (!r.width) return;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const v = capLook((px - cx) * k, (py - cy) * k, r.width);
    oc(o, 'lookAt', cx + v.x, cy + v.y);
  };
  const f: Follower = {
    track(): void {
      const o = getOrb(); if (!o || !o.isConnected || held || o._hover || o._faceOn || !followPt) return;
      aim(o, followPt.x, followPt.y);
      clearTimeout(rest); rest = window.setTimeout(() => { const q = getOrb(); if (q && !held && !q._faceOn) oc(q, 'lookAt'); }, 1600);
    },
    hold(px, py): void { const o = getOrb(); if (!o || o._faceOn) return; held = true; o._held = true; clearTimeout(rest); aim(o, px, py); },
    release(): void { held = false; const o = getOrb(); if (o) o._held = false; if (o && !o._faceOn) oc(o, 'lookAt'); },
    glance(px, py, ms): void { const o = getOrb(); if (!o || held || o._faceOn) return; o._held = true; aim(o, px, py); clearTimeout(rest); rest = window.setTimeout(() => { o._held = false; oc(o, 'lookAt'); }, ms || 1100); },
    faceOn(ms): void {
      const o = getOrb(); if (!o) return;
      o._faceOn = true; clearTimeout(holdT); clearTimeout(rest);
      const r = o.getBoundingClientRect(); oc(o, 'lookAt', r.left + r.width / 2, r.top + r.height / 2);
      holdT = window.setTimeout(() => { o._faceOn = false; oc(o, 'lookAt'); }, ms || 520);
    },
    dispose(): void { FOLLOWERS.delete(f); clearTimeout(rest); clearTimeout(holdT); }
  };
  FOLLOWERS.add(f);
  return f;
}
