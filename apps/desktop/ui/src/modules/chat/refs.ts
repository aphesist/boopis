import { emit } from '../../core/bus';
import { el } from '../../core/dom';
import { botState, copyText, kit, modelMark, orb, pathCandidates, popover, upgradePaths } from '@boopis/ui';
import type { BotLike, MarkdownCtx, MdBot, PathTarget } from '@boopis/ui';

type MenuEntry = Parameters<typeof kit.openMenu>[1]['entries'][number];
import { data } from '../../data';
import type { ResolvedPath } from '../../data';

export interface RefBot { bot: MdBot; state?: BotLike['state']; model?: string | null; where?: string | null }
export interface RefsOpts {
  bot(id: string): RefBot | null;
  ask?: ((id: string) => void) | undefined;
  attach?: ((p: ResolvedPath) => void) | undefined;
}

const sentence = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const HOVER_MS = 400;

export function mentionCtx(bots: readonly MdBot[], o: { everyone?: boolean; outside?: readonly MdBot[] } = {}): MarkdownCtx {
  const by = new Map<string, MdBot>();
  for (const b of bots) { const h = (b.handle ?? b.id).toLowerCase(); if (!by.has(h)) by.set(h, b); }
  const away = new Map<string, MdBot>();
  for (const b of o.outside ?? []) away.set((b.handle ?? b.id).toLowerCase(), b);
  return { mention: (h) => by.get(h.toLowerCase()) ?? null, ...(o.everyone ? { everyone: bots } : {}), ...(away.size ? { outside: (h: string) => away.get(h.toLowerCase()) ?? null } : {}) };
}

const RESOLVED = new Map<string, ResolvedPath | null>();
const key = (p: string, roots: readonly string[]): string => roots.join('\u0001') + '\u0000' + p;
export async function resolvePaths(root: ParentNode, roots: readonly string[]): Promise<void> {
  const src = data().files.paths; if (!src) return;
  const want = pathCandidates(root);
  if (!want.length) return;
  const ask = want.filter((p) => !RESOLVED.has(key(p, roots)));
  if (ask.length) {
    try {
      const got = await src.resolve(ask, roots);
      ask.forEach((p, i) => { RESOLVED.set(key(p, roots), got[i] ?? null); });
    } catch { return; }
  }
  const map = new Map<string, PathTarget>();
  for (const p of want) { const r = RESOLVED.get(key(p, roots)); if (r) map.set(p, { path: r.path, abs: r.abs, kind: r.kind }); }
  const sc = (root as Element).closest?.('.ui-scroll') as HTMLElement | null | undefined;
  const atEnd = !!sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 48;
  upgradePaths(root, map);
  if (sc && atEnd) sc.scrollTop = sc.scrollHeight;
  for (const b of root.querySelectorAll<HTMLElement>('[data-path][data-abs]')) {
    const r = RESOLVED.get(key(b.dataset['path'] ?? '', roots));
    if (r?.rel != null) b.dataset['rel'] = r.rel;
  }
}
export const forgetPaths = (): void => { RESOLVED.clear(); };

function pathOf(b: HTMLElement): ResolvedPath {
  return { path: b.dataset['path'] ?? '', abs: b.dataset['abs'] ?? '', kind: b.dataset['kind'] === 'folder' ? 'folder' : 'file', rel: b.dataset['rel'] ?? null };
}
function openPath(p: ResolvedPath, editor?: string | null): void {
  const src = data().files.paths; if (!src) return;
  src.open(p.abs, editor ?? null).catch((e: unknown) => { kit.notify(sentence(e)); });
}
async function pathMenu(b: HTMLElement, o: RefsOpts): Promise<void> {
  const src = data().files.paths; if (!src) return;
  const p = pathOf(b);
  let editors: readonly { id: string; name: string }[] = [];
  if (p.kind === 'file') { try { editors = await src.editors(); } catch { editors = []; } }
  const items: MenuEntry[] = [{ label: 'Open', value: 'open', icon: p.kind === 'folder' ? 'folder' : 'file' }];
  for (const e of editors) items.push({ label: 'Open in ' + e.name, value: 'editor:' + e.id });
  items.push({ label: 'Show in folder', value: 'reveal', icon: 'folder' }, '-', { label: 'Copy path', value: 'copy', icon: 'copy' });
  if (p.rel) items.push({ label: 'Copy relative path', value: 'copy-rel' });
  if (o.attach) items.push('-', { label: 'Attach to my message', value: 'attach', icon: 'plus' });
  kit.openMenu(b, {
    label: p.abs, entries: items, place: 'below', align: 'start',
    onSelect: (v) => {
      if (v === 'open') openPath(p);
      else if (v.startsWith('editor:')) openPath(p, v.slice(7));
      else if (v === 'reveal') src.reveal(p.abs).catch((e: unknown) => { kit.notify(sentence(e)); });
      else if (v === 'copy') void copyText(p.abs, 'Copied the path');
      else if (v === 'copy-rel' && p.rel) void copyText(p.rel, 'Copied the path');
      else if (v === 'attach') o.attach?.(p);
    }
  });
}

function openChat(id: string): void { popover.close(false); emit('hx:bot-select', { id, from: 'mention' }); }
function openSettings(id: string): void { openChat(id); emit('hx:bot-settings', { open: true, from: 'mention' }); }
export function mentionCard(r: RefBot, o: Pick<RefsOpts, 'ask'>): HTMLElement {
  const s = botState({ ...r.bot, state: r.state ?? r.bot.state ?? 'idle' });
  const line = el('p', { class: 'ch-card__line' });
  line.insertAdjacentHTML('beforeend', kit.html.statusWord({ text: s.word, tone: s.attention ? 'owe' : 'neutral', dot: s.busy || !!s.attention, pulse: s.busy }));
  if (r.model) line.insertAdjacentHTML('beforeend', kit.html.inlineChip({ kind: 'model', model: r.model, text: modelMark.short(r.model) || r.model }));
  if (r.where) line.append(el('span', { text: 'in ' + r.where }));
  const acts = el('div', { class: 'ch-card__acts' });
  const open = kit.button({ label: 'Open chat', size: 28, variant: 'primary' });
  open.addEventListener('click', () => { openChat(r.bot.id); });
  acts.append(open);
  if (o.ask) { const ask = o.ask; const a = kit.button({ label: 'Ask in this room', size: 28, variant: 'secondary' }); a.addEventListener('click', () => { popover.close(false); ask(r.bot.id); }); acts.append(a); }
  const top = el('div', { class: 'ch-card__top' }, [orb(r.bot, { size: 40, state: s.reaction === 'idle' ? 'idle' : (r.state ?? 'idle') }), el('div', { class: 'ch-card__who' }, [el('p', { class: 'ch-card__name', text: r.bot.name }), r.bot.role ? el('p', { class: 'ch-card__role', text: r.bot.role }) : null])]);
  return el('div', { class: 'ch-card' }, [top, line, acts]);
}
function mentionMenu(b: HTMLElement, id: string, o: RefsOpts): void {
  const items: MenuEntry[] = [{ label: 'Open chat', value: 'open', icon: 'bots' }];
  if (o.ask) items.push({ label: 'Ask in this room', value: 'ask', icon: 'at' });
  items.push({ label: 'Settings', value: 'settings', icon: 'gear' });
  kit.openMenu(b, { label: b.getAttribute('aria-label') ?? 'Mention', entries: items, place: 'below', align: 'start', onSelect: (v) => { if (v === 'open') openChat(id); else if (v === 'ask') o.ask?.(id); else if (v === 'settings') openSettings(id); } });
}

export function wireRefs(root: HTMLElement, o: RefsOpts): void {
  if (root.dataset['refs'] != null) return;
  root.dataset['refs'] = '';
  let timer = 0, carded: HTMLElement | null = null;
  const cancel = (): void => { window.clearTimeout(timer); timer = 0; };
  const showCard = (b: HTMLElement): void => {
    const id = b.dataset['mention'] ?? ''; const r = o.bot(id); if (!r) return;
    if (popover.current && carded === b) return;
    carded = b;
    popover.open(b, mentionCard(r, o), { label: r.bot.name, focus: false, onClose: () => { carded = null; }, again: () => { showCard(b); } });
  };
  const later = (b: HTMLElement): void => { cancel(); timer = window.setTimeout(() => { if (b.isConnected && (b.matches(':hover') || b.matches(':focus-visible'))) showCard(b); }, HOVER_MS); };
  const target = (e: Event): HTMLElement | null => (e.target as Element | null)?.closest<HTMLElement>('[data-mention], [data-path][data-abs]') ?? null;
  root.addEventListener('click', (e) => {
    const t = target(e); if (!t) return;
    e.preventDefault();
    cancel();
    if (t.matches('[data-path]')) { openPath(pathOf(t)); return; }
    const id = t.dataset['mention'] ?? '';
    if (id === '@all') return;
    openChat(id);
  });
  root.addEventListener('contextmenu', (e) => {
    const t = target(e); if (!t) return;
    e.preventDefault(); cancel();
    if (t.matches('[data-path]')) void pathMenu(t, o); else if (t.dataset['mention'] !== '@all') mentionMenu(t, t.dataset['mention'] ?? '', o);
  });
  root.addEventListener('keydown', (e) => {
    const t = target(e); if (!t || e.target !== t) return;
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault(); cancel();
      if (t.matches('[data-path]')) void pathMenu(t, o); else if (t.dataset['mention'] !== '@all') mentionMenu(t, t.dataset['mention'] ?? '', o);
    }
  });
  root.addEventListener('pointerover', (e) => { const t = target(e); if (t?.matches('[data-mention]') && t.dataset['mention'] !== '@all') later(t); });
  root.addEventListener('pointerout', (e) => { const t = target(e); if (t && !t.contains(e.relatedTarget as Node | null)) cancel(); });
  root.addEventListener('focusin', (e) => { const t = target(e); if (t?.matches('[data-mention]') && t.dataset['mention'] !== '@all') later(t); });
  root.addEventListener('focusout', () => { cancel(); });
}
