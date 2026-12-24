import { railSizeNow } from '../../core/settings';
import { emit, on } from '../../core/bus';
import { el, frag, reduced, tokenMs } from '../../core/dom';
import { morph } from '../../core/morph';
import { setState, state } from '../../core/state';
import { botLabel, botState, icon, kit, tooltip } from '@boopis/ui';
import { BOOPIS_ID, data } from '../../data';
import { lookOf, oc, paintLook, restReact } from '@boopis/ui';
import { bot, group, initGroups, initModel, railOn, S, thread } from './model';
import type { ArchivedBot, ArchivedGroup, Bot, Group } from '../../data';
import { loadBots, saveBots } from '../../core/settings';
import { archivedWhen, restoreBot, restoredWords } from '../../data/restore';
import { focusConversation, openBot } from './room';
import { openGroup, namesOf } from './group-room';
import { checkClips, watchClips } from './clips';
import { boopisAwaited, botHidden } from '../onboarding/bots';
import { OUTSIDE_SHORT, outsideDescription, outsideRowMark } from './outside';

const LIST_DESC = 'bt-outside-list';
const ROW = '[data-kit~="ListRow"]';

export function mountList(root: HTMLElement): void {
  initModel(); initGroups();
  if (S.listWrap && S.listWrap.parentNode) S.listWrap.remove();
  S.listRoot = root; S.rows.clear(); S.groupRows.clear();
  S.offArchived?.(); S.offArchived = null; S.archivedEl = null;
  S.offGroupsArchived?.(); S.offGroupsArchived = null;
  if (root) root.dataset['rail'] = 'ok';
  const wrap = el('nav', { class: 'bt-list', 'aria-label': 'Bots' });
  const ul = el('div', { class: 'k7-list bt-rows', role: 'listbox', 'aria-label': 'Bots' });
  if (data().info.preview.has('bots')) wrap.append(el('p', { class: 'bt-preview', role: 'note', text: 'Preview: sample bots' }));
  for (const b of S.bots) ul.append(makeRow(b));
  const head = S.rows.get(BOOPIS_ID); if (head) ul.prepend(head.li);
  const groupsHost = el('div', { class: 'bt-groups' });
  const archived = el('div', { class: 'bt-archived' });
  wrap.append(ul, groupsHost, archived, outsideDescription(LIST_DESC));
  S.groupsEl = groupsHost;
  (root || document.body).append(wrap);
  wireList(ul, (id) => {
    if (id && bot(id)) { openBot(id); emit('hx:bot-select', { id, from: 'bots-list' }); }
  });
  S.listWrap = wrap; S.rowsEl = ul;
  S.archivedEl = archived; archivedOpen = loadBots().archivedOpen === true;
  mountArchived(archived);
  mountGroups(groupsHost);
  tooltip.previewWith(previewOf);
  mountRail();
  syncAwaited(); on('hx:onboarding', syncAwaited);
  watchClips(wrap); checkClips();
  syncListVisibility();
  syncRail();
  markSelected();
}
function syncAwaited(): void {
  const r = S.rows.get(BOOPIS_ID), b = bot(BOOPIS_ID), away = !!b && boopisAwaited(b), was = !!r?.li.hidden;
  if (r) r.li.hidden = away;
  for (const [id, row] of S.rows) { const x = bot(id); if (id !== BOOPIS_ID && x) row.li.hidden = botHidden(x); }
  if (r && was && !away && !reduced()) r.li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokenMs('--dur-2', 200), delay: tokenMs('--delay-morph-happy', 900), fill: 'backwards', easing: getComputedStyle(r.li).getPropertyValue('--ease-out').trim() || 'ease-out' });
  const none = S.listWrap?.querySelector('.bt-awaited'), alone = away && S.bots.every((x) => x.id === BOOPIS_ID);
  if (alone && !none) { const e = frag(kit.html.emptyState({ text: 'No bots yet', place: 'list' })); e.classList.add('bt-awaited'); S.rowsEl?.before(e); } else if (!alone && none) { if (reduced() || typeof none.animate !== 'function') none.remove(); else none.animate([{ opacity: 1 }, { opacity: 0 }], { duration: tokenMs('--dur-1', 120), fill: 'forwards' }).finished.then(() => { none.remove(); }, () => { none.remove(); }); }
  drawRail();
}
function wireList(list: HTMLElement, choose: (value: string) => void): void {
  const rows = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>(ROW)].filter((r) => !r.closest('[hidden]'));
  list.addEventListener('click', (e) => {
    const r = (e.target as Element).closest<HTMLElement>(ROW);
    if (!r || !list.contains(r) || (e.target as Element).closest('button')) return;
    choose(r.dataset['value'] ?? '');
  });
  list.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const all = rows(), at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const k = e.key === 'j' ? 'ArrowDown' : e.key === 'k' ? 'ArrowUp' : e.key;
    const n = ({ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 } as Record<string, number>)[k];
    if (n != null) { e.preventDefault(); const t = all[Math.max(0, Math.min(all.length - 1, n))]; if (t) { for (const r of all) r.tabIndex = r === t ? 0 : -1; t.focus(); } return; }
    if (k === 'Enter' || k === ' ') { e.preventDefault(); choose(all[at]?.dataset['value'] ?? ''); return; }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); focusConversation(); }
  });
}
export const oneLine = (t: string): string => t
  .replace(/\x60{3}[\s\S]*?(\x60{3}|$)/g, ' ').replace(/\x60([^\x60]*)\x60/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^[ \t]*(#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+[.)][ \t]+)/gm, '')
  .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/~~([^~]+)~~/g, '$1').replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, '$1$2')
  .replace(/\s+/g, ' ').trim();
function botWords(b: Bot): string {
  const said = [...thread(b.id)].reverse().find((m) => m.kind === 'text' && m.who !== 'you');
  return oneLine(said && said.kind === 'text' ? said.text : b.last?.text ?? '');
}
export function previewOf(t: HTMLElement): { markHTML: string; name: string; text: string } | null {
  const b = bot(t.getAttribute('data-tip-bot') ?? ''), text = b ? botWords(b) : '';
  return b && text ? { markHTML: kit.html.avatar({ bot: b, size: 28, still: true }), name: b.name, text } : null;
}
function lineOf(b: Bot): { sub: string; needs: string | null } {
  const s = botState(b);
  if (s.attention) {
    const ask = [...thread(b.id)].reverse().find((m) => m.kind === 'approval' && !m.resolved);
    const title = ask && ask.kind === 'approval' ? ask.data.title : '';
    const what = b.activity || (title ? title.charAt(0).toLowerCase() + title.slice(1) : '');
    return { sub: '', needs: 'Needs you' + (what ? ': ' + what : '') };
  }
  if (s.busy) return { sub: b.activity || s.word.charAt(0).toUpperCase() + s.word.slice(1), needs: null };
  if (s.key !== 'idle') return { sub: s.word.charAt(0).toUpperCase() + s.word.slice(1), needs: null };
  return { sub: botWords(b) || b.role, needs: null };
}
function rowHTML(b: Bot): string {
  const s = botState(b), outside = !!b.madeOutside, line = lineOf(b);
  return kit.html.listRow({
    variant: b.id === BOOPIS_ID ? 'head' : 'bot', ink: b.id === BOOPIS_ID, title: b.name, sub: line.sub, bot: b, needs: line.needs ?? false, working: s.busy, current: S.view === 'bot' && b.id === S.sel,
    ...(outside ? { endHTML: outsideRowMark() } : {}),
    attrs: { 'data-value': b.id, 'aria-label': rowLabel(b, line, outside), 'aria-describedby': outside ? LIST_DESC : null, ...(botWords(b) ? { 'data-tip': b.name, 'data-tip-bot': b.id, 'data-tip-pos': 'right' } : {}) }
  });
}
function rowLabel(b: Bot, line: { sub: string; needs: string | null }, outside: boolean): string {
  const s = botState(b), words = line.needs ?? line.sub;
  const state = s.key !== 'idle' && !words.toLowerCase().includes(s.word.toLowerCase()) ? s.word : '';
  return [b.name, words, outside ? OUTSIDE_SHORT : '', state].filter(Boolean).join(', ');
}
export function makeRow(b: Bot): HTMLElement {
  const row = frag(rowHTML(b));
  kit.wire(row);
  S.rows.set(b.id, { li: row, btn: row });
  if (b.id !== BOOPIS_ID && botHidden(b)) row.hidden = true;
  row.addEventListener('pointerenter', () => { if (!reduced()) oc(row.querySelector('orb-avatar'), 'blink'); });
  checkClips();
  return row;
}
function mirror(to: Element, from: Element, names: readonly string[]): void {
  for (const n of names) {
    const v = from.getAttribute(n);
    if (v === null) { if (to.hasAttribute(n)) to.removeAttribute(n); } else if (to.getAttribute(n) !== v) to.setAttribute(n, v);
  }
}
const ROW_ATTRS = ['aria-label', 'aria-describedby', 'data-needs', 'data-working', 'data-tip', 'data-tip-bot', 'data-tip-pos'] as const;
function patchRow(row: HTMLElement, next: HTMLElement): void {
  mirror(row, next, ROW_ATTRS);
  const text = row.querySelector('.k7-lrow__text'), nextText = next.querySelector('.k7-lrow__text');
  if (text && nextText && text.innerHTML !== nextText.innerHTML) text.innerHTML = nextText.innerHTML;
  const ends = (n: Element): Element[] => { const out: Element[] = []; let x = (n.querySelector('.k7-lrow__text') ?? n.querySelector('.k7-lrow__title'))?.nextElementSibling; while (x) { out.push(x); x = x.nextElementSibling; } return out; };
  const had = ends(row), want = ends(next);
  if (had.map((x) => x.outerHTML).join() !== want.map((x) => x.outerHTML).join()) { for (const x of had) x.remove(); ((text ?? row.querySelector('.k7-lrow__title'))?.parentElement ?? row).append(...want); }
}
export function updateRow(id: string): void {
  const b = bot(id), r = S.rows.get(id); if (!b || !r) return;
  if (id !== BOOPIS_ID && r.li.hidden !== botHidden(b)) { r.li.hidden = botHidden(b); drawRail(); }
  const next = frag(rowHTML(b));
  patchRow(r.btn, next);
  const orb = r.btn.querySelector<HTMLElement>('orb-avatar');
  if (orb) { paintLook(orb, lookOf(b)); restReact(orb, botState(b).reaction); }
  patchTile(id);
  checkClips();
}
export function markSelected(): void {
  for (const [id, r] of S.rows) setCurrent(r.btn, S.view === 'bot' && id === S.sel);
  for (const [id, r] of S.groupRows) setCurrent(r.btn, S.view === 'group' && id === S.groupSel);
  for (const t of RAIL.host?.querySelectorAll<HTMLElement>('.k7-tile') ?? []) {
    const on = (t.dataset['bot'] && S.view === 'bot' && t.dataset['bot'] === S.sel) || (t.dataset['gid'] && S.view === 'group' && t.dataset['gid'] === S.groupSel);
    if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  }
  if (RAIL.host?.firstElementChild) for (const b of S.bots) patchTile(b.id);
  syncRoving();
}
function setCurrent(row: HTMLElement, on: boolean): void {
  row.toggleAttribute('data-current', on);
  row.setAttribute('aria-selected', String(on));
  if (on) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
}
export function syncRoving(): void {
  for (const list of [S.rowsEl, S.groupsEl?.querySelector<HTMLElement>('.bt-group-rows')]) {
    if (!list) continue;
    const rows = [...list.querySelectorAll<HTMLElement>(ROW)];
    const cur = rows.find((r) => r.getAttribute('aria-current')) ?? rows[0];
    if (list === S.rowsEl) rows.forEach((r) => { if (r === cur) r.setAttribute('data-hx-focus', 'list'); else r.removeAttribute('data-hx-focus'); });
    if (rows.some((r) => r === document.activeElement)) continue;
    rows.forEach((r) => { r.tabIndex = r === cur ? 0 : -1; });
  }
}
export function syncListVisibility(): void {
  if (!S.listWrap || !S.listRoot || S.listRoot.id === 'hx-list-bots') return;
  S.listWrap.hidden = !!(state.tab && state.tab !== 'bots');
}

const RAIL = { host: null as HTMLElement | null, sig: '' };
const railSize = railSizeNow;
function mountRail(): void {
  RAIL.host = document.getElementById('hx-rail');
  RAIL.sig = '';
  if (!RAIL.host || RAIL.host.dataset['wired']) { drawRail(); return; }
  RAIL.host.dataset['wired'] = '';
  RAIL.host.addEventListener('click', (e) => {
    const t = (e.target as Element).closest<HTMLElement>('.k7-tile, [data-rail-act]');
    if (!t) return;
    if (t.dataset['bot']) { openBot(t.dataset['bot']); emit('hx:bot-select', { id: t.dataset['bot'], from: 'bots-rail' }); return; }
    if (t.dataset['gid']) { openGroup(t.dataset['gid']); return; }
    const act = t.dataset['railAct'];
    if (act === 'new') { if (state.tab === 'session') emit('hx:new-session', {}); else emit('hx:new-bot', { from: 'rail' }); }
    else if (act === 'store') emit('hx:open-store', {});
    else if (act === 'settings') emit('hx:open-settings', { section: 'general', from: 'rail' });
  });
  RAIL.host.addEventListener('ui:change', (e) => { if (!(e.target as Element).closest('[data-rail-tabs]')) return; e.preventDefault(); setState({ tab: (e as CustomEvent<{ value: string }>).detail.value as typeof state.tab }); });
  on('hx:tab', () => { drawRail(); });
  on('hx:chrome', () => { drawRail(); });
  window.addEventListener('resize', () => { if (RAIL.sig && !RAIL.sig.startsWith(railSize())) drawRail(); });
  drawRail();
}
export function drawRail(): void {
  const host = RAIL.host; if (!host) return;
  const size = railSize();
  const sessions = state.tab === 'session';
  const sig = size + '|' + state.tab + '|' + S.bots.filter((b) => !botHidden(b)).map((b) => b.id + b.color + b.shape).join() + '|' + S.groups.map((g) => g.id + ':' + g.members.map((m) => m.profile).join('.')).join();
  if (sig === RAIL.sig && host.firstElementChild) { for (const b of S.bots) patchTile(b.id); return; }
  RAIL.sig = sig;
  const tiles = S.bots.filter((b) => !botHidden(b)).map((b) => { const s = botState(b); const current = S.view === 'bot' && b.id === S.sel; return { ...b, current, ink: b.id === BOOPIS_ID, needs: !!s.attention && !current   , working: s.busy, attrs: { 'data-bot': b.id, 'data-tip-bot': b.id, 'aria-label': botLabel(b) } }; });
  const groups = S.groups.map((g) => {
    const members = g.members.map((m) => bot(m.profile)).filter((x): x is Bot => !!x);
    return { name: g.name, members, extra: g.members.length - members.length, current: S.view === 'group' && g.id === S.groupSel, attrs: { 'data-gid': g.id, 'aria-label': g.name + ', ' + namesOf(g.members), 'data-tip-state': namesOf(g.members) } };
  });
  const tabs = { value: state.tab, items: [{ value: 'session', label: 'Sessions', icon: 'session', keys: 'alt+1', controls: 'hx-list-session' }, { value: 'bots', label: 'Bots', icon: 'bots', keys: 'alt+2', controls: 'hx-list-bots' }] };
  const html = kit.html.rail({ size, bots: sessions ? [] : tiles, groups: sessions ? [] : groups, tabs, newLabel: sessions ? 'New session' : 'New bot', foot: { newBot: { 'data-rail-act': 'new', 'data-kbd': 'mod+shift+O' }, store: { 'data-rail-act': 'store' }, settings: { 'data-rail-act': 'settings', 'data-kbd': 'mod+,' } } });
  morph(host, html);
  kit.wire(host);
  for (const b of S.bots) patchTile(b.id);
  emit('hx:rail-drawn', {});
}
function patchTile(id: string): void {
  const b = bot(id), t = RAIL.host?.querySelector<HTMLElement>('.k7-tile[data-bot="' + CSS.escape(id) + '"]');
  if (!b || !t) return;
  const s = botState(b);
  t.setAttribute('aria-label', botLabel(b));
  const needs = !!s.attention && !(S.view === 'bot' && b.id === S.sel);
  t.toggleAttribute('data-needs', needs);
  const flag = t.querySelector('.k7-flag');
  if (needs && !flag) t.append(frag('<span class="k7-flag" aria-hidden="true"></span>')); else if (!needs && flag) flag.remove();
  const orb = t.querySelector<HTMLElement>('orb-avatar');
  if (orb) { paintLook(orb, lookOf(b)); restReact(orb, s.reaction); }
}
let lastRail: boolean | null = null;
export function syncRail(): void {
  if (!S.listWrap) return;
  const rail = railOn();
  if (rail === lastRail) return;
  lastRail = rail;
  if (rail) drawRail();
}

let archivedOpen = false;
const pending = new Set<string>();
function archivedRow(a: ArchivedBot): string {
  const name = a.was || a.name, sub = archivedWhen(a.when);
  return kit.html.listRow({ variant: 'item', title: name, sub, action: 'Restore', actionAttrs: { 'data-act': 'restore', 'data-id': a.id, 'aria-label': 'Restore ' + name }, attrs: { 'data-id': a.id, 'data-archived-bot': '', 'aria-label': name + ', ' + sub.toLowerCase() } });
}
export function drawArchived(): void {
  const host = S.archivedEl; if (!host) return;
  const list = data().bots.archived.get(), glist = data().groups.archived.get();
  host.replaceChildren();
  host.hidden = !list.length && !glist.length;
  if (host.hidden) return;
  const total = list.length + glist.length;
  host.innerHTML = kit.html.sectionHead({ title: 'Archived', count: String(total), disclosure: true, collapsed: !archivedOpen, attrs: { id: 'bt-archived' } }) +
    '<div class="k7-list bt-archived-rows" role="list" aria-label="Archived"' + (archivedOpen ? '' : ' hidden') + '>' + list.map(archivedRow).join('') + glist.map(archivedGroupRow).join('') + '</div>';
  kit.wire(host);
  checkClips();
}
function mountArchived(host: HTMLElement): void {
  host.addEventListener('click', (e) => {
    if ((e.target as Element).closest('.k7-shead__btn')) { archivedOpen = !archivedOpen; saveBots({ archivedOpen }); drawArchived(); host.querySelector<HTMLElement>('.k7-shead__btn')?.focus(); return; }
    const g = (e.target as Element).closest<HTMLElement>('[data-act="restore-group"]');
    if (g?.dataset['id']) { const gid = g.dataset['id']; data().groups.restore(gid).then(() => { notify('Restored a group'); openGroup(gid); }).catch((err: unknown) => { notify('Could not restore it: ' + (err instanceof Error ? err.message : String(err))); }); return; }
    const b = (e.target as Element).closest<HTMLElement>('[data-act="restore"]');
    const id = b?.dataset['id'];
    if (b && id) void restoreArchivedBot(id, b);
  });
  host.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); focusConversation(); }
  });
  S.offArchived = data().bots.archived.subscribe(drawArchived);
  drawArchived();
}
const notify = (text: string): void => { kit.notify(text); };
async function restoreArchivedBot(id: string, button: HTMLElement): Promise<void> {
  if (pending.has(id)) return;
  pending.add(id);
  button.setAttribute('aria-disabled', 'true');
  try {
    const r = await restoreBot(data().bots, id);
    notify(restoredWords(r));
    if (r.ok) S.rows.get(r.name)?.btn.focus({ preventScroll: true });
  } finally { pending.delete(id); button.removeAttribute('aria-disabled'); }
}

function lastWords(g: Group): string {
  const t = [...(S.groupThreads[g.id] ?? [])].reverse().find((m) => m.kind === 'text');
  if (!t || t.kind !== 'text') return '';
  const by = t.who === 'you' ? null : g.members.find((m) => m.id === t.who || m.profile === t.who);
  return (by ? by.name + ': ' : '') + oneLine(t.text);
}
function rowStack(g: Group): string {
  const members = g.members.map((m) => bot(m.profile)).filter((x): x is Bot => !!x);
  return kit.html.avatar({ variant: 'stack', members, size: 24, surface: '--bg-1', max: 4, extra: g.members.length - members.length, label: namesOf(g.members) });
}
function groupRow(g: Group): string {
  const busy = g.busy, line = lastWords(g) || namesOf(g.members), who = line + (busy ? ', replying' : '');
  return kit.html.listRow({
    variant: 'bot', title: g.name, sub: line, leadHTML: rowStack(g), working: !!busy,
    current: S.view === 'group' && g.id === S.groupSel,
    attrs: { 'data-value': g.id, 'data-gid': g.id, 'aria-label': g.name + ', ' + who }
  });
}
const stackSig = (g: Group): string => g.members.map((m) => (bot(m.profile) ? '' : '?') + m.profile).join();
function groupsSkeleton(host: HTMLElement): HTMLElement {
  const list = el('div', { class: 'k7-list bt-group-rows', role: 'listbox', 'aria-label': 'Groups' });
  host.append(frag(kit.html.sectionHead({ title: 'Groups' })), list);
  wireList(list, (id) => { if (id && group(id)) openGroup(id); });
  return list;
}
export function drawGroups(): void {
  const host = S.groupsEl; if (!host) return;
  const list = host.querySelector<HTMLElement>('.bt-group-rows') ?? groupsSkeleton(host);
  const want: HTMLElement[] = [], keep = new Set<string>();
  for (const g of S.groups) {
    keep.add(g.id);
    const row = frag(groupRow(g)), sig = stackSig(g), had = S.groupRows.get(g.id);
    if (had && had.li.dataset['stack'] === sig && had.li.isConnected) { patchRow(had.btn, row); want.push(had.li); continue; }
    had?.li.remove();
    row.dataset['stack'] = sig;
    S.groupRows.set(g.id, { li: row, btn: row });
    want.push(row);
  }
  for (const id of [...S.groupRows.keys()]) if (!keep.has(id)) { S.groupRows.get(id)?.li.remove(); S.groupRows.delete(id); }
  want.forEach((r, i) => { if (list.children[i] !== r) list.insertBefore(r, list.children[i] ?? null); });
  drawRail();
  markSelected();
  checkClips();
}
function mountGroups(host: HTMLElement): void {
  void host;
  drawGroups();
  S.offGroupsArchived = data().groups.archived.subscribe(drawArchived);
}
function archivedGroupRow(a: ArchivedGroup): string {
  return kit.html.listRow({ variant: 'item', title: a.name, sub: 'Group of ' + namesOf(a.members), markHTML: icon('group'), action: 'Restore', actionAttrs: { 'data-act': 'restore-group', 'data-id': a.id, 'aria-label': 'Restore ' + a.name }, attrs: { 'data-id': a.id, 'data-archived-group': '', 'aria-label': a.name + ', archived group' } });
}
