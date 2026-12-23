/* Layout: emits `hx:layout` (viewport coordinates) and writes the --hx-*-to targets on the elements that read them, not on #hx-app,
   so a change restyles those elements, not the page (L-code-56). OWNER RULE: the dock is always centred with the chatbox. */
import { emit } from '../../core/bus';
import { $$, onMade } from '../../core/dom';
import { setLayout, state } from '../../core/state';
import type { Layout, Tab } from '../../core/types';
import { els, sh } from './ctx';

/* every selector that reads a target (layout.test.ts checks). A reader gets them when el()/frag() builds it, when the modules mount and on each
   layout; one made otherwise after boot, or by a class change, waits for the next layout (the notice host is watched below) */
export const READERS: Record<string, string> = {
  '--hx-side-w-to': '.hx-side',
  '--hx-view-left-to': '.hx-view, .bt-col, .bt-new-col, .bt-composer-zone',
  '--hx-view-right-to': '.hx-view',
  '--hx-center-x-to': '.dk, .hx-notify > .k7-notify, .bt-composer-zone, .ss-composer',
  '--hx-title-x-to': '.hx-bar .k7-chrome',
  '--hx-title-room-to': '.hx-bar .k7-chrome',
  '--hx-col-left-to': '.bt-col, .bt-new-col',
  '--hx-col-w-to': '.bt-col, .bt-new-col, .bt-composer-zone, .ss-composer, .ss-col',
  '--hx-right-vw-to': '.hx-right',
  /* .bt-room for its ::after, which inherits it */
  '--hx-dock-space-to': '.bt-scroll, .bt-new-scroll, .bt-room, .bt-composer-zone, .ss-col, .ss-scroll, .ss-composer, .ss-new__zone, .hx-stub-empty, .ss-frame > .k7-sframe__edges, .hx-notify > .k7-notify'
};
const ANY = [...new Set(Object.values(READERS).flatMap((s) => s.split(',').map((x) => x.trim())))].join(', ');
/* the class each reader selector ends in: a cheap test before matches() on every element made or added */
const KEYS = new Set(ANY.split(',').map((x) => /\.([\w-]+)$/.exec(x.trim())?.[1] ?? ''));
const maybe = (n: HTMLElement): boolean => { for (const c of n.classList) if (KEYS.has(c)) return true; return false; };
const KEYSEL = [...KEYS].map((k) => '.' + k).join(', ');   /* classes only: a fast query, matches() then decides */
const targets: Record<string, string> = {};
/** the current targets onto one reader */
function stamp(e: HTMLElement): void {
  for (const [k, sel] of Object.entries(READERS)) {
    const v = targets[k];
    if (v !== undefined && e.style.getPropertyValue(k) !== v && e.matches(sel)) e.style.setProperty(k, v);
  }
}
/* a reader made with el() or frag() takes them as it is made, before a module reads its geometry (a thread scrolled to its end) */
onMade((n) => { if (maybe(n)) stamp(n); if (n.firstElementChild) for (const e of n.querySelectorAll<HTMLElement>(KEYSEL)) stamp(e); });
function publish(app: HTMLElement): void { for (const e of app.querySelectorAll<HTMLElement>(KEYSEL)) stamp(e); }
/** the targets onto every reader now: the shell calls it once the modules are mounted, before they draw and read their scroll heights */
export function publishTargets(): void { if (sh.app && Object.keys(targets).length) publish(sh.app); }
/* the one reader made with createElement after boot: the Notice's layer (kit notify), put in the notice host when the first notice shows */
let watcher: MutationObserver | null = null;
/** start watching the notice host; the shell calls it before mountNotices() (observers run in the order they were made) */
export function watchReaders(): void { if (!watcher && sh.app) watch(sh.app); }
function watch(app: HTMLElement): void {
  const host = app.querySelector('[data-notify-host]');
  watcher = new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) if (n instanceof HTMLElement && maybe(n)) stamp(n); });
  if (host) watcher.observe(host, { childList: true });
}

let probes: Record<string, number> = {};
const insets: Record<Tab, { left: number; right: number }> = { session: { left: 0, right: 0 }, bots: { left: 0, right: 0 } };
let layoutQueued = 0, layoutAnimate = false, layoutResized = false;
/** the next layout answers a resize of the window */
export function markResized(): void { layoutResized = true; }
let dockHeight: number | null = null;   // the dock's current height from hx:dock (rest or expanded); null until it reports

export function setInset(tab: Tab, left: number, right: number): void { insets[tab] = { left, right }; }
export function setDockHeight(h: number): boolean { if (dockHeight === null || Math.abs(dockHeight - h) > 0.5) { dockHeight = h; return true; } return false; }

function measureProbes(): void {
  probes = {};
  for (const i of $$('.hx-probe [data-probe]')) probes[i.dataset['probe'] ?? ''] = i.getBoundingClientRect().width;
}
function durMs(): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--dur-3').trim();
  const n = parseFloat(v); return /ms$/.test(v) ? n : n * 1000 || 320;
}
/** the numbers behind the layout (pure given its inputs; unit-tested) */
export interface LayoutIn { W: number; left: string; right: string; tab: Tab; dock: string; sb: number; rail: number; rw: number; rr: number; col: number; dockRest: number; dockHeight: number | null; inset: { left: number; right: number } }
export interface Solved { sideW: number; leftPush: number; leftMode: 'push' | 'overlay'; rightVW: number; rightPush: number; rightMode: 'push' | 'overlay'; centerX: number; colWidth: number; colLeft: number; marginW: number; dockSpace: number; bp: string; viewLeft: number; viewRight: number; titleX: number; titleRoom: number }
export function solveLayout(i: LayoutIn): Solved {
  const { W } = i;
  const phone = W < 640, narrow = W < 900, wide = W >= 1200;
  let sideW = 0, leftPush = 0, leftMode: 'push' | 'overlay' = 'push';
  if (i.left === 'open') {
    sideW = phone ? Math.min(W - 48, i.sb) : i.sb;
    if (narrow) { leftMode = 'overlay'; leftPush = phone ? 0 : i.rail; } else leftPush = i.sb;
  } else if (i.left === 'rail') {
    sideW = phone ? 0 : i.rail; leftPush = sideW;
  }
  /* the details pane is the window's in both tabs (board 11: a bot's details; S40: a session's); closed, it takes `rr` (nothing in v7) */
  let rightVW = i.rr, rightPush = i.rr, rightMode: 'push' | 'overlay' = 'push';
  if (i.right === 'open') {
    rightVW = phone ? W : Math.min(i.rw, W - 40);
    if (wide) rightPush = rightVW; else rightMode = 'overlay';
  }
  const viewLeft = leftPush, viewRight = W - rightPush;
  const cL = viewLeft + (i.inset.left || 0), cR = viewRight - (i.inset.right || 0);
  const centerX = (cL + cR) / 2;
  const pad = phone ? 16 : 24;   /* the boards' thread: max-width calc(100% - 48px) */
  const colWidth = Math.max(0, Math.min(i.col, cR - cL - pad * 2));
  const colLeft = centerX - colWidth / 2;
  const free = { left: Math.max(i.rail, leftMode === 'overlay' ? sideW : 0, cL), right: Math.min(cR, rightMode === 'overlay' ? W - rightVW : W) };
  const covered = !phone && (leftMode === 'overlay' || rightMode === 'overlay');
  const titleX = covered ? (free.left + free.right) / 2 : centerX, titleRoom = covered ? Math.max(0, free.right - free.left - 16) : W;
  const marginW = colWidth >= 560 ? 112 : 0;       // the call-number margin folds away on narrow columns
  /* the dock's reported height; null until it reports (then the default), and 0 when it reports nothing in it (no bot, no session: it is
     not drawn, so it keeps no room) */
  const dockSpace = i.dock === 'on' ? (typeof i.dockHeight === 'number' ? i.dockHeight : i.dockRest) : 0;
  return { sideW, leftPush, leftMode, rightVW, rightPush, rightMode, centerX, colWidth, colLeft, marginW, dockSpace, bp: phone ? 'phone' : narrow ? 'narrow' : wide ? 'wide' : 'mid', viewLeft, viewRight, titleX, titleRoom };
}

function computeLayout(): Layout {
  measureProbes();
  const app = sh.app, el = els();
  const W = app.clientWidth, H = app.clientHeight;
  const r = app.getBoundingClientRect();
  const s = solveLayout({ W, left: state.left, right: state.right, tab: state.tab, dock: state.dock, sb: probes['sb'] || 288, rail: probes['rail'] || 56, rw: probes['right'] || 340, rr: probes['rrail'] ?? 28   /* 0 in v7: the closed details pane keeps no strip */, col: probes['col'] || 720, dockRest: probes['dock'] || 72, dockHeight, inset: insets[state.tab] ?? { left: 0, right: 0 } });
  const set = (k: string, v: number): void => { targets[k] = Math.round(v * 100) / 100 + 'px'; };
  set('--hx-side-w-to', s.sideW);
  set('--hx-view-left-to', s.viewLeft);
  set('--hx-view-right-to', s.rightPush);
  set('--hx-center-x-to', s.centerX);
  set('--hx-title-x-to', s.titleX);
  set('--hx-title-room-to', s.titleRoom);
  set('--hx-col-left-to', s.colLeft);
  set('--hx-col-w-to', s.colWidth);
  set('--hx-right-vw-to', s.rightVW);
  set('--hx-dock-space-to', s.dockSpace);
  publish(app);
  if (!watcher) watch(app);
  app.dataset['margin'] = s.marginW ? 'on' : 'off';
  app.dataset['leftMode'] = s.leftMode;
  app.dataset['rightMode'] = s.rightMode;
  app.dataset['bp'] = s.bp;
  app.dataset['lcorner'] = s.viewLeft > 0 ? 'on' : 'off';
  app.dataset['rcorner'] = state.tab === 'session' && state.right === 'open' && s.rightMode === 'push' ? 'on' : 'off';

  // scrim for overlay drawers on narrow windows
  const narrow = W < 900;
  const scrimOn = narrow && ((state.left === 'open' && s.leftMode === 'overlay') || (state.right === 'open' && s.rightMode === 'overlay'));
  el.scrim.hidden = !scrimOn && !el.scrim.classList.contains('is-on');
  requestAnimationFrame(() => el.scrim.classList.toggle('is-on', scrimOn));
  if (!scrimOn) setTimeout(() => { if (!el.scrim.classList.contains('is-on')) el.scrim.hidden = true; }, 260);

  const L: Layout = {
    centerX: r.left + s.centerX, colLeft: r.left + s.colLeft, colWidth: s.colWidth,
    viewportW: window.innerWidth, viewportH: window.innerHeight,
    appLeft: r.left, appTop: r.top, appW: W, appH: H,
    viewLeft: r.left + s.viewLeft, viewRight: r.left + s.viewRight,
    leftW: s.sideW, rightW: s.rightVW, leftMode: s.leftMode, rightMode: s.rightMode,
    chromeH: probes['chrome'] || 40, dockSpace: s.dockSpace, marginW: s.marginW, composerW: s.colWidth, dock: state.dock,
    tab: state.tab, left: state.left, right: state.right,
    duration: durMs(), easing: 'var(--spring)', animate: layoutAnimate && !app.classList.contains('is-booting'), resized: layoutResized
  };
  setLayout(L);
  return L;
}
export function computeNow(): Layout { return computeLayout(); }
export function queueLayout(animate: boolean): void {
  layoutAnimate = layoutAnimate || !!animate;
  if (layoutQueued) return;
  layoutQueued = requestAnimationFrame(() => {
    layoutQueued = 0;
    if (!sh.app) return;
    const L = computeLayout();
    layoutAnimate = false; layoutResized = false;
    emit('hx:layout', L);
  });
}
export function layoutNow(animate: boolean): void {
  layoutAnimate = !!animate;
  const L = computeLayout();
  layoutAnimate = false;
  emit('hx:layout', L);
}
