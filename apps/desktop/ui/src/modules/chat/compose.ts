import { emit } from '../../core/bus';
import { kit, markdown } from '@boopis/ui';
import { REST_REACTION, restReact, settle } from '@boopis/ui';
import type { ComposerChip, KitMentions, MarkdownCtx } from '@boopis/ui';
import { data } from '../../data';
import type { Attached, LaterFeature } from '../../data/types';
import type { DictationEvent } from '../../data/provider';

export function mentionChips(text: string, ctx: MarkdownCtx): ComposerChip[] {
  const files = markdown.files(text).map((f) => ({ at: f.at, text: f.text, html: markdown.fileChip(f, f.text) }));
  return [...files, ...markdown.spans(text, ctx).map((s) => {
    const t = s.target, words = s.text;
    const html = t.kind === 'you' ? kit.html.inlineChip({ kind: 'you', words })
      : t.kind === 'all' ? kit.html.inlineChip({ kind: 'mention', text: words, members: t.members, words })
      : kit.html.inlineChip({ kind: 'mention', bot: t.bot, words, ...(t.kind === 'out' ? { out: true, attrs: { 'data-tip': t.bot.name + ' ' + (ctx.outsideNote ?? "isn't in this room") } } : { colour: t.bot.color ?? undefined }) });
    return { at: s.at, text: words, html };
  })];
}
export const later = (f: LaterFeature): boolean => data().info.later?.has(f) ?? false;

export const voiceSetUp = (): boolean => !data().voice && (data().speech?.ready.get() ?? false);
export const voiceNeedsSetup = (): boolean => !data().voice && !voiceSetUp();
export const VOICE_LATER = 'Talking to bots arrives in a later update.';
export function voiceTool(slot: HTMLElement, botId: () => string | null): () => void {
  let end: (() => void) | null = null;
  const stop = (): void => { end?.(); end = null; };
  slot.addEventListener('ui:voice', () => {
    const v = data().voice;
    if (v) { if (end) stop(); else end = v.start({ botId: botId() }); return; }
    const at = slot.querySelector<HTMLElement>('.k7-composer [data-send]');
    if (!at) return;
    if (voiceSetUp()) { kit.openNotice(at, { icon: 'waveform', title: VOICE_LATER, text: '' }); return; }
    kit.openNotice(at, { icon: 'waveform', title: 'Voice needs a voice model', text: '', action: 'Set up voice', onAction: () => { emit('hx:open-settings', { section: 'models', from: 'voice', focus: 'voice' }); } });
  });
  return stop;
}

export const micUnavailable = (): boolean => !data().dictation;
export const NO_DICTATION = 'Dictation is not available in this build';
export function micTool(slot: HTMLElement): void {
  slot.addEventListener('ui:dictate-unavailable', () => {
    const at = slot.querySelector<HTMLElement>('.k7-composer [data-mic]');
    if (at) kit.openNotice(at, { icon: 'mic', title: NO_DICTATION, text: '' });
  });
}
export function dictate(slot: HTMLElement, botId: string | null): (() => void) | null {
  const hear = data().dictation;
  if (!hear) return null;
  return hear.start({ botId }, (ev: DictationEvent) => { const c = slot.querySelector<HTMLElement>('.k7-composer'); if (c) kit.composerDictation(c, ev); });
}

const fromPage = (f: File): Attached => ({ name: f.name, kind: f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name) ? 'image' : 'file', bytes: f.size });
const TAKERS = new Set<{ slot: WeakRef<HTMLElement>; add: (list: readonly Attached[]) => void }>();
let hostDrags: (() => void) | null = null, dragSource: unknown = null;
function hearHostDrags(): void {
  const drops = data().files.drops;
  if (dragSource === drops) return;
  hostDrags?.(); hostDrags = null; dragSource = drops;
  if (!drops) return;
  hostDrags = drops.subscribe((ev) => {
    const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(ev.x, ev.y) : null;
    let over: { slot: HTMLElement; add: (list: readonly Attached[]) => void } | null = null;
    for (const t of [...TAKERS]) {
      const slot = t.slot.deref();
      if (!slot) { TAKERS.delete(t); continue; }
      if (!slot.isConnected || (typeof slot.checkVisibility === 'function' && !slot.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) continue;
      const r = slot.getBoundingClientRect(), inside = ev.x >= r.left && ev.x <= r.right && ev.y >= r.top && ev.y <= r.bottom && r.width > 0;
      const mine = inside && (!hit || slot.contains(hit) || !hit.closest('.k7-composer'));
      if (mine && (!over || over.slot.contains(slot))) over = { slot, add: t.add };
      if (!mine || ev.phase === 'leave' || ev.phase === 'drop') kit.composerDropping(slot, false);
    }
    if (!over) return;
    if (ev.phase === 'drop') { if (ev.attachments.length) over.add(ev.attachments); } else if (ev.phase !== 'leave') kit.composerDropping(over.slot, true);
  });
}
export function composerFiles(slot: HTMLElement, add: (list: readonly Attached[]) => void): void {
  slot.addEventListener('ui:files', (e) => {
    const all = (e as CustomEvent<{ files: readonly File[] }>).detail.files.map(fromPage);
    const usable = data().info.live ? all.filter((a) => a.path) : all;
    if (usable.length < all.length) kit.notify(NO_PLACE);
    if (usable.length) add(usable);
  });
  TAKERS.add({ slot: new WeakRef(slot), add });
  hearHostDrags();
}
export const NO_PLACE = 'Save that file to disk first, then add it with +.';

function orbsListen(id: string | null, on: boolean, was: Map<Element, string | null>): void {
  if (on && id) {
    for (const o of document.querySelectorAll('.ui-orb[data-bot="' + id.replace(/["\\]/g, '') + '"] > orb-avatar')) {
      if (o.closest('#hx-dock') || was.has(o)) continue;
      was.set(o, o.getAttribute('reaction'));
      if (o.parentElement?.hasAttribute('data-orb-rest')) restReact(o, 'listening'); else settle(o, 'listening');
    }
    return;
  }
  for (const [o, r] of was) {
    if (o.getAttribute('reaction') !== 'listening') continue;
    if (o.parentElement?.hasAttribute('data-orb-rest')) restReact(o, !r || r === REST_REACTION ? 'idle' : r); else if (r === null) o.removeAttribute('reaction'); else settle(o, r);
  }
  was.clear();
}

export interface ComposeTools {
  botId(): string | null;
  mentions?: KitMentions;
}
export function composeTools(slot: HTMLElement, o: ComposeTools): { drawn(): void; stop(): void } {
  let cancel: (() => void) | null = null;
  const text = (): HTMLElement | null => slot.querySelector<HTMLElement>('.k7-composer__text');
  const was = new Map<Element, string | null>();
  const hush = (): void => { cancel?.(); cancel = null; orbsListen(null, false, was); };
  const stop = (): void => { hush(); slot.querySelector('[data-mic]')?.setAttribute('aria-pressed', 'false'); };
  const addFiles = (files: readonly Attached[]): void => {
    const c = text(); if (!c || !files.length) return;
    c.focus();
    for (const f of files) kit.composerInsertChip(c, markdown.fileChip({ name: f.name, path: f.path ?? f.name }, markdown.fileWords(f.path ?? f.name)));
  };
  slot.addEventListener('ui:add', () => { void data().files.pick('file').then(addFiles); });
  composerFiles(slot, addFiles);
  slot.addEventListener('ui:dictate', (e) => {
    hush();
    if (!(e as CustomEvent<{ on: boolean }>).detail.on) return;
    cancel = dictate(slot, o.botId());
    if (!cancel) return;
    orbsListen(o.botId(), true, was);
  });
  micTool(slot);
  const endTalk = voiceTool(slot, o.botId);
  return {
    drawn() { stop(); const c = slot.querySelector<HTMLElement>('.k7-composer'); if (c && o.mentions) kit.mentions(c, o.mentions); },
    stop() { stop(); endTalk(); }
  };
}
