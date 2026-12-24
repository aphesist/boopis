import { on } from '../../core/bus';
import { kit, markHTML, modelMark } from '@boopis/ui';
import { esc } from '../../core/dom';

const shortName = (ref: string): string => modelMark.short(ref);
import { themeApi } from '../../styles/theme';
import { CAREFUL, CAREFUL_STEPS, DEFAULT_CAREFUL } from '../../data/session-s0';
import type { Avail, CarefulStep, RewindResult, ThreadLine } from '../../data/session-s0';
import { receipts } from '../onboarding/ledger-pages';
import { BEATS, beatHTML, carefulCount, progressHTML } from '../onboarding/tour';

const mode = (): 'dark' | 'light' => {
  const root = document.querySelector('html[data-ui="v7"], body[data-ui="v7"], #hx-app[data-ui="v7"]');
  const t = root?.getAttribute('data-theme');
  return t === 'light' || t === 'dark' ? t : themeApi.scheme();
};
export const v7Attrs = (): Record<string, string> => ({ 'data-ui': 'v7', 'data-theme': mode() });
const roots = new Set<WeakRef<HTMLElement>>();
let listening = false;
export function asV7<T extends HTMLElement>(el: T): T {
  kit.applyTheme(el, { theme: mode() });
  el.setAttribute('data-ground', 'v7');
  void import('../../styles/fonts-late.css').catch(() => undefined);
  roots.add(new WeakRef(el));
  if (!listening) {
    listening = true;
    on('hx:theme', () => {
      for (const r of [...roots]) { const n = r.deref(); if (!n) { roots.delete(r); continue; } if (n.getAttribute('data-theme') !== mode()) kit.applyTheme(n, { theme: mode() }); }
    });
  }
  return el;
}

export const FOOT_DEFAULT = 'The default for new sessions is in Settings, Sessions.';
export interface CarefulMenuOpts {
  current: CarefulStep;
  avail: Readonly<Record<CarefulStep, Avail>>;
  place?: 'above' | 'below';
  onPick(step: CarefulStep): void;
}
export function carefulEntries(o: Pick<CarefulMenuOpts, 'current' | 'avail'>): Parameters<typeof kit.html.menu>[0]['entries'] {
  return [
    { heading: 'How careful' },
    ...CAREFUL_STEPS.map((s) => {
      const a = o.avail[s];
      return { label: CAREFUL[s].name, meaning: a.ok ? a.limit ?? CAREFUL[s].meaning : a.why, value: s, chosen: s === o.current, ...(a.ok ? {} : { disabled: true, attrs: { 'data-tip': a.why } }) };
    }),
    '-',
    { heading: FOOT_DEFAULT }
  ];
}
export function openCarefulMenu(anchor: HTMLElement, o: CarefulMenuOpts): HTMLElement | null {
  return kit.openMenu(anchor, { label: 'How careful', variant: 'options', entries: carefulEntries(o), place: o.place ?? 'below', align: 'center', attrs: v7Attrs(), onSelect: (v) => { o.onPick(v as CarefulStep); } });
}
export const ticksOf = (s: CarefulStep): { of: number; on: number } => ({ of: 4, on: CAREFUL_STEPS.indexOf(s) + 1 });

export interface LaunchView {
  folder: string | null;
  model: string | null;
  effort: string | null;
  effortTicks: number;
  careful: CarefulStep;
  fellBack: boolean;
  limit?: string | null;
  recommend?: boolean;
  worktree?: boolean;
  waiting: readonly { id: string; title: string; sub: string; word: string; model: string | null }[];
  firstRun?: { step: 'tour' | 'careful' | 'ready' | 'handoff' | 'resume'; beat?: number; count?: number | null; lede?: string; why?: string; lines?: readonly string[] } | null;
}
export interface LaunchActions {
  folder(anchor: HTMLElement): void;
  model(anchor: HTMLElement): void;
  effort(anchor: HTMLElement): void;
  careful(anchor: HTMLElement): void;
  open?(id: string): void;
  signin?(lab: string): void;
  firstRun?(what: FirstRunAct, value: string): void;
}
type FirstRunAct = 'careful' | 'pick' | 'suggest' | 'bots' | 'later' | 'pickup' | 'again' | 'finish';
export const FIRST_ASKS: readonly string[] = ['Explain how this project is laid out', 'Find and fix one failing test', 'Review the last 3 commits'];
function firstRunHTML(v: LaunchView): { hello: string; lede?: string; row: string; after: string } | null {
  const f = v.firstRun;
  const next = f?.step !== 'careful' ? '' : (f.count != null ? '<div class="ss-new__auto"><span class="k7-type-s ss-new__note" role="status" data-first-count="' + String(f.count) + '">' + carefulCount(CAREFUL[v.careful].name, f.count) + '</span></div>' : '') + progressHTML(BEATS.length);
  if (f?.step === 'tour') return beatHTML(f.beat ?? 0, v.model, v.careful);
  if (f?.step === 'resume') {
    const b = (label: string, act: string, variant?: 'primary' | 'ghost'): string => kit.html.button({ label, size: 32, ...(variant ? { variant } : {}), attrs: { 'data-first': act } });
    return { hello: 'Pick up where we left off?', ...(f.lede ? { lede: f.lede } : {}), row: '', after: '<div class="ss-new__resume">' + (f.lines?.length ? receipts(f.lines) : '') + '<div class="ss-new__pair">' + b('Pick up', 'pickup', 'primary') + b('Start again', 'again') + '</div>' + b('Finish later', 'finish', 'ghost') + '</div>' };
  }
  if (!f) return null;
  if (f.step === 'careful') {
    const rows = CAREFUL_STEPS.map((st) => kit.html.optionRow({ variant: 'question', label: CAREFUL[st].name, meaning: CAREFUL[st].meaning, chosen: st === v.careful, value: st, ...(v.recommend !== false && st === DEFAULT_CAREFUL ? { tag: 'recommended' } : {}), attrs: { role: 'radio', 'data-first-careful': st } })).join('');
    return {
      hello: 'How careful should sessions be?', row: '',
      after: kit.html.block({ body: '<div class="ss-new__rows" role="radiogroup" aria-label="How careful">' + rows + '</div><div class="ss-new__foot">' + kit.html.button({ label: 'Use ' + CAREFUL[v.careful].name, variant: 'primary', size: 28, attrs: { 'data-first': 'careful', 'data-value': v.careful } }) + '<span class="k7-type-xs ss-new__note">Change it in Settings, Sessions</span></div>', attrs: { 'data-first-q': 'careful' } }) + next +
        (f.why ? '<p class="k7-type-xs ss-new__note" role="status" data-first-why>' + esc(f.why) + '</p>' : '')
    };
  }
  if (f.step === 'ready') {
    return { hello: 'You’re set. What’s first?', row: '', after: (v.folder === null ? '' : '<div class="ss-new__asks" role="group" aria-label="Ways to start">' + FIRST_ASKS.map((a) => kit.html.chip({ label: a, variant: 'answer', attrs: { 'data-first': 'suggest', 'data-value': a } })).join('') + '</div>') + next };
  }
  return {
    hello: 'One more thing: your bots', row: '',
    after: '<p class="k7-type-s ss-new__say">A bot of mine takes it from here, in the Bots tab. It has my eyes.</p>' +
      (f.count != null ? '<div class="ss-new__auto"><span class="k7-type-s ss-new__note" role="status" data-first-count="' + String(f.count) + '">Opening Bots in ' + String(f.count) + ' s</span></div>'
        : '<div class="ss-new__pair">' + kit.html.button({ label: 'Meet your bots', variant: 'primary', size: 32, attrs: { 'data-first': 'bots' } }) + '</div>')
  };
}
export const NO_MODEL = 'boopis needs a model to think with. Sign in once and every session can use it.';
export const LABS: readonly (readonly [name: string, model: string])[] = [['Claude', 'claude-sonnet'], ['ChatGPT', 'gpt-5'], ['Gemini', 'gemini-pro']];
const NO_FOLDER = 'Add a folder to start';
export function launchCanvas(v: LaunchView, act: LaunchActions): HTMLElement {
  const c = document.createElement('div');
  c.className = 'ss-new__canvas';
  if (v.firstRun?.step === 'tour') c.setAttribute('data-tour', BEATS[v.firstRun.beat ?? 0]?.at ?? 'centre');
  c.setAttribute('data-kit-part', 'NewSession');
  const sel = (o: Parameters<typeof kit.html.selectorItem>[0], act0: string): string => kit.html.selectorItem({ variant: 'launch', ...o, attrs: { 'data-launch': act0, ...(o.attrs ?? {}) } });
  const first = firstRunHTML(v);
  const hello = '<p class="k7-type-2xl ss-new__h">' + (first ? esc(first.hello) : v.folder === null ? NO_FOLDER : 'What’s next for ' + esc(v.folder) + '?') + '</p>' +
    (first?.lede ? '<p class="k7-type-s ss-new__say">' + esc(first.lede) + '</p>' : '');
  const full = v.folder === null
    ? kit.html.button({ label: 'Add a project', variant: 'primary', icon: 'folder', attrs: { 'data-launch': 'folder' } })
    : sel({ label: 'Folder', value: v.folder, icon: 'folder' }, 'folder') +
      (v.worktree ? sel({ label: 'Workspace', value: 'New worktree', icon: 'fork' }, 'worktree') : '') +
      (v.model === null ? sel({ label: 'Model', value: 'Choose a model', icon: 'plus', need: true, chevron: false }, 'model') : sel({ label: 'Model', value: shortName(v.model) || v.model, leadHTML: markHTML(v.model, { size: 14, label: false }) }, 'model')) +
      (v.effort !== null && v.model !== null ? sel({ label: 'Effort', value: v.effort, ticks: { of: 5, on: v.effortTicks } }, 'effort') : '') +
      sel({ label: 'How careful', value: CAREFUL[v.careful].name + (v.fellBack ? ', no trusted gate' : ''), icon: 'shield', attrs: { 'data-step': v.careful, ...(v.fellBack ? { 'data-tip': 'Starts Supervised until this project has a trusted gate.' } : {}) } }, 'careful');
  const row = !first ? full : first.hello.startsWith('You’re set') && v.folder !== null && v.model !== null ? full : first.row;
  const waiting = v.waiting.length
    ? '<div class="ss-new__wait">' + kit.html.sectionHead({ title: 'Waiting on you', count: String(v.waiting.length) }) +
      v.waiting.map((w) => kit.html.listRow({ variant: 'compact', title: w.title, sub: w.sub, needs: true, count: w.word, ...(w.model ? { model: w.model } : {}), attrs: { 'data-open': w.id, role: 'button', tabindex: '0', 'aria-selected': null } })).join('') + '</div>'
    : '';
  c.innerHTML = kit.html.avatar({ variant: 'logomark', ...(v.model === null ? { state: 'sleeping', label: 'boopis, asleep' } : { label: 'boopis' }) }) + hello +
    (row ? '<div class="ss-new__launch" role="group" aria-label="How the session starts">' + row + '</div>' : '') +
    (row && !first && v.limit ? '<p class="k7-type-s ss-new__note" role="status" data-launch-limit>' + esc(v.limit) + '</p>' : '') + (first ? first.after : '') +
    (!first && v.folder !== null && v.model === null ? kit.html.block({ variant: 'offer', text: NO_MODEL, body: '', attrs: { role: 'group', 'aria-label': 'Sign in to a model' }, actions: LABS.map(([name, model]) => kit.html.button({ label: name, size: 28, leadHTML: markHTML(model, { size: 14, label: false }), attrs: { 'data-signin': name } })).join('') + kit.html.button({ label: 'More', size: 28, variant: 'ghost', attrs: { 'data-signin': '' } }) }) : '') + (first ? '' : waiting);
  kit.wire(c);
  c.addEventListener('keydown', (e) => { const r = (e.target as Element).closest<HTMLElement>('[data-open]'); if (r && e.target === r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); } });
  c.addEventListener('click', (e) => {
    const t = e.target as Element;
    const open = t.closest<HTMLElement>('[data-open]');
    if (open) { act.open?.(open.dataset['open'] as string); return; }
    const q = t.closest<HTMLElement>('[data-first-careful]');
    if (q) { act.firstRun?.('pick', q.dataset['firstCareful'] ?? ''); return; }
    const f = t.closest<HTMLElement>('[data-first]');
    if (f) { act.firstRun?.(f.dataset['first'] as FirstRunAct, f.dataset['value'] ?? ''); return; }
    const lab = t.closest<HTMLElement>('[data-signin]');
    if (lab) { act.signin?.(lab.dataset['signin'] ?? ''); return; }
    const b = t.closest<HTMLElement>('[data-launch]');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const k = b.dataset['launch'];
    if (k === 'folder') act.folder(b); else if (k === 'model') act.model(b); else if (k === 'effort') act.effort(b); else if (k === 'careful') act.careful(b);
  });
  return c;
}
export function watchTyping(canvas: HTMLElement, input: HTMLElement): () => void {
  let timer = 0;
  const logo = (): (HTMLElement & { look?: (x?: number, y?: number) => unknown }) | null => canvas.querySelector('boopis-logo');
  const onInput = (): void => {
    const l = logo(); if (!l?.look) return;
    const empty = !(input as HTMLTextAreaElement).value && !input.textContent;
    clearTimeout(timer);
    if (empty) { l.look(); return; }
    l.look(0, -1);
    timer = window.setTimeout(() => { logo()?.look?.(); }, 1200);
  };
  input.addEventListener('input', onInput);
  return () => { clearTimeout(timer); input.removeEventListener('input', onInput); };
}

export function lineText(l: ThreadLine): string {
  if (l.kind === 'settings' || l.kind === 'failed') return l.text;
  const files = l.files + (l.files === 1 ? ' file' : ' files');
  return l.action === 'undone' ? 'Rewind undone · ' + files : 'Files rewound to ' + l.to.label + ' · ' + files;
}
export function lineEl(l: ThreadLine, onUndo?: (shipId: string) => void, onFolder?: () => void, onRetry?: () => void, onCareful?: (anchor: HTMLElement) => void, onSignin?: () => void): HTMLElement {
  if (l.kind === 'failed') {
    const fix = l.action === 'folder' && onFolder ? { label: 'Add a folder', run: onFolder } : l.action === 'retry' && onRetry ? { label: 'Retry', run: onRetry } : l.action === 'careful' && onCareful ? { label: 'How careful', run: () => { onCareful(f); } } : l.action === 'signin' && onSignin ? { label: 'Add a model', run: onSignin } : null;
    const f = kit.systemLine({ variant: 'error', text: l.text, icon: 'alert', ...(fix ? { action: fix.label } : {}), attrs: { 'data-line-id': l.id, role: 'status' } });
    if (fix) f.querySelector('[data-line]')?.addEventListener('click', fix.run);
    const w = document.createElement('div');
    w.className = 'ss-s0-line'; w.setAttribute('data-line-id', l.id); w.setAttribute('data-line-what', 'failed');
    w.append(f);
    return asV7(w);
  }
  const undo = l.kind === 'checkpoint' && l.undoShipId !== null && onUndo ? l.undoShipId : null;
  const cost = l.kind === 'settings' ? l.cost : null;
  const n = kit.systemLine({ variant: 'info', text: lineText(l), ...(cost ? { meta: cost } : {}), icon: l.kind === 'settings' ? 'sliders' : 'back', ...(undo ? { action: 'Undo' } : {}), attrs: { 'data-line-id': l.id, ...(l.kind === 'settings' && l.costWhy ? { 'data-tip': l.costWhy, tabindex: '0' } : {}) } });
  if (undo && onUndo) n.querySelector('[data-line]')?.addEventListener('click', () => { onUndo(undo); });
  const w = document.createElement('div');
  w.className = 'ss-s0-line';
  w.setAttribute('data-line-id', l.id);
  if (l.kind === 'settings' && l.what) w.setAttribute('data-line-what', l.what);
  w.append(n);
  return asV7(w);
}

export const REWIND_BASE = 'Rewind to before this session';

const ACTION_WORD = { restore: 'put back', delete: 'removed', recreate: 'brought back' } as const;
const MAX_FILES = 12;
export const refusedWhy = (r: RewindResult): string => r.why ?? 'The rewind was refused.';
export function rewindBody(r: RewindResult): string {
  if (r.status === 'nothing_to_do') return '<p class="k7-type-s">' + esc(r.why ?? 'The files are already as they were then.') + '</p>';
  const rows = r.files.slice(0, MAX_FILES).map((f) => ({ path: f.path, word: ACTION_WORD[f.action] }));
  const card = rows.length ? kit.html.filesCard({ files: rows, title: r.files.length + (r.files.length === 1 ? ' file' : ' files') }) : '';
  const more = r.files.length > MAX_FILES ? '<p class="k7-type-s ss-s0-more">And ' + (r.files.length - MAX_FILES) + ' more files.</p>' : '';
  if (r.status === 'refused') return card + more + '<p class="k7-type-s ss-s0-why">' + kit.html.statusWord({ text: 'cannot run', tone: 'red' }) + ' ' + esc(refusedWhy(r)) + '</p>';
  const n = r.unsaved?.length ?? 0;
  const stays = n ? '<p class="k7-type-s ss-s0-why">' + esc((n === 1 ? r.unsaved?.[0] : n + ' files') + ' changed without a checkpoint and ' + (n === 1 ? 'stays as it is.' : 'stay as they are.')) + '</p>' : '';
  const verdict = r.isolation === 'own_worktree' ? 'This folder is this session\'s own worktree.' : 'Nothing else changed in this folder since this session\'s last change.';
  return card + more + stays + '<p class="k7-type-s ss-s0-why">' + esc(verdict) + ' The rewind is recorded and can be undone.</p>';
}
export interface RewindSheet { el: HTMLElement; close(): void }
export function rewindSheet(r: RewindResult, title: string, on: { onConfirm(): void; closed?(): void }): RewindSheet {
  const actions = r.status === 'nothing_to_do' ? [{ label: 'Close', variant: 'ghost' as const }]
    : [{ label: 'Cancel', variant: 'ghost' as const }, { label: 'Rewind', variant: 'primary' as const, ...(r.status === 'refused' ? { disabled: true, tip: refusedWhy(r) } : {}) }];
  const node = kit.dialog({ title, body: rewindBody(r), actions, attrs: v7Attrs() });
  asV7(node);
  const prev = document.activeElement as HTMLElement | null;
  const close = (): void => { const wrap = node.parentElement?.classList.contains('ss-s0-sheet') ? node.parentElement : null; node.remove(); wrap?.remove(); document.removeEventListener('keydown', key, true); on.closed?.(); prev?.focus?.(); };
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  node.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t === node || t.closest('[data-dialog-close]')) { close(); return; }
    const b = t.closest<HTMLButtonElement>('.k7-dialog__foot .k7-btn');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const label = b.textContent?.trim();
    if (label === 'Rewind') { b.disabled = true; on.onConfirm(); } else close();
  });
  document.addEventListener('keydown', key, true);
  return { el: node, close };
}
export function showSheet(s: RewindSheet): void {
  const over = document.createElement('div');
  over.className = 'ss-s0-sheet';
  over.append(s.el);
  (document.getElementById('hx-app') ?? document.body).append(over);
  requestAnimationFrame(() => { s.el.querySelector<HTMLElement>('.k7-dialog__foot .k7-btn:last-child:not([aria-disabled="true"])')?.focus() ?? s.el.querySelector<HTMLElement>('.k7-dialog__foot .k7-btn')?.focus(); });
}

const SAY_MS = 5000;
export function say(text: string): void { kit.notify(text, { ms: SAY_MS }); }
