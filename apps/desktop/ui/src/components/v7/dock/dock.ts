/* Dock: its view (typed props to markup) and its contract. Its look is dock.css, its stories and tests stand beside it, its behaviour is behaviour.ts
   (docs/kit/RULES.md). Where everything stands is shape.ts (`notchShape`): one function, drawn the same by this still dock and by the
   app's live one (modules/dock), which moves between its shapes. */
import type { BotLike } from '../../bot-state';
import { orbHtml } from '../../orb';
import { slabPath } from '../../squircle-path';
import { askCard } from '../ask-card/ask-card';
import type { AskCardOpts } from '../ask-card/ask-card';
import { inkOrb } from '../avatar/avatar';
import { chip } from '../chip/chip';
import { composer } from '../composer/composer';
import { iconButton } from '../icon-button/icon-button';
import { scrollFrame } from '../scroll-frame/scroll-frame';
import { statusWord } from '../status-word/status-word';
import { attrs, esc, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';
import { cardHeight, DOCK_GEOMETRY, fitRow, notchShape } from './shape';
import type { DockKind, NotchShape } from './shape';

export { DOCK_GEOMETRY, cardHeight, fitRow, notchShape };
export type { DockKind, NotchShape };
export interface DockBot extends BotLike { color?: string; working?: boolean; needs?: boolean; resting?: boolean; /** the boopis bot, in ink (light on the dock) */ ink?: boolean }
/** one message of a bot's card, in the dock's compact style: one line, who and what */
export interface DockLine { kind: 'user' | 'agent'; text: string; /** who says it, where it is not you or the bot ("Last session") */ who?: string }
export interface DockOpts {
  kind?: U<DockKind>; bots: readonly DockBot[]; hover?: U<string>; focus?: U<string>; current?: U<string>; more?: U<number>;
  /** open: the stack of asks (D03 C) or a bot's card (`state` its state in words; `composerHTML` the place of the composer when the app
      draws its own there) */ open?: U<{ kind: 'stack'; asks: readonly AskCardOpts[] } | { kind: 'card'; bot: DockBot; state?: string; log: readonly DockLine[]; ask?: AskCardOpts; composerHTML?: string }>;
  /** the most width the dock may take (the room between the bars) */ room?: U<number>;
  attrs?: U<Attrs>;
}
const stateOf = (b: DockBot): [string, 'owe' | 'neutral'] => (b.needs ? ['needs you', 'owe'] : b.working ? ['working', 'neutral'] : b.resting ? ['resting', 'neutral'] : ['idle', 'neutral']);
const px = (v: number): string => (Math.round(v * 100) / 100) + 'px';
/** an item's place in the row, from the shape: its centre's offset from the axis (`--x`), its drawn size (`--s`), its scale (`--k`) */
export const orbPlace = (x: number, s: number, k = 1): string => '--x:' + px(x) + ';--s:' + px(s) + ';--k:' + k;
/** one orb of the row at size `s`. The orb is drawn at the size it shows and fills its button; a hover scales the button about its own
    centre (`--k`), so the orb under the pointer stays where it is */
export function dockOrb(b: DockBot, s: number, o: { focus?: boolean; current?: boolean; awake?: boolean; tabbable?: boolean; attrs?: Attrs; x?: number; k?: number } = {}): string {
  return '<button class="k7-reset k7-dock__orb"' + attrs({
    type: 'button', 'data-bot': b.id, 'aria-label': (b.name ?? '') + ', ' + stateOf(b)[0], 'aria-current': o.current ? 'true' : null,
    'data-focus': o.focus ? '' : null, 'data-awake': o.awake ? '' : null, tabindex: o.tabbable ? '0' : '-1', style: orbPlace(o.x ?? 0, s, o.k ?? 1), ...(o.attrs ?? {})
  }) + '>' + ((h: string) => (b.ink ? inkOrb(h) : h))(orbHtml(b, { size: s, rest: true, surface: '--dock-bg', state: b.needs ? 'needs' : b.working ? 'working' : b.resting ? 'sleeping' : undefined })) + (b.needs ? '<span class="k7-flag" aria-hidden="true"></span>' : '') + '</button>';
}
/** the right end slot under a hover or focus: the bot's name and its state (a tooltip would cover the composer's line) */
export const dockCap = (name: string, state: string, tone: 'owe' | 'neutral' = 'neutral'): string =>
  '<span class="k7-dock__cap"><b>' + esc(name) + '</b>' + statusWord({ text: state, tone }) + '</span>';
/** D03 C: the amber ask pill in the right end slot ("nina needs you", "3 need you"); it opens the stack */
export const dockAsk = (text: string): string =>
  '<button class="k7-reset k7-dock__ask" type="button" aria-haspopup="dialog"><span class="k7-dot" aria-hidden="true"></span><span class="k7-dock__ask-words">' + esc(text) + '</span></button>';
/** D01 B: "N more", to the Bots tab */
export const dockMore = (n: number, place?: string): string => chip({ label: n + ' more', attrs: { 'aria-label': n + ' more bots, in the Bots tab', 'data-more': '', ...(place ? { style: place } : {}) } });
/** a card's message on one line: who (you, or the bot) and what was said, cut where the line ends */
export const dockLine = (m: DockLine, name: string): string =>
  '<div class="k7-dock__line" data-kind="' + m.kind + '"><span class="k7-dock__who">' + esc(m.who ?? (m.kind === 'user' ? 'You' : name)) + '</span><span class="k7-dock__said">' + esc(m.text.replace(/\s+/g, ' ').trim()) + '</span></div>';
/** a card's lines: its last messages, or one quiet line */
export const dockLog = (log: readonly DockLine[], name: string): string =>
  log.length ? log.slice(-DOCK_GEOMETRY.card.lines).map((m) => dockLine(m, name)).join('') : '<div class="k7-dock__line" data-empty>No messages yet</div>';
/* ── the end slots' words, measured from the words and the fonts (a canvas's text metrics), never from a laid-out element: the same
   words always give the same width. The padding, dot and gap are the CSS's tokens (dock.css, chip.css, status-word.css) ── */
let ctx: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
/* the family the words are drawn in: the element the end slots sit in (`measureIn`), else the first v7 root's; read once, never per word */
let family = '';
const v7Family = (): string => { const r = typeof document !== 'undefined' ? document.querySelector('[data-ui="v7"]') : null; return r ? getComputedStyle(r).fontFamily : ''; };
const sans = (): string => family || (family = v7Family()) || "'Geist', system-ui, sans-serif";
/** measure in the family `el` draws its words in (the end slots inherit it): on a mount and a theme change, never in a frame */
export function measureIn(el: Element): void { const f = getComputedStyle(el).fontFamily; if (f && f !== family) { family = f; widths.clear(); } }
const fontOf = (size: number, weight: number): string => weight + ' ' + size + 'px ' + sans();
/** a line of text's width in px at `size` and `weight` in the UI's sans; without a canvas (a test's jsdom) a generous estimate */
export function textWidth(text: string, size: number, weight = 400, track = 0, estimate = false): number {
  /* the estimate: about what a line of the UI's sans takes (Geist averages near 0.5 em), from the words alone; it never
     depends on whether the fonts have arrived, so whatever counts with it counts the same in every render */
  if (estimate) return text.length * size * (0.56 + track);
  const key = size + '|' + weight + '|' + track + '|' + text;
  const had = widths.get(key); if (had != null) return had;
  if (ctx === undefined) { try { ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null; } catch { ctx = null; } }
  let w = text.length * size * 0.56;
  if (ctx) { ctx.font = fontOf(size, weight); w = ctx.measureText(text).width; }
  w += track * size * text.length;
  widths.set(key, w);
  return w;
}
/** forget measured widths (the fonts arrived: the same words now take their real width) */
export const forgetWidths = (): void => { widths.clear(); };
const fontSet = (): FontFaceSet | undefined => (typeof document !== 'undefined' ? document.fonts as FontFaceSet | undefined : undefined);
const FACES = [400, 500];
/** start loading the faces the end slots are measured in, as the app starts, so the dock's first draw rarely waits (never blocks) */
export function preloadFonts(): void {
  try { const f = fontSet(); if (f?.load) for (const wt of FACES) f.load(fontOf(13, wt)).catch(() => undefined); } catch { /* fail open */ }
}
/** null when the faces the end slots are measured in (the ones `el` draws its words in) are loaded; else a promise that settles once
    they are, or after `ms`, so a first draw can wait for its real widths without waiting long */
export function fontsIn(el: Element | null, ms = 300): Promise<void> | null {
  const f = fontSet();
  if (!f?.load || !f.check) return null;
  /* fail open: a font check that throws or a load that fails never keeps the dock from showing */
  try {
    if (el) measureIn(el);
    const faces = FACES.map((wt) => fontOf(13, wt));
    if (faces.every((x) => f.check(x))) return null;
    const loads = Promise.all(faces.map((x) => f.load(x))).then(() => undefined, () => undefined);
    return Promise.race([loads, new Promise<void>((r) => { setTimeout(r, ms); })]);
  } catch { return null; }
}
const SLACK = 4;
/** what the end slots and "N more" take for their words: the ask pill ("nina needs you"), a hovered bot's name and state, "N more" */
export function dockLabels(o: { compact?: boolean; ask?: string | null; cap?: { name: string; state: string } | null; more?: number | null; /** from the words alone (`textWidth`'s estimate): how many bots fit is counted this way, so it never changes with the fonts */ estimate?: boolean }): { slot: number; more: number } {
  const tw = (t: string, size: number, weight = 400, track = 0): number => textWidth(t, size, weight, track, !!o.estimate);
  const pill = o.ask ? (o.compact ? 2 * 10 + 6 + 5 + tw(o.ask, 12) : 2 * 12 + 8 + 6 + tw(o.ask, 13)) : 0;   /* --gap-row or --sp-3 each side, the dot, the gap */
  const cap = o.cap ? 2 * 4 + tw(o.cap.name, 13, 500) + 6 + tw(o.cap.state, 12) : 0;   /* --sp-1 each side, the name, --gap-s, the state's words */
  const more = o.more ? 2 * 4 + tw(o.more + ' more', 13, 400, 0.015) : 0;   /* --sp-1 each side, the chip's words at --track-s */
  return { slot: Math.ceil(Math.max(pill, cap, more) + (pill || cap || more ? SLACK : 0)), more: Math.ceil(more + (more ? SLACK : 0)) };
}
/** the open notch's height for what it holds */
export function openHeight(open: NonNullable<DockOpts['open']>): number {
  return open.kind === 'stack' ? DOCK_GEOMETRY.open.h : cardHeight(open.log.length, !!open.ask);
}
function rowHTML(o: DockOpts, sh: NotchShape, hovered: DockBot | undefined): string {
  const orbs = o.bots.slice(0, sh.orbs.length).map((b, i) => {
    const p = sh.orbs[i] ?? { x: 0, s: sh.orb, k: 1 };
    return dockOrb(b, p.s, { x: p.x, k: p.k, focus: o.focus === b.id, current: o.current === b.id, awake: o.hover === b.id, tabbable: o.focus === b.id || (!o.focus && i === 0) });
  }).join('');
  const needs = o.bots.filter((b) => b.needs);
  const slot = sh.slot;
  const end = !slot ? '' : hovered
    ? dockCap(hovered.name ?? '', stateOf(hovered)[0], stateOf(hovered)[1])
    : needs.length ? dockAsk(needs.length === 1 ? (needs[0]?.name ?? '') + ' needs you' : needs.length + ' need you') : '';
  const more = o.more && sh.more ? dockMore(o.more, orbPlace(sh.more.x + sh.more.w / 2, sh.more.w)) : '';
  return '<div class="k7-dock__row"' + partAttrs('DockRow', { role: 'toolbar', 'aria-label': 'Your bots', 'aria-orientation': 'horizontal', style: '--y:' + px((DOCK_GEOMETRY.row.h - sh.rowH) / 2) + (slot ? ';--dk-slot-x:' + px(slot.x) + ';--dk-slot-w:' + px(slot.w) : '') }) + '>' + orbs + more + end + '</div>';
}
/** the slab's path for a shape, drawn in an SVG of `stage` (its width centred on the dock's axis, its foot on the dock's foot) */
export function slabFor(sh: Pick<NotchShape, 'w' | 'h' | 'R' | 'F'>, stage: { w: number; h: number }): string {
  return slabPath(sh.w, sh.h, sh.R, sh.F, { x: (stage.w - sh.w) / 2 });
}
/* the panel is a ScrollFrame: its content scrolls under the head, which sticks inside the frame's own inset, and the top edge sits under it */
const panel = (open: string, body: string): string => scrollFrame({ ground: 'dock', class: 'k7-dock__panel', frameAttrs: { 'data-open': open }, sticky: '.k7-dock__head', stickyInset: 'var(--dk-inset)', attrs: { class: 'k7-dock__scroll' }, body });
/** the open dock's panel (above the row): the stack of asks (D03 C) or a bot's card */
export function dockPanel(open: NonNullable<DockOpts['open']>): string {
  if (open.kind === 'stack') {
    return panel('stack', '<div class="k7-dock__head"><span class="k7-dock__title">Waiting on you</span><span class="k7-dock__count k7-mono">' + open.asks.length + '</span><span class="k7-grow"></span>' + iconButton({ icon: 'close', label: 'Close', variant: 'ghost', keys: 'esc' }) + '</div>' +
      open.asks.map((a) => askCard(a)).join(''));
  }
  const b = open.bot;
  return panel('card', '<div class="k7-dock__head">' + orbHtml(b, { size: 28, state: b.needs ? 'needs' : undefined }) + '<span class="k7-dock__name">' + esc(b.name ?? '') + '</span>' + statusWord({ text: open.state ?? stateOf(b)[0], tone: stateOf(b)[1] }) + '<span class="k7-grow"></span>' +
    iconButton({ icon: 'bots', label: 'Open in Bots', variant: 'ghost', keys: 'mod+Enter' }) + iconButton({ icon: 'close', label: 'Close', variant: 'ghost', keys: 'esc' }) + '</div>' +
    '<div class="k7-dock__log">' + dockLog(open.log, b.name ?? '') + '</div>' +
    (open.ask ? askCard(open.ask) : '') + (open.composerHTML ?? composer({ kind: 'dock', placeholder: 'Message ' + (b.name ?? 'the bot') })));
}
export function dock(o: DockOpts): string {
  const kind = o.kind ?? 'row';
  const fit = fitRow(o.bots.length, o.room ?? DOCK_GEOMETRY.row.w, dockLabels({ ask: o.bots.some((b) => b.needs) ? '9 need you' : null, more: o.more ?? (o.bots.length > 6 ? o.bots.length : null), estimate: true }).slot || undefined);
  const shown = o.bots.slice(0, fit.shown), more = o.more ?? fit.more;
  const hi = shown.findIndex((b) => b.id === o.hover), hovered = kind === 'open' ? undefined : shown[hi];
  const needs = shown.some((b) => b.needs) || o.bots.some((b) => b.needs);
  const needsN = o.bots.filter((b) => b.needs);
  const askText = needsN.length === 1 ? (needsN[0]?.name ?? '') + ' needs you' : needsN.length + ' need you';
  const lab = dockLabels({ compact: kind === 'compact', ask: needs && kind !== 'open' ? askText : null, cap: hovered ? { name: hovered.name ?? '', state: stateOf(hovered)[0] } : null, more });
  const sh = notchShape({ kind, n: shown.length, more: more > 0, slot: kind === 'row' ? !!hovered || needs : kind === 'compact' && needs, hover: hi, slotW: lab.slot, moreW: lab.more, ...(o.room ? { room: o.room } : {}), ...(kind === 'open' && o.open ? { openH: openHeight(o.open) } : {}) });
  const stage = { w: sh.w + 2 * sh.F, h: sh.h };
  const panel = kind === 'open' && o.open ? dockPanel(o.open) : '';
  return '<div class="k7-dock"' + kitAttrs('Dock', {
    'data-dk': kind, 'data-geom': sh.w + ',' + sh.h + ',' + sh.R + ',' + sh.F, 'data-pad': sh.pad,
    style: '--dk-w:' + sh.w + 'px;--dk-h:' + sh.h + 'px;--dk-row:' + DOCK_GEOMETRY.row.h + 'px;--dk-panel:' + (sh.h - sh.rowH) + 'px;--dk-r:' + sh.R + 'px;--dk-f:' + sh.F + 'px;--dk-stage-w:' + stage.w + 'px;--dk-stage-h:' + stage.h + 'px',
    'data-theme': 'dark', ...(o.attrs ?? {})
  }) + '>' + '<svg class="k7-dock__slab" aria-hidden="true"' + attrs({ viewBox: '0 0 ' + stage.w + ' ' + stage.h, width: stage.w, height: stage.h }) + '><path d="' + slabFor(sh, stage) + '"/></svg>' +
    panel + rowHTML({ ...o, bots: shown, more }, sh, hovered) + '</div>';
}

/** what Dock promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
export const contract = defineContract<DockOpts>({
  name: 'Dock',
  folder: 'dock',
  layer: 'dock',
  summary: 'One component and one shape function (shape.ts): the row (its bots on the centre axis; an end slot on each side when one is drawn, "N more" in the left one), compact (48 tall, bots of 24) and open (640 wide, a card as tall as its lines, the asks 432). Black in both themes, flush, its inside the dark theme; the bots that matter now, "N more", the amber ask pill.',
  exports: ['dock'],
  props: {
    kind: 'row (the default), compact or open',
    bots: 'its bots (a colour, working, needs, resting, ink)',
    hover: 'the bot under the pointer: it grows in place and its name and state show in the right end slot',
    focus: 'the bot with the focus',
    current: 'the bot whose card is open',
    more: 'how many more bots ("N more", to the Bots tab)',
    open: 'open: the stack of asks, or a bot\'s card (its last messages on a line each, its ask, its composer)',
    room: 'the most width the dock may take',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: [],
  states: ['data-dk', 'data-geom (the shape: width, height, corner, flares)', 'data-pad', 'aria-current (the open orb)'],
  parts: ['DockRow', 'k7-dock__slab', 'k7-dock__orb', 'k7-dock__panel', 'k7-dock__line'],
  tokens: [
    '--accent-text', '--ctl', '--ctl-s', '--ctl-card', '--dk-ask-gap-compact', '--dk-inset', '--dk-orb-compact', '--dur-1', '--dock-bg', '--dur-2', '--dur-3', '--ease-sharp', '--spring', '--focus', '--focus-w',
    '--fs-2xs', '--fs-m', '--fs-s', '--fs-xs', '--gap-hair', '--gap-row', '--gap-s', '--gap-xs', '--kbd-h', '--lh-m', '--lh-s',
    '--lh-xs', '--mark-thick', '--owe', '--owe-soft', '--owe-text', '--r-field', '--r-pill', '--sp-1', '--sp-2', '--sp-3',
    '--text', '--text-dim', '--text-quiet'
  ],
  a11y: 'Each orb is a <button> named with its state ("nina, needs you"); the ask pill opens the stack. The slab is decoration.',
  boards: [
    'S17-newsession', 'S20-running', 'S23-finished', 'S33-changed', 'S36-engine', 'S37-nomodel', 'S38-gate', 'S40-details',
    'S41-noproject', 'K01-rest', 'K02-hover', 'K03-asks', 'K04-card', 'K05-many', 'K07-centred', 'K08-compact'
  ]
});
