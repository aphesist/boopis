/* The dock on the v7 kit (DESIGN-SYSTEM.md v7 21.4; the kit's Dock, `components/v7/dock/dock.ts`). Registers as the `dock` module.

   What it is for: reaching your bots and their asks while you work in a session. It is the Sessions tab's alone (never in the
   Bots tab), and it is not drawn until you have a bot of your own (boopis alone does not count; a session alone never draws it).

   One shape (the owner, 29 November: "it feels bad, looks bad, and is badly drawn"). Where the notch's edges are and where every orb
   stands come from one function, the kit's `notchShape` (components/v7/dock/shape.ts), fed the count, the state and the open card's
   lines: never a measured element, so there is no race with a layout that has not painted, and the same input always draws the same
   shape. The orbs sit on the notch's centre axis with equal padding on both sides; the end slots (a hovered bot's name and state, or
   the ask pill) stand on both sides at the same distance, so a hover never moves the orb under the pointer.

   One motion. The dock's box takes the shape it is going to at once; what you see moves there:
   - the slab's path follows a critically damped spring on its width, its height and how open it is (retargeted mid-flight, never
     queued, never overshooting): one continuous shape from the row into a card or the asks and back;
   - the orbs, "N more" and the end slots move by their own transform alone (their place from the axis, a gentle growth in place on
     a hover), drawn from the same pose as the slab on every frame;
   - the open panel fades in once the shape has nearly reached it, and out before it shrinks, so nothing stands outside the black.
   Reduced motion: the shape is there at once, and the panel fades in a short cross-fade.

   WebKitGTK (tests/e2e/dock_webkit.py): the live orbs are made once, in place, and never taken out of the page (finding 15). A bot past
   what fits is out of the row but still drawn (`data-out`). Nothing is clipped with `clip` or `clip-path`, nothing is centred by a
   -50% translation. A card's head orb is made once and takes the next bot's look in place when the card changes bot (finding 17).

   Listens: hx:layout, hx:state, hx:theme, hx:nav, and the provider's bots and waits. Emits: hx:dock (the room the composer keeps
   above it), hx:bot-select. Every decision and message is a provider command. */
import { emit, on } from '../../core/bus';
import { register, setDockApi } from '../../core/registry';
import { getLayout, setState, state as appState } from '../../core/state';
import { $$, clamp, isMac, onReducedChange, reduced } from '../../core/dom';
import { announce, botLabel, botState, drawnColour, FACE_SCALE_MAX, kit, lookOf, oc, orbHtml, paintLook, repaintLook, restReact, settle } from '@boopis/ui';
import type { AskCardOpts, DockBot, DockLine, NotchShape } from '@boopis/ui';
import { data } from '../../data';
import type { Bot, ThreadMessage, Wait } from '../../data';
import { asksOf, askWords, BOOPIS_ID, ordered, ownBots, shows } from './model';
import { composeTools, later, mentionChips, micUnavailable, voiceNeedsSetup } from '../chat/compose';
import { mentionCtx } from '../chat/refs';
import { dockRoom } from './geometry';

/* the kit's geometry (shape.ts): the row, the compact row (board K08) and open */
const G = kit.dockGeometry, P = kit.dockParts;
const ROW = G.row, OPEN = G.open, COMPACT = G.compact;
/** the slab's stage: an SVG as large as the largest shape, its foot on the dock's foot and its middle on the axis */
const STAGE = { w: OPEN.w + 2 * OPEN.F, h: OPEN.h };
/** "Compact dock when idle": how long nothing new has to need you, and nobody point at the dock, before the row eases to compact */
const IDLE_MS = 10000;
/** the 200 ms the dock's arrival and departure take (--dur-2) */
const ROW_MS = 200;

type Open = null | { kind: 'stack' } | { kind: 'card'; id: string };
const S = {
  bots: [] as Bot[], threads: {} as Record<string, ThreadMessage[]>, waits: [] as Wait[], runs: new Set<string>(),
  open: null as Open, hover: null as string | null, focus: null as string | null,
  /** drawn now (risen), and wanted (it is rising or will) */
  shown: false, want: false, seq: 0,
  /** the row is in its compact geometry now (the setting on, and idle) */
  compact: false,
  /** bot ids in the row's order, and how many show */
  rank: [] as string[], fitN: 0,
  timeScale: 1, mounted: false, width: 0,
  /** the shape the dock is going to (the box has it already; the slab is on its way) */
  shape: null as NotchShape | null
};
const ph = (): HTMLElement => document.createElement('div');
const X = {
  slot: ph(), root: ph(), dock: ph(), row: ph(), path: null as SVGPathElement | null, svg: null as SVGSVGElement | null,
  more: null as HTMLElement | null, end: null as HTMLElement | null,
  /** the two panels, each made once: a bot's card (it changes bot in place) and the asks */
  card: null as HTMLElement | null, stack: null as HTMLElement | null, cardBot: null as string | null,
  orbs: new Map<string, HTMLButtonElement>(), composers: new Map<string, CardComposer>()
};
/** a bot's composer in its card: the kit's dock Composer in a slot of its own, kept per bot so a draft survives the card closing */
interface CardComposer { slot: HTMLElement; listening: boolean; draw(): void; stop(): void }
const T = (ms: number): number => (reduced() ? 0 : ms / S.timeScale);
const botById = (id: string | null | undefined): Bot | undefined => S.bots.find((b) => b.id === id);
const nameOf = (id: string): string => botById(id)?.name ?? id;
const asks = (): Wait[] => asksOf(S.waits, S.bots);
const stateWords = (b: Bot): [string, 'owe' | 'neutral'] => { const s = botState(b); return [s.word, s.attention ? 'owe' : 'neutral']; };
const dockBot = (b: Bot): DockBot => ({ id: b.id, name: b.name, shape: b.shape, color: b.color, state: b.state, attention: b.attention, paused: b.paused, needs: !!botState(b).attention, ink: b.id === BOOPIS_ID });
const HINT = `Enter opens its card, and ${isMac ? 'Command' : 'Control'}+Enter the full chat.`;
const panelOf = (o: Open): HTMLElement | null => (o?.kind === 'card' ? X.card : o?.kind === 'stack' ? X.stack : null);

/* ───────── the motion: one pose, the notch and everything in it together ───────── */
/* What is drawn is a pose: the notch's width, height and how open it is, and each item's place from the axis, its seen size and how
   visible it is. A change of shape sets a new target pose; on every frame the pose drawn is the one between where it was and the target
   at one progress `p`, a critically damped spring, so the notch, the orbs, their gaps and the end slots move as one and never apart.
   Every rule the two poses keep (an orb inside the notch, two orbs apart) is linear in the pose, so every pose between them keeps it
   too. A new target mid-flight starts from the pose drawn now, keeping its speed: never a queue, a jump or a stutter. Only paint
   and transforms are written per frame (the path, each item's transform, opacity), never layout. */
interface Item { x: number; v: number; a: number }
interface Pose { w: number; h: number; o: number; y: number; sx: number; sw: number; items: Map<HTMLElement, Item> }
const pose = (): Pose => ({ w: 0, h: 0, o: 0, y: 0, sx: 0, sw: 0, items: new Map() });
const M = { from: pose(), to: pose(), cur: pose(), p: 1, v: 0, raf: 0, last: 0 };
/** the spring's rate (per second): settles in about 0.35 s */
const RATE = 18;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** the corner and flares of a shape `h` tall: the compact row's (24) at 48, the row's and the open dock's (30) from 72 */
function cornerAt(h: number): { R: number; F: number } {
  const t = clamp((h - COMPACT.h) / (ROW.h - COMPACT.h), 0, 1);
  return { R: COMPACT.R + (ROW.R - COMPACT.R) * t, F: COMPACT.F + (ROW.F - COMPACT.F) * t };
}
/** the pose between `from` and `to` at `t` */
function between(a: Pose, b: Pose, t: number): Pose {
  const items = new Map<HTMLElement, Item>();
  /* an item new to the row (a bot made, a bot that now fits) grows from nothing at its place as the others make room for it: it never
     stands over a neighbour that has not moved yet */
  for (const [el, q] of b.items) { const f = a.items.get(el) ?? { x: q.x, v: 0, a: 0 }; items.set(el, { x: mix(f.x, q.x, t), v: mix(f.v, q.v, t), a: mix(f.a, q.a, t) }); }
  return { w: mix(a.w, b.w, t), h: mix(a.h, b.h, t), o: mix(a.o, b.o, t), y: mix(a.y, b.y, t), sx: mix(a.sx, b.sx, t), sw: mix(a.sw, b.sw, t), items };
}
const px = (v: number): string => Math.round(v * 100) / 100 + 'px';
const setVar = (el: HTMLElement, n: string, v: string): void => { if (el.style.getPropertyValue(n) !== v) el.style.setProperty(n, v); };
/** draw a pose: the slab's path, the row's items, the end slots and the panels. Paint and transforms only */
function paint(q: Pose): void {
  if (!X.path) return;
  const w = Math.max(0, q.w), h = Math.max(0, q.h), { R, F } = cornerAt(h);
  if (w && h) {
    X.path.setAttribute('d', P.slabFor({ w, h, R, F }, STAGE));
    X.path.setAttribute('transform', 'translate(0 ' + (Math.round((STAGE.h - h) * 100) / 100) + ')');
  }
  setVar(X.row, '--y', px(q.y));
  /* the slots travel with the edge; their width is the words' they hold now, never squeezed between two widths (no word is cut) */
  setVar(X.row, '--dk-slot-x', px(q.sx)); setVar(X.row, '--dk-slot-w', px(M.to.sw));
  /* each item's place and seen size as its own `transform`, written whole: WebKitGTK repainted a change of the `--x`/`--k` custom
     properties under `translate`/`scale` frames late (the owner's recording: the compact row's orbs at 40 over each other), and a
     style property it repaints at once. `--x`/`--k` say the same for whoever reads them */
  for (const [el, it] of q.items) {
    const s = parseFloat(el.style.getPropertyValue('--s')) || it.v, k = Math.round((it.v / s) * 10000) / 10000;
    setVar(el, '--x', px(it.x)); setVar(el, '--k', String(k));
    const tf = 'translate(' + px(it.x) + ', ' + px(q.y) + ') scale(' + k + ')';
    if (el.style.transform !== tf) el.style.transform = tf;
    const a = it.a >= 0.999 ? '' : String(Math.round(it.a * 1000) / 1000);
    if (el.style.opacity !== a) el.style.opacity = a;
  }
  /* the end slots' words show as the notch's width reaches them, never outside the black */
  const lag = Math.max(0, M.to.w - w), ea = clamp(1 - lag / 24, 0, 1), ev = ea >= 0.999 || S.open ? '' : String(Math.round(ea * 1000) / 1000);
  const stf = 'translate(' + px(q.sx) + ', ' + px(q.y) + ')';
  for (const el of X.row.querySelectorAll<HTMLElement>('.k7-dock__cap, .k7-dock__ask')) { if (el.style.opacity !== ev) el.style.opacity = ev; if (el.style.transform !== stf) el.style.transform = stf; }
  /* the panel shows once the shape has nearly reached it (what it holds never stands outside the black), and goes before it shrinks */
  const panel = panelOf(S.open) ?? panelOf(lastOpen);
  const pa = reduced() ? (S.open ? 1 : 0) : clamp((Math.min(q.o, q.w / Math.max(1, OPEN.w)) - 0.82) / 0.18, 0, 1);
  for (const el of [X.card, X.stack]) {
    if (!el) continue;
    const v = el === panel ? pa : 0;
    const o = String(Math.round(v * 1000) / 1000);
    if (el.style.opacity !== o) el.style.opacity = o;
    const t = v >= 1 ? '' : 'translate(0px, ' + Math.round((1 - v) * 8) + 'px)';
    if (el.style.transform !== t) el.style.transform = t;
    const gone = v === 0 && (el !== panelOf(S.open));
    if (el.hasAttribute('data-gone') !== gone) el.toggleAttribute('data-gone', gone);
  }
}
/** the last panel open: it fades out with the shrinking shape after it was closed */
let lastOpen: Open = null;
/** an orb drawn at `s`: its button and its picture (the orb's `size`, which sizes the canvas its worker draws; the button's size alone
    left the picture at its old size, the compact row's orbs drawn at 40 in boxes of 24) */
function setDrawn(btn: HTMLElement, s: number): void {
  const v = s + 'px';
  if (btn.style.getPropertyValue('--s') !== v) btn.style.setProperty('--s', v);
  const wrap = btn.querySelector<HTMLElement>(':scope > .ui-orb'), face = btn.querySelector('orb-avatar');
  if (wrap && wrap.style.getPropertyValue('--o') !== String(s)) wrap.style.setProperty('--o', String(s));   /* orb.css sizes the wrapper by it */
  if (face && face.getAttribute('size') !== String(s)) face.setAttribute('size', String(s));
}
/** the orbs' drawn size once the motion has settled: the size they show (a canvas drawn at the size it is seen, never scaled) */
function settleSizes(): void {
  for (const [el, it] of M.to.items) {
    if (!el.classList.contains('k7-dock__orb') || it.a < 0.5) continue;
    const want = el.dataset['s'] ?? '';
    if (want) setDrawn(el, parseFloat(want));
  }
  paint(M.cur);   /* the same pose, its scales for the sizes now drawn */
}
function frame(now: number): void {
  M.raf = 0;
  let dt = Math.min(0.064, Math.max(0, (now - M.last) / 1000)) * S.timeScale;
  M.last = now;
  while (dt > 0) {   /* small fixed steps: a long frame never throws the spring past its target */
    const st = Math.min(dt, 0.004); dt -= st;
    M.v += (-RATE * RATE * (M.p - 1) - 2 * RATE * M.v) * st;
    M.p = Math.min(1, M.p + M.v * st);
  }
  const done = 1 - M.p < 0.0015 && Math.abs(M.v) < 0.02;
  if (done) { M.p = 1; M.v = 0; }
  M.cur = between(M.from, M.to, M.p);
  paint(M.cur);
  if (!done) M.raf = requestAnimationFrame(frame);
  else { settleSizes(); if (!S.open) lastOpen = null; }
}
/** the dock goes to a pose from the one drawn now; `snap` (and reduced motion) puts it there at once */
function poseTo(to: Pose, snap: boolean): void {
  const was = { dw: M.to.w - M.from.w, dh: M.to.h - M.from.h }, speed = M.v;
  M.from = M.cur; M.to = to;
  if (snap || reduced() || !M.cur.w) {
    M.p = 1; M.v = 0; M.cur = between(to, to, 1);
    if (M.raf) { cancelAnimationFrame(M.raf); M.raf = 0; }
    if (!S.open) lastOpen = null;
    paint(M.cur); settleSizes(); return;
  }
  /* keep the notch's speed where the new target lies the same way: the speed in px carries into the new way's progress */
  const dw = to.w - M.from.w, dh = to.h - M.from.h, big = Math.abs(dh) >= Math.abs(dw) ? [was.dh, dh] : [was.dw, dw];
  const [o, n] = big as [number, number];
  M.v = M.p < 1 && o * n > 0 && Math.abs(n) > 0.5 ? clamp((speed * o) / n, 0, 12) : 0;
  M.p = 0;
  /* drawn at once as the pose it starts from (an orb new to the row from nothing at its place, never unpainted at the axis till a frame) */
  M.from = M.cur = between(M.cur, to, 0); paint(M.cur);
  if (!M.raf) { M.last = performance.now(); M.raf = requestAnimationFrame(frame); }
}
/** the target pose for a shape: each shown orb at its place, seen at its size and scale; a bot past what fits faded out where it is;
    "N more" in the left end slot */
function poseOf(sh: NotchShape, shown: readonly HTMLElement[], out: readonly HTMLElement[]): Pose {
  const q: Pose = { w: sh.w, h: sh.h, o: S.open ? 1 : 0, y: (ROW.h - sh.rowH) / 2, sx: sh.slot?.x ?? M.cur.sx, sw: sh.slot?.w ?? M.cur.sw, items: new Map() };
  shown.forEach((el, i) => { const o = sh.orbs[i]; if (o) q.items.set(el, { x: o.x, v: o.s * o.k, a: 1 }); });
  for (const el of out) { const c = M.cur.items.get(el); q.items.set(el, { x: c?.x ?? 0, v: c?.v ?? sh.orb, a: 0 }); }
  if (X.more && sh.more) q.items.set(X.more, { x: sh.more.x + sh.more.w / 2, v: sh.more.w, a: 1 });
  return q;
}

/* ───────── the row ───────── */
function orbAttrs(b: Bot): Record<string, string> { return { 'aria-label': botLabel(b), 'aria-describedby': 'dk-hint' }; }
/** a bot's orb: made once, in place in the row (an orb made in a template and moved in is not painted by its worker) */
function addOrb(b: Bot): HTMLButtonElement {
  const html = P.orb(dockBot(b), row().orb, { attrs: orbAttrs(b) });
  const orbs = X.row.querySelectorAll('.k7-dock__orb'), last = orbs[orbs.length - 1];
  if (last) last.insertAdjacentHTML('afterend', html); else X.row.insertAdjacentHTML('afterbegin', html);
  const btn = X.row.querySelector<HTMLButtonElement>('.k7-dock__orb[data-bot="' + CSS.escape(b.id) + '"]');
  if (!btn) throw new Error('the dock could not draw ' + b.id);
  kit.wire(btn);
  X.orbs.set(b.id, btn);
  return btn;
}
/** a bot's orb follows it in place: its name, its flag, its look and its reaction (the pose at rest) */
function patchOrb(b: Bot): void {
  const btn = X.orbs.get(b.id); if (!btn) return;
  const s = botState(b);
  btn.setAttribute('aria-label', botLabel(b));
  const flag = btn.querySelector('.k7-flag');
  if (s.attention && !flag) btn.insertAdjacentHTML('beforeend', '<span class="k7-flag" aria-hidden="true"></span>'); else if (!s.attention && flag) flag.remove();
  const o = btn.querySelector('orb-avatar');
  if (o) { paintLook(o, lookOf(b)); restReact(o, X.composers.get(b.id)?.listening ? 'listening' : s.reaction); }
}
/** what the end slots hold: the hovered bot's name and state (the full row), else the ask pill (the row and the compact row, not open) */
function endWanted(): { html: string; sig: string } {
  const who = S.open || S.compact ? undefined : botById(S.hover), a = asks();
  if (who) { const [w, tone] = stateWords(who); return { html: P.cap(who.name, w, tone), sig: 'cap:' + who.id + ':' + w }; }
  if (a.length && !S.open) { const t = askWords(a, nameOf); return { html: P.ask(t), sig: 'ask:' + t }; }
  return { html: '', sig: '' };
}
/** the end slots, written in place when what they hold changes. A keyboard's focus on the pill that gives way goes to the first bot */
function drawEnd(): void {
  const want = endWanted();
  if ((X.end?.dataset['sig'] ?? '') === want.sig) return;
  const held = !!X.end && X.end.contains(document.activeElement);
  for (const el of X.row.querySelectorAll('.k7-dock__cap, .k7-dock__ask')) el.remove();
  X.end = null;
  if (held) visibleOrbs()[0]?.focus({ preventScroll: true });
  if (!want.html) return;
  X.row.insertAdjacentHTML('beforeend', want.html);
  const parts = [...X.row.querySelectorAll<HTMLElement>('.k7-dock__cap, .k7-dock__ask')];
  X.end = parts[parts.length - 1] ?? null;
  if (!X.end) return;
  X.end.dataset['sig'] = want.sig;
  /* one tab stop for the row (a toolbar): the arrows reach the pill */
  if (X.end.matches('.k7-dock__ask')) { X.end.setAttribute('aria-label', askWords(asks(), nameOf) + ', open the asks'); X.end.tabIndex = -1; }
}
function drawMore(n: number): void {
  if (!n) { X.more?.remove(); X.more = null; return; }
  if (X.more?.dataset['n'] === String(n)) return;
  const was = X.more;
  /* always right after the orbs, before the end slots: the row's markup is the same however it got there */
  const orbs = X.row.querySelectorAll('.k7-dock__orb'), last = orbs[orbs.length - 1];
  if (last) last.insertAdjacentHTML('afterend', P.more(n)); else X.row.insertAdjacentHTML('afterbegin', P.more(n));
  X.more = (last ? last.nextElementSibling : X.row.firstElementChild) as HTMLElement;
  if (was) { for (const v of ['--x', '--s']) X.more.style.setProperty(v, was.style.getPropertyValue(v)); was.remove(); }
  X.more.dataset['n'] = String(n); X.more.dataset['act'] = 'more'; X.more.tabIndex = -1;
  kit.wire(X.more);
}
/** the row's geometry now: the row's, or the compact one's */
const row = (): { w: number; h: number; pad: number; orb: number; gap: number } => (S.compact ? COMPACT : ROW);
/** the room the dock may take: at most 640, and the room around its middle between the bars (geometry.ts dockRoom) */
function room(): number {
  const L = getLayout(), vw = innerWidth;
  const r = dockRoom({ centred: appState.dockCentred, viewportW: L ? L.viewportW : vw, centerX: L ? L.centerX : vw / 2, viewLeft: L ? L.viewLeft : 0, viewRight: L ? L.viewRight : vw, flare: OPEN.F });
  return Math.min(OPEN.w, r > 0 ? r : vw - 2 * OPEN.F);
}
/** the newest session Hermes names for a bot whose thread this run has not read (`bots.admin.open`, read-only), by bot */
const recent = new Map<string, string>();
/** a card's lines (QA E3: never an empty void): its bot's last messages; with none in this run, the last thing it said as the roster
    knows it, else the title of its newest session */
function logOf(id: string): DockLine[] {
  const said = (S.threads[id] ?? []).filter((m): m is Extract<ThreadMessage, { kind: 'text' }> => m.kind === 'text' && !!m.text.trim()).slice(-G.card.lines).map((m): DockLine => ({ kind: m.who === 'you' ? 'user' : 'agent', text: m.text }));
  if (said.length) return said;
  const b = botById(id), last = b?.last?.text.trim(), title = recent.get(id);
  return last ? [{ kind: 'agent', text: last }] : title ? [{ kind: 'agent', text: title, who: 'Last session' }] : [];
}
/** a bot with nothing to show yet: what Hermes reports about it is read (as its chat does when it opens), and its newest session's
    title takes the card's line once it is in */
function readRecent(id: string): void {
  const admin = data().bots.admin;
  if (!admin || recent.has(id) || logOf(id).length) return;
  recent.set(id, '');
  void admin.open(id).then((info) => { const t = info.sessions?.[0]?.title?.trim(); if (t) { recent.set(id, t); drawLog(id); } }).catch(() => undefined);
}
/** a card's state words: what a bot at work is doing (its activity), else its state */
function cardWords(b: Bot): [string, 'owe' | 'neutral'] {
  const [w, tone] = stateWords(b), s = botState(b);
  return [!s.attention && s.busy && b.activity?.trim() ? b.activity.trim() : w, tone];
}
/** the open notch's height for what is open: a card as tall as its lines (an ask: the open size), the asks the open size */
function openH(): number {
  const o = S.open; if (!o) return ROW.h;
  if (o.kind === 'stack') return OPEN.h;
  return P.cardHeight(logOf(o.id).length, asks().some((w) => w.bot === o.id));
}
/** the dock takes its shape: order and fit, then the one function's shape, written on the box and the row's items; the slab follows */
function layoutRow(snap = false): void {
  const list = ordered(S.bots);
  S.rank = list.map((b) => b.id);
  /* the end slots are as wide as their words: the ask pill's and "N more"'s count which bots fit (a hover never changes it), and a
     hovered bot's name and state take what the row leaves them */
  const a = asks(), askText = a.length ? askWords(a, nameOf) : null;
  /* how many fit is counted from the words alone (never from fonts that may not have arrived): every render counts the same */
  const rest = P.labels({ ask: askText, more: list.length > 1 ? list.length : null, estimate: true });
  const f = P.fit(list.length, room(), rest.slot || undefined);
  S.fitN = f.shown;
  drawMore(f.more);
  drawEnd();
  const vis = list.slice(0, f.shown), hi = vis.findIndex((b) => b.id === S.hover);
  const kind = S.open ? 'open' : S.compact ? 'compact' : 'row';
  const who = X.end?.matches('.k7-dock__cap') ? botById(S.hover) : undefined;
  const lab = P.labels({ compact: kind === 'compact', ask: X.end?.matches('.k7-dock__ask') ? askText : null, cap: who ? { name: who.name, state: stateWords(who)[0] } : null, more: f.more || null });
  const slotW = Math.min(lab.slot, Math.max(rest.slot, P.slotRoomLeft(vis.length, room())));
  const sh = P.shape({ kind, n: vis.length, more: f.more > 0, slot: !!X.end, hover: hi, grow: appState.orbGrow !== false, room: room(), openH: openH(), slotW, moreW: lab.more });
  S.shape = sh;
  const items: HTMLElement[] = [], outs: HTMLElement[] = [];
  list.forEach((b, i) => {
    const btn = X.orbs.get(b.id); if (!btn) return;
    btn.style.order = String(i);   /* its rank, for whoever reads the row's order */
    const show = i < f.shown;
    /* a bot past what fits is out of the row (`data-out`: not seen, inert), never `hidden`: see dock.css */
    if (btn.hasAttribute('data-out') === show) { btn.toggleAttribute('data-out', !show); btn.inert = !show; if (show) btn.removeAttribute('aria-hidden'); else btn.setAttribute('aria-hidden', 'true'); }
    if (show) items.push(btn); else outs.push(btn);
    /* its drawn size: the size it shows once settled; while it moves between two sizes it is drawn at the larger and seen at the size
       of the pose (a canvas is drawn down, never blown up) */
    const s = show ? (sh.orbs[i]?.s ?? sh.orb) : sh.orb, was = parseFloat(btn.style.getPropertyValue('--s')) || s;
    btn.dataset['s'] = s + 'px';
    const drawn = snap || reduced() || !S.shown ? s : Math.max(was, s);
    if (was !== drawn || !btn.style.getPropertyValue('--s')) setDrawn(btn, drawn);
    const face = btn.querySelector('orb-avatar'), small = s <= FACE_SCALE_MAX;
    if (face && face.hasAttribute('face-scale') !== small) { if (small) face.setAttribute('face-scale', '1.25'); else face.removeAttribute('face-scale'); }
    btn.toggleAttribute('data-awake', show && i === hi);
  });
  P.place(X.dock, sh, [], null, { rowH: ROW.h, motion: true });
  if (X.more && sh.more) setVar(X.more, '--s', px(sh.more.w));
  /* the open panel is as tall as the shape above the row; a panel closing keeps the height it had while it fades */
  const op = panelOf(S.open), ph = (sh.h - ROW.h) + 'px';
  if (op && op.style.getPropertyValue('--dk-ph') !== ph) op.style.setProperty('--dk-ph', ph);
  if (sh.w !== S.width) S.width = sh.w;
  X.dock.style.setProperty('--dk-rest', ROW.h + 'px');
  /* one tab stop: the focused orb, else the first */
  const stop = X.orbs.get(S.focus && vis.some((b) => b.id === S.focus) ? S.focus : vis[0]?.id ?? '');
  for (const btn of X.orbs.values()) {
    const t = btn === stop ? 0 : -1;
    if (btn.tabIndex !== t) btn.tabIndex = t;
    if (btn === stop) btn.setAttribute('data-hx-focus', 'dock'); else btn.removeAttribute('data-hx-focus');
  }
  centre();
  poseTo(poseOf(sh, items, outs), snap || !S.shown);
  const cur = S.open?.kind === 'card' ? S.open.id : null;
  for (const [id, btn] of X.orbs) { if (id === cur) btn.setAttribute('aria-current', 'true'); else btn.removeAttribute('aria-current'); }
}

/** the dock on its centre line, to the device pixel. The shape's width is even, so its halves are whole pixels; where the centre line
    itself falls on a half pixel, the layout takes the whole pixel right of true (`data-half`: dock.css) and a translation takes back what
    a device pixel can show of it: half a pixel on a 2x screen, nothing at 1x */
function centre(): void {
  const L = getLayout(), cx = appState.dockCentred || !L ? innerWidth / 2 : L.centerX;
  const half = Math.abs(((2 * cx - S.width) % 2 + 2) % 2 - 1) < 0.01;
  const dpr = window.devicePixelRatio || 1, left = cx - S.width / 2;
  const nudge = half ? Math.round(left * dpr) / dpr - (left + 0.5) : 0;
  if (X.dock.hasAttribute('data-half') !== half) X.dock.toggleAttribute('data-half', half);
  const v = nudge ? nudge + 'px' : '';
  if (X.dock.style.getPropertyValue('--dk-nudge') !== v) { if (v) X.dock.style.setProperty('--dk-nudge', v); else X.dock.style.removeProperty('--dk-nudge'); }
}

/* ───────── compact when idle (board K08; Settings, General, "Compact dock when idle", off by default) ───────── */
let idleTimer = 0;
/** the row and the compact row are one dock in two shapes: 72 tall with bots of 40, or 48 with bots of 24 and the pill small */
function setCompact(on: boolean): void {
  if (S.compact === on || (on && S.open)) return;
  S.compact = on;
  if (on) { awake(S.hover, false); S.hover = null; }
  layoutRow();
}
/** something woke the dock (a pointer on it, the focus in it, a new ask, a panel): the full row, and the count to idle starts again */
function wake(): void {
  clearTimeout(idleTimer);
  if (S.compact) setCompact(false);
  if (appState.dockCompact && S.shown && !S.open) idleTimer = window.setTimeout(() => { if (appState.dockCompact && !S.open && !X.root.matches(':hover') && !X.root.contains(document.activeElement)) setCompact(true); else wake(); }, IDLE_MS / S.timeScale);
}

/* ───────── the open dock: the stack, a bot's card ───────── */
/** the standing answer's words: the scope the rules engine names with the ask, else the plain "Always allow" */
export const standingLabel = (d: { scope?: string } | null | undefined): string => (d?.scope ? 'Always for ' + d.scope : 'Always allow');
function askOpts(w: Wait): AskCardOpts {
  const b = botById(w.bot), d = w.kind === 'approval' ? w.data : null;
  return {
    /* the asker's small orb is at rest (K03: a still), its state is in the words beside it */
    variant: 'standalone', state: 'needs', ...(b ? { bot: { ...b, state: 'idle', attention: null } } : {}), who: (b?.name ?? w.who) + ' asks', ask: (d?.title || w.title) || 'Approve this step',
    ...(d?.quote ? { sub: d.quote } : {}), ...(d?.item?.length ? { command: d.item.join('\n') } : {}),
    /* what the provider can carry out: once, or deny. The standing answer needs the rules engine: it is built against `approval-rules`
       and not shown until that exists. It names the scope the engine supplies with the ask ("Always for staging", K03, K04), and is
       "Always allow" when the ask carries none. Deny is at the row's end, outlined, as the boards draw it */
    answers: [{ label: 'Hold to allow once', primary: true, hold: true }, ...(later('approval-rules') ? [{ label: standingLabel(d), value: 'always', outline: true }] : []), { label: 'Deny', value: 'deny', keys: 'esc', outline: true, end: true }],
    plain: true, rest: true, attrs: { 'data-wait': w.id }
  };
}
/** one composer per bot, kept so a draft survives: the kit's dock Composer (one line on the notch's black: the field, the mic, send),
    sending to the bot's thread. "@" names a teammate, the mic dictates (the bot's orbs listen meanwhile), Stop stops the bot's run, and
    Control+Enter opens the full chat in Bots */
function composerFor(id: string): CardComposer | null {
  const b = botById(id); if (!b || data().info.unavailable['bots.send']) return null;
  const had = X.composers.get(id);
  if (had) return had;
  const slot = document.createElement('div');
  slot.className = 'dk-composer';
  const others = (): Bot[] => S.bots.filter((x) => x.id !== id);
  const tools = composeTools(slot, {
    botId: () => id,
    mentions: {
      label: 'Bots', foot: () => 'The bot you name won’t see this chat.',
      chips: (t) => mentionChips(t, mentionCtx(others().map((x) => ({ ...x, id: x.id, name: x.name })))),
      entries: () => others().map((x) => ({ value: x.id, label: x.name, ...(x.role ? { desc: x.role } : {}), leadHTML: orbHtml(x, { size: 16, still: true }) }))
    }
  });
  const text = (): HTMLElement | null => slot.querySelector<HTMLElement>('.k7-composer__text');
  /* while you dictate, the bot's orbs (in the row and in the card's head) listen */
  const listen = (on: boolean): void => {
    made.listening = on;
    const x = botById(id); if (x) patchOrb(x);
    const head = X.cardBot === id ? X.card?.querySelector('.k7-dock__head orb-avatar') : null;
    if (head) settle(head, on ? 'listening' : x ? botState(x).reaction : 'idle');   /* back at rest, the pose at the home */
  };
  const made: CardComposer = {
    slot, listening: false,
    draw() {
      const x = botById(id); if (!x) return;
      const keep = text()?.textContent ?? '';
      slot.replaceChildren(kit.composer({ kind: 'dock', placeholder: 'Message ' + x.name, label: 'Message ' + x.name, hears: x.name, running: S.runs.has(id), voiceSetup: voiceNeedsSetup(), micOff: micUnavailable(), ...(keep ? { text: keep } : {}) }));
      tools.drawn();
    },
    stop() { tools.stop(); if (made.listening) listen(false); }
  };
  slot.addEventListener('ui:send', (ev) => {
    const t = (ev as CustomEvent<{ text: string }>).detail.text, x = botById(id);
    if (!t || !x) return;
    data().bots.send(id, t, 'dock');
    announce(`Sent to ${x.name}`);
  });
  slot.addEventListener('ui:steer', () => openInBots(id));   /* Control+Enter: the full chat */
  slot.addEventListener('ui:stop', () => { if (data().bots.stop(id)) announce('Stopped ' + nameOf(id)); });
  slot.addEventListener('ui:dictate', (ev) => listen((ev as CustomEvent<{ on: boolean }>).detail.on));
  made.draw();
  X.composers.set(id, made);
  return made;
}
/** a panel, written in place above the row once (its orbs are painted where they are made) and wired */
function makePanel(html: string): HTMLElement {
  X.row.insertAdjacentHTML('beforebegin', html);
  const p = X.row.previousElementSibling as HTMLElement;
  p.setAttribute('role', 'group');
  p.style.opacity = '0';
  p.toggleAttribute('data-gone', true);
  return p;
}
/** the card's ask, its composer and its words for the bot it shows now */
function fillCard(b: Bot): void {
  const p = X.card; if (!p) return;
  p.setAttribute('aria-label', 'Card of ' + b.name);
  const head = p.querySelector('.k7-dock__head');
  head?.querySelector('[data-act="close"]')?.setAttribute('aria-label', 'Close the card of ' + b.name);
  head?.querySelector('[data-act="open-chat"]')?.setAttribute('aria-label', 'Open ' + b.name + ' in Bots');
  const log = p.querySelector<HTMLElement>('.k7-dock__log');
  if (log) { log.setAttribute('role', 'log'); log.setAttribute('aria-label', 'Recent messages with ' + b.name); }
  drawCardAsk(b.id);
  const slot = p.querySelector<HTMLElement>('.dk-composer-slot');
  const c = composerFor(b.id);
  if (slot && c && c.slot.parentElement !== slot) slot.replaceChildren(c.slot);
  else if (slot && !c) slot.replaceChildren();
}
/** the card shows a bot: made once, then the same card takes the next bot in place. Its head orb takes the next bot's look (orb2 morphs
    shape and colour, the title pill's transition: a poke for a new shape, a blink for a colour), its name, state and lines follow */
function showCard(id: string): void {
  const b = botById(id); if (!b) return;
  if (!X.card) {
    X.card = makePanel(P.panel({ kind: 'card', bot: dockBot(b), state: cardWords(b)[0], log: logOf(id), composerHTML: '<div class="dk-composer-slot"></div>' }));
    const head = X.card.querySelector('.k7-dock__head');
    head?.querySelector<HTMLElement>('[aria-label="Close"]')?.setAttribute('data-act', 'close');
    head?.querySelector<HTMLElement>('[aria-label="Open in Bots"]')?.setAttribute('data-act', 'open-chat');
    head?.querySelector('.ui-orb')?.setAttribute('data-bot', id);
    kit.wire(X.card);
  } else if (X.cardBot !== id) {
    const orb = X.card.querySelector<HTMLElement>('.k7-dock__head orb-avatar');
    if (orb) {
      const reshape = orb.getAttribute('shape') !== (b.shape ?? 'circle'), recolour = orb.getAttribute('color') !== drawnColour(b.color ?? '');
      orb.closest('.ui-orb')?.setAttribute('data-bot', id);   /* the bot's look changes reach it (repaintLook) */
      paintLook(orb, lookOf(b));
      if (!reduced()) { if (reshape) oc(orb, 'poke', 0.5, { react: false }); else if (recolour) oc(orb, 'blink'); }
      orb.setAttribute('label', b.name);
    }
    const name = X.card.querySelector('.k7-dock__name'); if (name) name.textContent = b.name;
    X.cardBot = id;
    drawCardWords(b);
    drawLog(id, true);
  }
  X.cardBot = id;
  fillCard(b);
  readRecent(id);
}
function drawCardWords(b: Bot): void {
  const w = X.card?.querySelector('.k7-dock__head [data-kit~="StatusWord"]');
  const [text, tone] = cardWords(b);
  if (w) w.outerHTML = kit.html.statusWord({ text, tone });
}
/** the card's ask comes and goes in place, over its composer; its composer keeps its draft and focus */
function drawCardAsk(id: string): void {
  const p = X.card; if (!p) return;
  const had = p.querySelector<HTMLElement>('[data-kit~="AskCard"]'), w = asks().find((x) => x.bot === id);
  if (had && had.dataset['wait'] !== w?.id) had.remove();
  if (w && !p.querySelector('[data-wait="' + CSS.escape(w.id) + '"]')) {
    p.querySelector('.dk-composer-slot')?.insertAdjacentHTML('beforebegin', kit.html.askCard(askOpts(w)));
    kit.wire(p);
  }
}
/** the asks: written again when they change (their cards are the asks, each a new one) */
function drawStack(): void {
  const html = P.panel({ kind: 'stack', asks: asks().map(askOpts) });
  const old = X.stack;
  X.stack = makePanel(html);
  if (old) { X.stack.style.opacity = old.style.opacity; X.stack.style.transform = old.style.transform; X.stack.toggleAttribute('data-gone', old.hasAttribute('data-gone')); old.remove(); }
  X.stack.setAttribute('aria-label', 'Waiting on you');
  const close = X.stack.querySelector<HTMLElement>('.k7-dock__head [aria-label="Close"]');
  close?.setAttribute('data-act', 'close'); close?.setAttribute('aria-label', 'Close the asks');
  kit.wire(X.stack);
}
/** a card's lines follow the bot's thread in place */
function drawLog(id: string, fade = false): void {
  if (X.cardBot !== id || !X.card) return;
  const log = X.card.querySelector<HTMLElement>('.k7-dock__log'); if (!log) return;
  const html = P.log(logOf(id), nameOf(id));
  if (log.innerHTML !== html) {
    log.innerHTML = html;
    if (fade && !reduced()) log.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: T(160), easing: 'linear' });
  }
  if (S.open?.kind === 'card' && S.open.id === id) layoutRow();   /* its height follows its lines */
}
function openPanel(open: NonNullable<Open>, focus = true): void {
  if (!S.shown) return;
  if ((open.kind === 'card' && !botById(open.id)) || (open.kind === 'stack' && !asks().length)) return;
  clearTimeout(idleTimer); S.compact = false;
  const was = S.open;
  if (was?.kind === 'card') X.composers.get(was.id)?.stop();
  S.open = open; lastOpen = open;
  if (open.kind === 'card') showCard(open.id); else drawStack();
  const p = panelOf(open);
  for (const el of [X.card, X.stack]) if (el) { el.inert = el !== p; el.dataset['shown'] = el === p ? '' : 'no'; }
  if (p) p.dataset['open'] = open.kind;
  /* a panel taking another's place while the dock is open fades in at once (the shape is already open); reduced motion: every panel
     comes in as a short cross-fade */
  if (p && (reduced() ? !was : was && was.kind !== open.kind)) p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduced() ? 150 : T(160), easing: 'linear' });
  layoutRow();
  document.getElementById('hx-app')?.setAttribute('data-dock-open', open.kind);
  if (focus) {
    const to = open.kind === 'card' ? p?.querySelector<HTMLElement>('.k7-composer__text') : p?.querySelector<HTMLElement>('[data-kit~="AskCard"] [data-hold]');
    (to ?? p?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
  }
  const sc = p && kit.frameScroller(p);
  if (sc) sc.scrollTop = sc.scrollHeight;
  if (open.kind === 'card') announce('Card of ' + nameOf(open.id)); else announce('Waiting on you');
  emitDock();
}
/** back to the row: the panel fades as the shape shrinks around it, and is inert at once */
function closePanel(refocus: boolean): void {
  const was = S.open; if (!was) return;
  S.open = null;
  document.getElementById('hx-app')?.removeAttribute('data-dock-open');
  for (const el of [X.card, X.stack]) if (el) { el.inert = true; el.dataset['shown'] = 'no'; }
  if (was.kind === 'card') X.composers.get(was.id)?.stop();
  layoutRow();
  if (refocus) (was.kind === 'card' ? X.orbs.get(was.id) : (X.end?.matches('.k7-dock__ask') ? X.end : X.orbs.get(S.rank[0] ?? '')))?.focus({ preventScroll: true });
  emitDock();
  wake();
}
function toggleCard(id: string): void {
  if (S.open?.kind === 'card' && S.open.id === id) closePanel(true); else openPanel({ kind: 'card', id });
}
function openInBots(id: string): void {
  emit('hx:bot-select', { id, from: 'dock', source: 'dock' });
  setState({ tab: 'bots' });
  if (S.open) closePanel(false);
}
function decide(waitId: string, ok: boolean): void {
  data().waits.resolve(waitId, ok ? 'approved' : 'denied');
}

/* ───────── arrival and departure ───────── */
/* the boopis bot is in the row with the others (the boards: "boopis is not special, it is one of your bots"); it alone does not draw the dock */
const visibleNow = (): boolean => shows({ ownBots: ownBots(S.bots).length, tab: appState.tab, setting: appState.dock !== 'off' });
/** the dock follows what is in it, the tab and the setting. `animate`: the first bot raises it (the composer moves up first, then the
    slab rises and the orbs pop in left to right) and the last takes it away (an open panel closes, the slab sinks, then the composer
    moves down); a tab switch shows or hides it at once */
function follow(animate: boolean): void {
  const want = visibleNow();
  if (want === S.want) return;
  S.want = want;
  const my = ++S.seq;
  if (want) {
    X.root.removeAttribute('inert'); X.root.removeAttribute('aria-hidden');
    S.shown = true; layoutRow(true);
    emitDock();
    wake();
    if (!animate) { X.root.classList.add('is-snap'); X.root.dataset['in'] = ''; void X.root.offsetWidth; X.root.classList.remove('is-snap'); X.root.style.visibility = ''; return; }
    /* reduced motion: in its place at once (no travel, not one frame of it), cross-faded in */
    if (reduced()) { X.root.classList.add('is-snap'); X.root.dataset['in'] = ''; void X.root.offsetWidth; X.root.classList.remove('is-snap'); X.root.style.visibility = ''; X.root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' }); return; }
    setTimeout(() => {
      if (my !== S.seq) return;
      X.root.style.visibility = '';
      X.root.dataset['in'] = '';
      popIn(S.rank.slice(0, S.fitN));
    }, T(ROW_MS));
  } else {
    if (S.open) closePanel(false);
    clearTimeout(idleTimer);
    awake(S.hover, false); S.hover = null; S.focus = null;
    const done = (): void => { if (my !== S.seq) return; S.shown = false; X.root.style.visibility = 'hidden'; X.root.setAttribute('inert', ''); X.root.setAttribute('aria-hidden', 'true'); emitDock(); };
    if (!animate) { X.root.classList.add('is-snap'); delete X.root.dataset['in']; void X.root.offsetWidth; X.root.classList.remove('is-snap'); done(); return; }
    delete X.root.dataset['in'];
    setTimeout(done, T(ROW_MS) + 20);
  }
}
/** orbs fade in left to right (100 ms each, 40 ms apart); reduced motion: they are simply there */
function popIn(ids: readonly string[], blink?: string): void {
  if (reduced()) return;
  ids.forEach((id, i) => {
    const btn = X.orbs.get(id); if (!btn || btn.hasAttribute('data-out')) return;
    /* opacity alone: its transform is its place in the row (paint) */
    const a = btn.animate([{ opacity: 0 }, { opacity: 1 }], { duration: T(100), delay: T(i * 40), easing: 'cubic-bezier(.165, .84, .44, 1)', fill: 'backwards' });
    if (id === blink) a.addEventListener('finish', () => oc(btn.querySelector('orb-avatar'), 'blink'));
  });
}

/* ───────── the room it reports ───────── */
let sent = '';
function emitDock(): void {
  const off = appState.dock === 'off';
  const h = S.want ? ROW.h : 0;   /* the composer keeps the row's room while the dock is compact (K08) */
  const mode = off ? 'off' : S.open ? 'expanded' : 'normal';
  /* the shell reads the dock's mode here (mod+shift+J opens the asks and folds them again; modules/shell/actions.ts) */
  if (X.root.dataset['mode'] !== mode) X.root.dataset['mode'] = mode;
  const key = mode + '|' + h + '|' + S.width;
  if (key === sent) return;
  sent = key;
  emit('hx:dock', { mode, page: S.open?.kind ?? 'bots', width: S.width, height: h, rest: h });
}

/* ───────── input ───────── */
function visibleOrbs(): HTMLButtonElement[] { return S.rank.slice(0, S.fitN).map((id) => X.orbs.get(id)).filter((b): b is HTMLButtonElement => !!b); }
function setHover(id: string | null): void { if (S.hover === id) return; awake(S.hover, false); S.hover = id; awake(id, true); layoutRow(); }
/** a hovered bot comes alive out of its pose, and settles back into it when the pointer leaves (ORBS.md section 23: a hover is a state
    like any other, and the home pose holds only at rest). A bot already in a state keeps it. Reduced motion: it stays as it is */
function awake(id: string | null, on: boolean): void {
  const b = botById(id), o = id ? X.orbs.get(id)?.querySelector<HTMLElement & { _hover?: boolean }>('orb-avatar') : null;
  if (!b || !o) return;
  const r = X.composers.get(b.id)?.listening ? 'listening' : botState(b).reaction;
  if (!on) { if (o._hover) { o._hover = false; restReact(o, r); } return; }   /* only a bot this woke is put back */
  if (r !== 'idle' || reduced()) return;
  o._hover = true;   /* restReact leaves a woken orb alone until the pointer has left */
  o.setAttribute('reaction', 'idle'); o.setAttribute('idle-motion', 'lively');
}
/** the pointer over the dock: an orb of the row is hovered (it grows in place; nothing else moves, so the orb under the pointer is the
    one a click opens), the panel hovers nothing, the notch's black between the orbs keeps what was hovered */
function onPointer(e: PointerEvent): void {
  if (e.pointerType === 'touch') return;
  const t = e.target as Element;
  const o = t.closest<HTMLElement>('.k7-dock__orb');
  if (o && X.row.contains(o) && !o.hasAttribute('data-out')) setHover(o.dataset['bot'] ?? null);
  else if (t.closest('.k7-dock__panel')) setHover(null);
}
/** the last orb a pointer clicked, and when: a double-click opens that bot's full chat, wherever its second click lands */
let lastClick: { id: string; t: number } | null = null;
const DOUBLE_MS = 500;
function onClick(e: MouseEvent): void {
  const t = e.target as Element;
  if (e.detail === 2 && lastClick && performance.now() - lastClick.t < DOUBLE_MS) { const id = lastClick.id; lastClick = null; openInBots(id); return; }
  const orb = t.closest<HTMLElement>('.k7-dock__orb');
  lastClick = orb && X.row.contains(orb) && e.detail === 1 ? { id: orb.dataset['bot'] ?? '', t: performance.now() } : null;
  if (orb && X.row.contains(orb)) {
    /* a pointer's click is answered by the orb itself, a small poke (the owner's v6 decision; a smaller one under reduced motion) */
    if (e.detail > 0) oc(orb.querySelector('orb-avatar'), 'poke', reduced() ? 0.5 : 0.9);
    toggleCard(orb.dataset['bot'] ?? ''); return;
  }
  if (t.closest('.k7-dock__ask')) { openPanel({ kind: 'stack' }); return; }
  const act = t.closest<HTMLElement>('[data-act]')?.dataset['act'];
  if (act === 'more') { setState({ tab: 'bots' }); return; }
  if (act === 'close') { closePanel(true); return; }
  if (act === 'open-chat' && S.open?.kind === 'card') { openInBots(S.open.id); return; }
  /* an ask's Deny (its hold commits through ui:commit) */
  const chip = t.closest<HTMLElement>('[data-kit~="AskCard"] [data-kit~="Chip"][data-value="deny"]');
  const card = chip?.closest<HTMLElement>('[data-wait]');
  if (chip && card) decide(card.dataset['wait'] ?? '', false);
}
function onKey(e: KeyboardEvent): void {
  const t = e.target as HTMLElement;
  if (e.key === 'Escape' && !e.defaultPrevented) {
    const card = t.closest<HTMLElement>('[data-wait]');
    if (card && !t.closest('.k7-composer')) { e.preventDefault(); decide(card.dataset['wait'] ?? '', false); return; }
    if (S.open) { e.preventDefault(); e.stopPropagation(); closePanel(true); }
    return;
  }
  if (e.key === 'x' && !e.ctrlKey && !e.metaKey && !e.altKey) { const card = t.closest<HTMLElement>('[data-wait]'); if (card && !t.closest('.k7-composer')) { e.preventDefault(); decide(card.dataset['wait'] ?? '', false); return; } }
  if (!t.closest('.k7-dock__row')) return;
  /* the row's stops, in the order drawn: the bots, then "N more", then the ask pill */
  const orbs = visibleOrbs(), all: HTMLElement[] = [...orbs, ...(X.more ? [X.more] : []), ...(X.end?.matches('.k7-dock__ask') ? [X.end] : [])];
  const at = all.indexOf(t.closest<HTMLElement>('button') ?? t);
  if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { const b = orbs[+e.key - 1]; if (b) { e.preventDefault(); b.focus(); } return; }
  if (at < 0) return;
  const n = ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 } as Record<string, number>)[e.key];
  if (n != null) { e.preventDefault(); all[clamp(n, 0, all.length - 1)]?.focus(); return; }
  if (at >= orbs.length) return;   /* "N more" and the pill are buttons: Enter and Space press them */
  const id = orbs[at]?.dataset['bot'] ?? '';
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); openInBots(id); return; }
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCard(id); }
}

/* ───────── data ───────── */
function onBots(): void {
  const d = data();
  d.bots.subscribe((ev) => {
    if (ev.type === 'bot-created') {
      if (botById(ev.bot.id)) return;
      const b = { ...ev.bot };
      S.bots.push(b); S.threads[b.id] ??= [];
      addOrb(b);
      const was = S.want;
      layoutRow();
      follow(true);
      if (was && S.shown) popIn([b.id], b.id);
      else if (!was) { const orb = X.orbs.get(b.id); setTimeout(() => oc(orb?.querySelector('orb-avatar'), 'blink'), T(ROW_MS + 100 + 40 * S.fitN)); }
    } else if (ev.type === 'bot-archived') {
      const i = S.bots.findIndex((x) => x.id === ev.id); if (i < 0) return;
      S.bots.splice(i, 1);
      if (S.open?.kind === 'card' && S.open.id === ev.id) closePanel(false);
      if (X.cardBot === ev.id) { X.card?.remove(); X.card = null; X.cardBot = null; }
      const btn = X.orbs.get(ev.id); X.orbs.delete(ev.id);
      X.composers.get(ev.id)?.stop(); X.composers.delete(ev.id); S.runs.delete(ev.id);
      const last = !S.bots.length;
      if (last) { follow(true); setTimeout(() => btn?.remove(), T(ROW_MS) + 40); } else { btn?.remove(); layoutRow(); }
    } else if (ev.type === 'bot') {
      const b = botById(ev.bot.id); if (!b) return;
      Object.assign(b, { state: ev.bot.state, attention: ev.bot.attention, activity: ev.bot.activity, role: ev.bot.role, paused: ev.bot.paused, last: ev.bot.last });
      const look = lookOf(ev.bot); b.shape = look.shape; b.color = look.color;
      repaintLook(X.root, b.id, look);
      patchOrb(b);
      if (X.cardBot === b.id) { drawCardWords(b); drawLog(b.id); }
      layoutRow();
    } else if (ev.type === 'message') {
      if (ev.streaming || !botById(ev.botId)) return;
      (S.threads[ev.botId] ??= []).push(ev.message); drawLog(ev.botId);
    } else if (ev.type === 'message-end') {
      if (!botById(ev.botId)) return;
      const th = (S.threads[ev.botId] ??= []);
      const i = th.findIndex((x) => x.id === ev.messageId), m = th[i];
      if (!m) th.push({ kind: 'text', id: ev.messageId, who: ev.botId, t: new Date().toTimeString().slice(0, 5), text: ev.text });
      else if (m.kind === 'text') th[i] = { ...m, text: ev.text };
      drawLog(ev.botId);
    } else if (ev.type === 'thread') {
      if (!botById(ev.botId)) return;
      S.threads[ev.botId] = [...ev.messages]; drawLog(ev.botId);
    } else if (ev.type === 'run') {
      /* its composer shows Stop while the bot's run goes, in place (a draft and the caret stay) */
      if (ev.running) S.runs.add(ev.botId); else S.runs.delete(ev.botId);
      const c = X.composers.get(ev.botId); if (c) kit.composerRunning(c.slot, ev.running);
    }
  });
  d.waits.subscribe((ev) => {
    if (ev.type === 'added') { if (!S.waits.some((w) => w.id === ev.wait.id)) { S.waits.push(ev.wait); if (asksOf([ev.wait], S.bots).length) wake(); } }   /* a new ask brings the row back */
    else S.waits = S.waits.filter((w) => w.id !== ev.id);
    const open = S.open;
    if (open?.kind === 'stack') { if (asks().length) { drawStack(); if (X.stack) { X.stack.inert = false; X.stack.dataset['shown'] = ''; X.stack.dataset['open'] = 'stack'; } } else closePanel(X.root.contains(document.activeElement)); }
    else if (open?.kind === 'card') drawCardAsk(open.id);
    layoutRow();
  });
}

/* ───────── build ───────── */
function build(slot: HTMLElement): void {
  X.slot = slot;
  const root = document.createElement('div');
  root.className = 'dk';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'Dock');
  slot.appendChild(root);
  X.root = root;
  root.innerHTML = kit.html.dock({ kind: 'row', bots: [] }) + `<span class="ui-sr" id="dk-hint">${HINT}</span>`;
  X.dock = root.querySelector<HTMLElement>('.k7-dock') as HTMLElement;
  X.row = X.dock.querySelector<HTMLElement>('.k7-dock__row') as HTMLElement;
  X.svg = X.dock.querySelector<SVGSVGElement>('.k7-dock__slab');
  X.path = X.svg?.querySelector('path') ?? null;
  /* the stage: as large as the largest shape, once; the spring draws the path in it */
  X.svg?.setAttribute('viewBox', '0 0 ' + STAGE.w + ' ' + STAGE.h); X.svg?.setAttribute('width', String(STAGE.w)); X.svg?.setAttribute('height', String(STAGE.h));
  X.dock.style.setProperty('--dk-stage-w', STAGE.w + 'px'); X.dock.style.setProperty('--dk-stage-h', STAGE.h + 'px');
  for (const b of ordered(S.bots)) addOrb(b);
}

function setTimeScale(f: number): void {
  S.timeScale = clamp(+f || 1, 0.02, 4);
  const set = (n: string, ms: number): void => { if (S.timeScale === 1) X.root.style.removeProperty(n); else X.root.style.setProperty(n, Math.round(ms / S.timeScale) + 'ms'); };
  set('--dur-1', 120); set('--dur-pop', 100); set('--dur-2', 200); set('--dur-3', 300);
}

function mount(slot: HTMLElement): void {
  if (S.mounted) return;
  const d = data(), snap = d.bots.snapshot();
  S.bots = snap.bots.filter((b) => b.id !== 'default').map((b) => ({ ...b }));
  S.threads = Object.fromEntries(Object.entries(snap.threads).map(([k, v]) => [k, [...v]]));
  S.waits = [...d.waits.snapshot()];
  build(slot);
  S.mounted = true;
  X.root.style.visibility = 'hidden'; X.root.setAttribute('inert', ''); X.root.setAttribute('aria-hidden', 'true');
  /* the end slots' fonts may not be in yet (the app's first view loads them): the dock is not painted until they are, so its first width is its real one */
  P.measureIn(X.dock); const fonts = P.fontsIn(); if (fonts) { X.dock.style.visibility = 'hidden'; void fonts.then(() => { X.dock.style.visibility = ''; P.forgetWidths(); layoutRow(true); }); }
  layoutRow(true); follow(false); emitDock();

  X.root.addEventListener('click', onClick);
  X.root.addEventListener('keydown', onKey);
  X.root.addEventListener('ui:commit', (e) => { const card = (e.target as Element).closest<HTMLElement>('[data-wait]'); if (card) decide(card.dataset['wait'] ?? '', true); });
  X.dock.addEventListener('pointerover', onPointer);
  X.dock.addEventListener('pointermove', onPointer);
  /* leaving the notch puts everything back: nothing stays grown */
  X.dock.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') setHover(null); });
  X.row.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' && !X.dock.matches(':hover')) setHover(null); });
  /* pointing at the dock, or the focus coming into it, brings the full row back from compact */
  X.root.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') wake(); });
  X.dock.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') wake(); });
  X.root.addEventListener('focusin', () => wake());
  X.row.addEventListener('focusin', (e) => { const o = (e.target as Element).closest<HTMLElement>('.k7-dock__orb'); const id = o && o.matches(':focus-visible') ? o.dataset['bot'] ?? null : null; for (const b of X.orbs.values()) b.toggleAttribute('data-focus', b === o && !!id); if (S.focus !== id) { S.focus = id; layoutRow(); } });
  X.row.addEventListener('focusout', (e) => { if (X.row.contains(e.relatedTarget as Node | null)) return; for (const b of X.orbs.values()) b.removeAttribute('data-focus'); if (S.focus) { S.focus = null; layoutRow(); } });
  /* a click outside returns the dock to rest; a press inside a menu or popover the dock opened counts as inside */
  document.addEventListener('pointerdown', (e) => {
    if (!S.open) return;
    const t = e.target as Element | null;
    if (!t || X.root.contains(t) || t.closest('[data-floating], .k7-pop, .k7-tip')) return;
    closePanel(false);
  }, true);
  onReducedChange(() => layoutRow(true));
  /* the fonts arrived: the end slots' words take their real width */
  if (document.fonts?.addEventListener) document.fonts.addEventListener('loadingdone', () => { P.forgetWidths(); layoutRow(); });
  on('hx:layout', (l) => { if (typeof l.centerX === 'number') X.root.style.setProperty('--dk-cx', l.centerX + 'px'); layoutRow(); });
  on('hx:state', (ev) => {
    if (ev.changed.includes('orbGrow') || ev.changed.includes('dockCentred')) layoutRow();
    if (ev.changed.includes('dockCompact')) wake();   /* on: the count to idle starts; off: the full row at once */
    if (ev.changed.includes('tab')) follow(false);
    if (ev.changed.includes('dock') && !ev.initial) follow(true);
    emitDock();
  });
  on('hx:theme', () => {
    for (const o of $$('orb-avatar', X.root)) { const c = o.getAttribute('color'); if (c) o.setAttribute('color', c); const e = o.getAttribute('eye-color'); if (e) o.setAttribute('eye-color', e); }
    P.measureIn(X.dock); layoutRow();
  });
  on('hx:nav', (n) => {
    if (n.region !== 'dock') return;
    const p = panelOf(S.open);
    const all = S.open && p ? $$<HTMLElement>('button:not([disabled])', p) : visibleOrbs();
    (n.action === 'last' ? all[all.length - 1] : all[0])?.focus({ preventScroll: true });
  });
  onBots();
}

register('dock', { mount });

/** for tests: the dock is mounted once in the app's life; a test that mounts it again on a fresh page forgets the last one first */
export function forgetDock(): void {
  clearTimeout(idleTimer); if (M.raf) cancelAnimationFrame(M.raf);
  Object.assign(M, { from: pose(), to: pose(), cur: pose(), p: 1, v: 0, raf: 0, last: 0 });
  Object.assign(S, { bots: [], threads: {}, waits: [], open: null, hover: null, focus: null, shown: false, want: false, seq: S.seq + 1, compact: false, rank: [], fitN: 0, timeScale: 1, mounted: false, width: 0, shape: null });
  S.runs.clear(); X.orbs.clear(); X.composers.clear();
  X.more = null; X.end = null; X.card = null; X.stack = null; X.cardBot = null; X.path = null; X.svg = null;
  lastOpen = null; sent = '';
}

/** what the shell, the lab and the tests may call */
setDockApi({
  /* v7 has one row and one open size: 'expanded' opens the asks (when any wait), anything else returns to the row */
  setMode: (m) => { if (m === 'expanded') openPanel({ kind: 'stack' }); else if (m === 'compact') { closePanel(false); clearTimeout(idleTimer); setCompact(true); } else { closePanel(false); wake(); } },
  setOn: (v) => setState({ dock: v ? 'on' : 'off' }),
  focus: () => { (visibleOrbs().find((b) => b.tabIndex === 0) ?? visibleOrbs()[0])?.focus({ preventScroll: true }); },
  botAt: (n) => S.rank.slice(0, S.fitN)[(+n || 0) - 1] ?? null,
  openSession: (id) => openPanel({ kind: 'card', id }, false),
  openAsks: () => openPanel({ kind: 'stack' }, false),
  closeSession: () => closePanel(false),
  get state() { return { shown: S.shown, compact: S.compact, open: S.open?.kind ?? null, card: S.open?.kind === 'card' ? S.open.id : null, asks: asks().length, row: S.rank.slice(0, S.fitN), more: S.bots.length - S.fitN, hover: S.hover, width: S.width }; },
  timeScale: setTimeScale,
  hover: (x) => {
    if (x == null) { setHover(null); return; }
    const hit = visibleOrbs().find((b) => { const r = b.getBoundingClientRect(); return x >= r.left && x <= r.right; });
    setHover(hit?.dataset['bot'] ?? null);
  }
});
