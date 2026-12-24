import { on } from '../../core/bus';
import { logger } from '../../core/log';
import { card as cardOf, MOD_MARK as MARK, parseLiteral } from '@boopis/ui';
import type { HxCard } from '../cards';
import type { FormSpec, ModTheme } from '../../data';
import { COLOURS, EDITABLE, skippedSentence, themeApi } from '../../styles/theme';
import type { Guarded } from '../../styles/theme';
import { surface } from './surfaces';

const log = logger('mods');
const LIVE_STATES = ['open', 'invalid', 'holding', 'submitting'];
const NAMED: Readonly<Record<string, string>> = { ...MARK, 'text-primary': '--text', 'text-muted': '--text-quiet' };

export function themeColors(colors: Readonly<Record<string, string>>): { colors: Record<string, string>; unused: string[] } {
  const out: Record<string, string> = {}, unused: string[] = [];
  for (const [k, v] of Object.entries(colors)) {
    const rgb = parseLiteral(v);
    const key = k.startsWith('--') ? k : '--' + k;
    const token = EDITABLE.includes(key) ? key : NAMED[k] ?? null;
    if (!rgb || !token || !EDITABLE.includes(token)) { unused.push(k); continue; }
    out[token] = '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('');
  }
  return { colors: out, unused };
}

const SWATCH_LABELS: Readonly<Record<string, string>> = { '--bg-2': 'ground', '--bg-3': 'raised', '--text': 'text', '--text-quiet': 'quiet', '--brass': 'accent' };
const SWATCH_ORDER: readonly string[] = [...Object.keys(SWATCH_LABELS), ...EDITABLE.filter((t) => !(t in SWATCH_LABELS))];
export function swatchesOf(colors: Readonly<Record<string, string>>): Array<readonly [string, string]> {
  return SWATCH_ORDER.filter((t) => t in colors).map((t) => [SWATCH_LABELS[t] ?? COLOURS[t] ?? t, colors[t] ?? ''] as const);
}

interface Meta { colors: Record<string, string>; visible: boolean; paused: boolean; ending: boolean; plugin: string; unused: readonly string[]; guard: Guarded | null }
const META = new WeakMap<HxCard, Meta>();
const CARDS = new Set<HxCard>();
let previewing: HxCard | null = null;
let seq = 0;
const decided = new WeakMap<ModTheme, 'done' | 'cancelled' | 'deferred'>();

function onScreen(c: HTMLElement): boolean {
  if (!c.isConnected || c.closest('[inert], [hidden]')) return false;
  const r = c.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(c).visibility !== 'hidden';
}
function owner(): HxCard | null {
  let o: HxCard | null = null;
  for (const c of CARDS) { const m = META.get(c); if (m && m.visible && !m.paused && LIVE_STATES.includes(c.state)) o = c; }
  return o;
}
function tell(card: HxCard, meta: Meta): void {
  const why = whyOf(meta.unused, meta.guard);
  if (card.data['why'] !== why) card.update({ why });
}
export function reconcile(): void {
  const o = owner();
  for (const c of CARDS) c.toggleAttribute('data-previewing', c === o);
  if (o) {
    if (previewing !== o) {
      previewing = o;
      const m = META.get(o);
      const guard = themeApi.preview({ colors: m?.colors ?? {} });
      if (m) { m.guard = guard; tell(o, m); }
    }
  }
  else if (previewing) { previewing = null; themeApi.endPreview(false); }
}
export function recheck(): void {
  for (const c of [...CARDS]) { if (!c.isConnected) { CARDS.delete(c); continue; } const m = META.get(c); if (m) m.visible = onScreen(c); }
  reconcile();
}
let queued = false;
const queueRecheck = (): void => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; recheck(); }); };

on('hx:theme-preview', (e) => {
  const o = previewing;
  if (!e.previewing && o) { const m = META.get(o); if (m && !m.ending) { m.paused = true; previewing = null; for (const c of CARDS) c.removeAttribute('data-previewing'); } }
});
for (const ev of ['hx:tab', 'hx:session-select', 'hx:new-session', 'hx:nav'] as const) on(ev, queueRecheck);
window.addEventListener('pagehide', () => { if (previewing) themeApi.endPreview(false); });
let hideWatch: MutationObserver | null = null;

export function whyOf(unused: readonly string[], guard: Guarded | null): string {
  const skipped = guard ? skippedSentence(guard.skipped) : null;
  return 'The whole app shows its surfaces, text and accent now' +
    (unused.length ? ', all but ' + unused.join(', ') : '') + '.' +
    (skipped ? ' ' + skipped : '');
}
export function keptWords(plugin: string, guard: Guarded | null): string {
  const left = guard?.skipped.length ?? 0;
  if (!guard || !left) return 'Kept ' + plugin + '’s colours. Undo in Settings, Appearance';
  if (!Object.keys(guard.applied).length) return 'Kept nothing: every colour of ' + plugin + ' would make text hard to read';
  return 'Kept ' + plugin + '’s colours, without ' + left + ' that would make text hard to read';
}

export function themeCard(t: ModTheme): HxCard | null {
  const { colors, unused } = themeColors(t.colors);
  if (!Object.keys(colors).length) { log.warn(t.plugin + ' offered a theme with no colour this app can use' + (unused.length ? ' (' + unused.join(', ') + ')' : '')); return null; }
  const plugin = t.plugin;
  const why = whyOf(unused, null);
  const data: FormSpec = {
    id: 'mod-theme-' + plugin + '-' + (++seq), kind: 'theme', title: 'Apply ' + plugin + '’s colours?', origin: { kind: 'mod', plugin },
    why, swatches: swatchesOf(colors), preview: true, schema: { properties: {} }, submit: { label: 'Keep' }, cancel: { label: 'Reject' },
    receipt: 'Kept ' + plugin + '’s colours', cancelledText: 'Rejected, and the theme is as it was', deferredText: 'Later, and the theme stays as it was'
  };
  const was = decided.get(t);
  const card = cardOf('form', data as unknown as Record<string, unknown>, { size: 'inline', ...(was ? { state: was } : {}) }) as HxCard;
  card.dataset['modTheme'] = plugin;
  const meta: Meta = { colors, visible: false, paused: false, ending: false, plugin, unused, guard: null };
  META.set(card, meta);
  if (!was) CARDS.add(card);
  card.addEventListener('hx:card-state', (e) => {
    const st = e.detail.state;
    if (st === 'open') meta.paused = false;
    if (st === 'done' || st === 'cancelled' || st === 'deferred') decided.set(t, st);
    if (st === 'done') {
      meta.ending = true;
      if (previewing === card) { previewing = null; themeApi.endPreview(true); }
      else meta.guard = themeApi.keep(colors);
      card.update({ receiptText: keptWords(plugin, meta.guard) });
      meta.ending = false; CARDS.delete(card); card.removeAttribute('data-previewing');
    }
    reconcile();
  });
  if (typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver(() => {
      const shown = onScreen(card);
      if (shown && !meta.visible) meta.paused = false;
      meta.visible = shown;
      if (!card.isConnected) { io.disconnect(); CARDS.delete(card); }
      reconcile();
    });
    queueMicrotask(() => { io.observe(card); });
  }
  if (!hideWatch) { hideWatch = new MutationObserver(queueRecheck); hideWatch.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['inert', 'hidden', 'aria-hidden'] }); }
  return card;
}

export function placeThemeCard(card: HxCard): void {
  const art = document.createElement('div');
  art.className = 'ss-mod-card';
  art.setAttribute('data-mod-card', '');
  art.append(card);
  surface.place?.(art, { quiet: true });
  recheck();
}

export function withdraw(card: HxCard): void {
  card.closest('[data-mod-card]')?.remove();
  CARDS.delete(card);
  reconcile();
}
export const openCards = (): readonly HxCard[] => [...CARDS];
export const previewingCard = (): HxCard | null => previewing;
