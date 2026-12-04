/* Orbs in the bots tab. Drawn by the library (`orb`: one wrapper, the state map, eyes cut to the surface, whatever the colour).
   Owner decision: reduced motion reduces and never freezes; `liven` / glance keep orbs over 16px live, lower the
   jelly and give small glances under reduced motion. Every live orb answers: click pokes (orb2 escalates on repeats),
   hover looks at the pointer and listens, double-click plays an emote. */
import { el, reduced } from '../../core/dom';
import { glance, liven as livenOrb, orb, orbHtml } from '@boopis/ui';
import type { OrbOpts } from '@boopis/ui';
import { oc } from '@boopis/ui';
import type { BotLike } from '@boopis/ui';
import { S } from './model';

type Live = HTMLElement & { _hover?: boolean; _held?: boolean; _faceOn?: boolean };
export function liven(o: Live | null, size: number): Live | null {
  if (!o) return o;
  livenOrb(o, { size });   /* the library's rule: live above 16px, lowered jelly and small glances under reduced motion */
  o.dataset['base'] = o.getAttribute('reaction') ?? 'idle';
  play(o);
  return o;
}
/** an orb wrapper from the library, alive */
export function orbEl(b: BotLike, size: number, opts?: OrbOpts): HTMLElement {
  const w = orb(b, { size, ...(opts ?? {}) });
  liven(w.querySelector('orb-avatar'), size);
  return w;
}
export const orbHTML = (b: BotLike, size: number, opts?: OrbOpts): string => orbHtml(b, { size, ...(opts ?? {}) });
export const livenIn = <E extends HTMLElement>(root: E): E => { for (const o of root.querySelectorAll<Live>('orb-avatar:not(.is-live)')) liven(o, +(o.getAttribute('size') ?? 20) || 20); return root; };
/** a hovered orb keeps listening and takes the new state when the pointer leaves */
export function setReact(o: Live | null | undefined, r: string): void {
  if (!o) return;
  o.dataset['base'] = r;
  if (!o._hover && o.getAttribute('reaction') !== r) o.setAttribute('reaction', r);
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
    if (base === 'idle' || base === 'happy' || base === 'done' || base === 'sleeping') { if (base === 'sleeping') oc(o, 'wakeUp'); o.setAttribute('reaction', 'listening'); }
    oc(o, 'lookAt', e.clientX, e.clientY);
  });
  o.addEventListener('pointermove', (e) => { if (o._hover) oc(o, 'lookAt', e.clientX, e.clientY); }, { passive: true });
  o.addEventListener('pointerleave', () => {
    o._hover = false;
    if (o.getAttribute('reaction') !== (o.dataset['base'] || 'idle')) o.setAttribute('reaction', o.dataset['base'] || 'idle');
    oc(o, 'lookAt');
  });
}
/* A bot at work shows it (the owner, 4 December 2026: "make the bot 'work', spin, change its eyes to those grid like eyes ... everything should
   be more visual so the user can actually see if something is indeed happening"): `compute` is orb2's working face (its grid eyes, the
   dots), and a spin turns the body now and then; `thinking` is the dots alone. The reaction is written again on every turn of the timer,
   so a row that is painted meanwhile (updateRow writes its own rest pose) does not stop it. `null` puts the orb at rest. Reduced motion
   keeps the grid eyes and leaves the spin out. */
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
/** every orb of the bot `id` on show (its row, tile, chat head, pill) at work or at rest; the picker's faces and a status line's orb have none of its own */
export function botWork(id: string, kind: Work | null, rest = 'idle'): void {
  const sel = String(id).replace(/["\\]/g, '');
  for (const o of document.querySelectorAll('.ui-orb[data-bot="' + sel + '"] > orb-avatar')) { if (!o.closest('[data-iv-busy]')) orbWork(o, kind, rest); }
}
/** the orbs you look at (header, preview, settings) sit in a library orb button: Enter or Space pokes, quietly */
export function orbButton(b: BotLike, size: number, label: string, opts?: OrbOpts): HTMLButtonElement & { orb: Live } {
  const w = orbEl(b, size, opts);
  const btn = el('button', { class: 'ui-orb-btn bt-orb-btn', type: 'button', 'aria-label': label }, w) as HTMLButtonElement & { orb: Live };
  const o = w.querySelector('orb-avatar') as Live;
  btn.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); oc(o, 'poke', reduced() ? 0.5 : 0.9); } });
  btn.addEventListener('focus', () => { if (!o._hover && (o.dataset['base'] || 'idle') === 'idle') o.setAttribute('reaction', 'listening'); });
  btn.addEventListener('blur', () => { if (!o._hover) o.setAttribute('reaction', o.dataset['base'] || 'idle'); });
  btn.orb = o;
  return btn;
}
/** the one orb you look at (the room's presence, the new-bot preview) is the library's lead orb: it always gets a
    small step under reduced motion (owner: the presence orb is always alive) */
let leadDone = false;
export function leadOrb(): void {
  if (leadDone) return;
  leadDone = true;
  glance.lead(() => (S.log?.querySelector('.bt-iv-head orb-avatar') ?? S.presence), { skip: (o) => !!(o as Live)._hover || !!(o as Live)._held });
}
/** orb2 resolves var() colours once per attribute change: re-read them when the theme changes */
export function repaintOrbs(): void {
  for (const root of [S.viewRoot, S.listWrap]) {
    if (!root) continue;
    for (const o of root.querySelectorAll('orb-avatar')) for (const a of ['color', 'eye-color']) { const v = o.getAttribute(a); if (v) o.setAttribute(a, v); }
  }
}
/* Gentle looking, for the presence orb and the new-bot preview. Every target (the pointer, a control in use, a new
   message) is pulled toward the orb by k and clamped to a small turn (about 20 degrees): orb2 aims its face at
   exactly the point it is given, and a full-angle look at a control 170px below a 128px preview pushed the face past
   the body's rim, so the eyes clipped and the silhouette tipped on every tile the pointer crossed; how far depends on
   where the shape puts its face (diamond, star, triangle, drop worst). One pointermove listener serves every
   follower; a follower whose orb is gone is skipped and can be disposed. */
export interface Follower {
  track(): void;
  hold(px: number, py: number): void;
  release(): void;
  glance(px: number, py: number, ms?: number): void;
  /** face the viewer while the body changes, so the outline blends face-on and the eyes stay inside it */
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
/** the look vector, pulled to at most 0.3 of a 250px reference (or of 1.65 widths for a big orb) */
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
