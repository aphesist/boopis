import type { OrbAvatar } from '../../vendor/orb-avatar';
import { attrs, frag, onReducedChange, reduced } from '../core/dom';
import { botState } from './bot-state';
import type { BotLike } from './bot-state';
import { lookAttrs, lookOf } from './look';
import { FACE_SCALE_MAX, HOME, REST_REACTION } from './orb-pose';
import { modeFor, followReaction } from './orb-follow';
import { moves, sized } from './orb-states';
import type { Look } from './look';

export { lumHex } from './look';

export type OrbEl = OrbAvatar;
export interface OrbOpts {
  size?: number | undefined; render?: number | undefined; state?: string | undefined; flag?: boolean | undefined;
  motion?: 'calm' | 'lively' | 'off' | undefined; live?: boolean | undefined; still?: boolean | undefined; mode?: string | undefined;
  rest?: boolean | undefined;
  surface?: string | undefined;
}

export function oc<K extends keyof OrbAvatar>(o: Element | null | undefined, m: K, ...a: OrbAvatar[K] extends (...args: infer P) => unknown ? P : never[]): void {
  const fn = (o as unknown as Record<string, unknown> | null | undefined)?.[m as string];
  if (typeof fn === 'function') { try { (fn as (...x: unknown[]) => unknown).apply(o, a); } catch { } }
}

export const orbIsStill = (o: Pick<OrbOpts, 'live' | 'still'>, size: number): boolean => (o.live ? false : (!!o.still || size <= 16));

export const isInkBot = (b: Pick<BotLike, 'id'>): boolean => b.id === 'boopis';
export function orbHtml(b: BotLike, o: OrbOpts = {}): string {
  const size = o.size ?? 20, s = botState(o.state ? { ...b, state: o.state } : b);
  const still = orbIsStill(o, size);
  const look = lookAttrs(lookOf(b));
  const ink = isInkBot(b);
  const render = o.render && o.render !== size ? o.render : null;
  const mini = !!o.rest && !!o.still && !o.live;
  const rest = !!o.rest, atRest = s.reaction === 'idle', reaction = sized(s.reaction, size);
  return '<span class="ui-orb"' + attrs({ 'data-bot': b.id, 'data-render': render ? '' : null, style: '--o:' + size + (render ? ';--r:' + render : ''), 'data-size': size >= 40 ? 'l' : null, 'data-orb-rest': rest && !mini ? '' : null }) + '>' +
    '<orb-avatar' + attrs({ size: render ?? size, shape: ink ? 'squircle' : look.shape, color: ink ? 'var(--text-strong)' : look.color, 'data-ink': ink ? '' : null, 'eye-color': look['eye-color'] ?? 'var(' + (o.surface ?? '--bg-2') + ')', 'data-surface': o.surface ?? null, home: HOME, 'face-scale': size <= FACE_SCALE_MAX ? '1.25' : null,
      reaction: atRest ? REST_REACTION : reaction, 'idle-motion': atRest ? 'off' : o.motion ?? (rest ? 'lively' : 'calm'), mode: atRest ? 'drift' : modeFor(reaction, rest ? 'fixed' : o.mode ?? 'drift'), static: still && (!rest || mini),
      jelly: rest ? '0' : !still && reduced() ? '.12' : !still ? '.25' : null,
      'data-glance': still || atRest ? null : '', label: b.name, 'aria-hidden': 'true' }) + '></orb-avatar>' +
    (o.flag && s.attention ? '<span class="ui-dot ui-dot--flag" aria-hidden="true"></span>' : '') + '</span>';
}
export const orb = (b: BotLike, o?: OrbOpts): HTMLElement => frag(orbHtml(b, o));

export function restReact(o: Element | null | undefined, reaction: string): void {
  const held = o as (HTMLElement & { _hover?: boolean; _work?: number }) | null | undefined;
  if (!held || held._hover || held._work) return;
  followReaction(held, reaction, (next) => {
    const atRest = next === 'idle', r = atRest ? REST_REACTION : next;
    setIf(held, 'reaction', r); setIf(held, 'idle-motion', atRest ? 'off' : 'calm');
    if (atRest || moves(next)) setIf(held, 'mode', 'drift');
  });
}
export function followState(o: Element | null | undefined, reaction: string, mode = 'fixed'): void {
  if (!o) return;
  followReaction(o, reaction, (next) => { const atRest = next === 'idle'; settle(o, next); setIf(o, 'mode', atRest ? 'drift' : modeFor(next, mode)); });
}
export function settle(o: Element | null | undefined, reaction: string): void {
  if (!o) return;
  const atRest = reaction === 'idle' || reaction === REST_REACTION;
  setIf(o, 'reaction', atRest ? REST_REACTION : reaction);
  if (atRest) setIf(o, 'idle-motion', 'off'); else if (o.getAttribute('idle-motion') === 'off') o.setAttribute('idle-motion', 'calm');
}
const setIf = (o: Element, k: string, v: string): void => { if (o.getAttribute(k) !== v) o.setAttribute(k, v); };

export function paintLook(o: Element | null | undefined, look: Look): void {
  if (!o) return;
  for (const [k, v0] of Object.entries(lookAttrs(look))) {
    if (k === 'color' && o.hasAttribute('data-ink')) continue;
    const v = k === 'eye-color' && v0 === null ? 'var(' + (o.getAttribute('data-surface') ?? '--bg-2') + ')' : v0;
    if (v === null) { if (o.hasAttribute(k)) o.removeAttribute(k); } else if (o.getAttribute(k) !== v) o.setAttribute(k, v);
  }
}
export function repaintLook(root: ParentNode | null | undefined, id: string, look: Look): number {
  if (!root || !id) return 0;
  const sel = String(id).replace(/["\\]/g, '');
  const q = '.ui-orb[data-bot="' + sel + '"] > orb-avatar';
  const own = root instanceof Element && root.matches('.ui-orb[data-bot="' + sel + '"]') ? [...root.querySelectorAll(':scope > orb-avatar')] : [];
  let n = 0;
  for (const o of [...own, ...root.querySelectorAll(q)]) { paintLook(o, look); n++; }
  return n;
}

type LeadTarget = Element | (() => Element | null | undefined) | null | undefined;
export interface GlanceHost extends HTMLElement { _hover?: boolean; _held?: boolean }

let t = 0, leadT = 0, lead: LeadTarget = null, leadSkip: ((o: Element) => boolean) | null = null;
const visible = (el: Element): boolean => { const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
const step = (): string => (Math.random() < 0.25 ? '8 5' : Math.round(Math.random() * 28 - 14) + ' ' + Math.round(Math.random() * 16 - 6));
const leadOrb = (): Element | null => {
  let o: Element | null | undefined = null;
  try { o = typeof lead === 'function' ? lead() : lead; } catch { o = null; }
  return o && o.isConnected ? o : null;
};
function tick(): void {
  clearTimeout(t); t = 0;
  if (!reduced() || document.hidden) return;
  const L = leadOrb();
  const live = [...document.querySelectorAll('orb-avatar[data-glance]:not([static])')].filter((o) => o !== L && visible(o));
  for (let k = 0; k < 3 && live.length; k++) live.splice(Math.floor(Math.random() * live.length), 1)[0]?.setAttribute('gaze', step());
  t = window.setTimeout(tick, 1400 + Math.random() * 1600);
}
function leadTick(): void {
  clearTimeout(leadT); leadT = 0;
  if (!lead || !reduced() || document.hidden) return;
  const o = leadOrb();
  if (o && !o.hasAttribute('static') && visible(o)) {
    if (!o.hasAttribute('data-glance')) { o.setAttribute('data-glance', ''); o.setAttribute('jelly', '.12'); }
    const held = o.matches(':hover') || o.hasAttribute('data-glance-hold') || (leadSkip ? leadSkip(o) : false);
    if (!held) { if (Math.random() < 0.34 && typeof (o as OrbAvatar).blink === 'function') (o as OrbAvatar).blink(); else o.setAttribute('gaze', step()); }
  }
  leadT = window.setTimeout(leadTick, 1800);
}
let glanceStarted = false;
export function startGlance(): void {
  if (glanceStarted) return;
  glanceStarted = true;
  onReducedChange(() => {
    for (const o of document.querySelectorAll('orb-avatar[data-glance]')) { if (reduced()) o.setAttribute('jelly', '.12'); else if (o.getAttribute('jelly') === '.12') o.removeAttribute('jelly'); }
    if (reduced()) { tick(); leadTick(); } else { clearTimeout(t); clearTimeout(leadT); t = leadT = 0; for (const o of document.querySelectorAll('orb-avatar[data-glance][gaze]')) o.removeAttribute('gaze'); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && reduced()) { if (!t) tick(); if (!leadT) leadTick(); } });
  if (reduced()) setTimeout(tick, 600);
}
export const glance = {
  add<E extends Element>(o: E | null | undefined): E | null | undefined { if (o) o.setAttribute('data-glance', ''); if (reduced() && !t) tick(); return o; },
  lead(target: LeadTarget, opts?: { skip?: ((o: Element) => boolean) | undefined }): LeadTarget {
    lead = target ?? null; leadSkip = opts?.skip ?? null;
    if (lead && typeof lead !== 'function') glance.add(lead);
    clearTimeout(leadT); leadT = 0;
    if (lead && reduced()) leadT = window.setTimeout(leadTick, 600);
    return target;
  },
  get current(): Element | null { return leadOrb(); },
  tick
};

export function liven<E extends Element>(orbEl: E | null | undefined, o: { size?: number; live?: boolean; still?: boolean; lead?: boolean; skip?: (o: Element) => boolean } = {}): E | null | undefined {
  if (!orbEl) return orbEl;
  const size = o.size || +(orbEl.getAttribute('size') ?? 0) || 20;
  if (orbIsStill(o, size)) { orbEl.setAttribute('static', ''); orbEl.removeAttribute('data-glance'); return orbEl; }
  orbEl.removeAttribute('static');
  if (reduced()) orbEl.setAttribute('jelly', '.12');
  glance.add(orbEl);
  if (o.lead) glance.lead(orbEl, o.skip ? { skip: o.skip } : undefined);
  return orbEl;
}
