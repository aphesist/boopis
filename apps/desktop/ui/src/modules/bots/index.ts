import { emit, on } from '../../core/bus';
import { keyedParts, waitingParts } from '../../core/dom';
import { provide, provideNeeds, register } from '../../core/registry';
import { state } from '../../core/state';
import { BOOPIS_ID, data } from '../../data';
import { announceAttention, bot, group, initGroups, initModel, quietly, S } from './model';
import { leadOrb, repaintOrbs } from './orbs';
import { drawGroups, drawRail, makeRow, mountList, syncListVisibility, syncRail, syncRoving } from './list';
import { allTurns, focusTurn, mountView, onBotsEvent, openBot, showNoBots, stopRun, syncFirstRun } from './room';
import { leaveFresh, openNew } from './new-bot';
import { onGroupsEvent, openGroup, repaintRoom, stopTalk } from './group-room';
import { openNewGroup } from './new-group';
import { closeSettings, openSettings, toggleSettings } from './settings';
import { startBotsPart } from '../onboarding/bots';

let wired = false;
let listening: { source: unknown; off: () => void } | null = null;
let listeningGroups: { source: unknown; off: () => void } | null = null;
const needing = (): string[] => (data().info.preview.has('bots') ? [] : data().bots.snapshot().bots.filter((b) => b.attention).map((b) => b.id));
provideNeeds('bots', {
  ids: () => { const ids = needing(); return ids.includes(BOOPIS_ID) ? [BOOPIS_ID, ...ids.filter((x) => x !== BOOPIS_ID)] : ids; },
  open: (id) => { emit('hx:bot-select', { id, from: 'attention' }); },
  parts: (id) => { const v = S.view === 'bot' && S.sel === id ? document.getElementById('hx-view-bots') : null; return v ? keyedParts(waitingParts(v, false).filter((el) => !el.matches('[data-hold]') || !!el.closest('[data-kit~="AskCard"]'))) : []; },
  row: (id) => document.querySelector<HTMLElement>('#hx-list-bots .k7-lrow[data-value="' + CSS.escape(id) + '"]'),
  shown: () => (S.view === 'bot' ? S.sel : null)
});
let early: (() => void) | null = null;
function prepare(): void {
  if (early || wired) return;
  let last: string | null = null;
  const count = (): void => {
    const ids = needing();
    if (ids.join() !== last) { last = ids.join(); emit('hx:attention', { source: 'bots', tab: 'bots', count: ids.length, ids }); }
  };
  early = data().bots.subscribe((ev) => { if (ev.type !== 'message-text') count(); });
  setTimeout(() => { if (early) count(); }, 0);
}
function wire(): void {
  early?.(); early = null;
  initModel();
  const source = data().bots;
  if (listening?.source !== source) { listening?.off(); listening = { source, off: subscribeBots() }; }
  initGroups();
  const gsource = data().groups;
  if (listeningGroups?.source !== gsource) { listeningGroups?.off(); listeningGroups = { source: gsource, off: subscribeGroups() }; }
  if (wired) return;
  wired = true;
  wireBus();
}
function subscribeBots(): () => void {
  return data().bots.subscribe((ev) => {
    if (ev.type === 'bot-created') {
      S.bots.push({ ...ev.bot });
      S.threads[ev.bot.id] ??= [];
      if (S.rowsEl) { const b = bot(ev.bot.id) as NonNullable<ReturnType<typeof bot>>; const row = makeRow(b); if (!row.isConnected) S.rowsEl.append(row); syncRoving(); }
      drawRail();
      return;
    }
    if (ev.type === 'bot-archived') {
      const i = S.bots.findIndex((b) => b.id === ev.id); if (i < 0) return;
      const [gone] = S.bots.splice(i, 1);
      const r = S.rows.get(ev.id); if (r) r.li.remove(); S.rows.delete(ev.id);
      if (gone?.attention) announceAttention();
      if (S.sel === ev.id) { if (S.sheetFor === ev.id) closeSettings(true); S.sel = S.bots[0]?.id ?? null; if (S.view === 'bot' && S.room) quietly(() => { if (S.sel) openBot(S.sel); else showNoBots(); }); }
      syncRoving();
      drawRail();
      return;
    }
    onBotsEvent(ev, { announce: announceAttention });
    repaintRoom();
  });
}
function subscribeGroups(): () => void {
  return data().groups.subscribe((ev) => {
    if (ev.type === 'group-created') {
      if (!group(ev.group.id)) { S.groups.push({ ...ev.group }); S.groupThreads[ev.group.id] ??= []; }
      drawGroups();
      return;
    }
    if (ev.type === 'group-archived') {
      const i = S.groups.findIndex((g) => g.id === ev.id); if (i < 0) return;
      S.groups.splice(i, 1);
      drawGroups();
      if (S.groupSel === ev.id) { S.groupSel = S.groups[0]?.id ?? null; if (S.view === 'group') quietly(() => { if (S.groupSel) openGroup(S.groupSel); else if (S.sel) openBot(S.sel); else showNoBots(); }); }
      return;
    }
    onGroupsEvent(ev);
  });
}
function wireBus(): void {
  on('hx:new-group', () => openNewGroup());
  on('hx:bot-select', (d) => { if (d.from && String(d.from).startsWith('bots')) return; const id = d.id; if (!id || !bot(id)) return; if (d.from === 'first-run') syncFirstRun(() => { openBot(id); }); else openBot(id); });
  on('hx:new-bot', () => openNew());
  on('hx:onboarding-bots', () => { syncFirstRun(() => { startBotsPart('handoff'); }); });
  on('hx:onboarding', () => { syncFirstRun(); });
  on('hx:bot-settings', (d) => { if (!d.open) return; const id = d.id && bot(d.id) ? d.id : S.sel; if (d.section || !S.sheetOpen || S.sheetFor !== id) openSettings(id, d.section ?? null); });
  on('hx:nav', (d) => {
    if (state.tab !== 'bots' || S.view !== 'bot') return;
    if (d.region && d.region !== 'messages') return;
    const t = allTurns(); if (!t.length) return;
    focusTurn(d.action === 'last' ? t[t.length - 1] : t[0]);
  });
  const onState = (): void => { syncListVisibility(); syncRail(); if (state.tab !== 'bots') leaveFresh(); };
  on('hx:state', onState); on('hx:tab', onState);
  on('hx:theme', () => requestAnimationFrame(repaintOrbs));
  provide('bot-settings', (d) => { if (state.tab !== 'bots') return false; if (d.toggle) return toggleSettings(); openSettings(S.sel); return true; });
  provide('stop', (d) => (d.tab === 'bots' ? (S.view === 'group' ? stopTalk() : stopRun()) : false));
  setTimeout(announceAttention, 0);
}

leadOrb();
register('bots-list', { prepare, mount(root) { wire(); mountList(root); } });
register('bots', { prepare, mount(root) { wire(); mountView(root); } });

export const bots = {
  list: () => S.bots.map(({ id, name, role, shape, color, state: st, attention }) => ({ id, name, role, shape, color, state: st, attention: attention ?? null })),
  get: bot, open: openBot, newBot: openNew, newGroup: openNewGroup, openGroup, settings: openSettings, toggleSettings, close: closeSettings
};
