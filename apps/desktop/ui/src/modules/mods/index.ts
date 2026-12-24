import { setState, state } from '../../core/state';
import { logger } from '../../core/log';
import { data } from '../../data';
import type { ModSession } from '../../data';
import { NO_MODS } from '../../data/mods-model';
import { inTauri } from '../../host/bridge';
import type { HxCard } from '../cards';
import { ctl } from './ctl';
import { bringForward, panelTabs, drawBand, setOnChange, updateTrees } from './panes';
import { placeLog, placePlaced } from './rows';
import { setStatus, statusItems } from './status';
import { themeCard, placeThemeCard, withdraw } from './theme-card';
import { modNotice } from './notices';
import { surface } from './surfaces';

const log = logger('mods');

let unsub: (() => void) | null = null, unsubEvents: (() => void) | null = null;
let ready = false, working = false;
const sent = new Map<string, string>();
let themeEl: HxCard | null = null;

const shape = (s: ModSession): string =>
  s.panes.map((p) => [p.id, p.plugin, p.title, p.opens, p.drawing?.kind ?? '-', p.drawing?.kind === 'skipped' ? p.drawing.reason : ''].join('|')).join('\n') + '#' +
  (s.band ? [s.band.plugin ?? '', s.band.drawing.kind].join('|') : '') + '#' + (s.band && !s.band.plugin && s.plugins.length === 1 ? s.plugins[0] : '');

function tell(component: string, id: string | null, props: Record<string, unknown>): void {
  const sid = ctl.id;
  if (!sid) return;
  const key = sid + '|' + component + '|' + (id ?? ''), json = JSON.stringify(props);
  if (sent.get(key) === json) return;
  sent.set(key, json);
  data().mods.props(sid, component, id, props);
}
function syncProps(): void {
  if (!ctl.id || !ctl.s.active) return;
  for (const p of ctl.s.panes) tell('Pane', p.id, { title: p.title, placement: 'dock', isFocused: ctl.active === p.id });
  tell('AbovePrompt', null, { isWorking: working, isCollapsed: !ctl.bandOpen });
}

function placeConversationParts(): void {
  const sid = ctl.id;
  if (!sid) return;
  for (const l of ctl.s.log) placeLog(l, sid, true);
  for (const p of ctl.s.placed) placePlaced(p, sid, true);
  if (themeEl) { withdraw(themeEl); themeEl = null; }
  if (ctl.s.theme) { themeEl = themeCard(ctl.s.theme); if (themeEl) placeThemeCard(themeEl); }
}

function drawAll(): void {
  if (ctl.active !== 'diff' && !ctl.s.panes.some((p) => p.id === ctl.active)) ctl.active = 'diff';
  drawBand();
  surface.redrawRight?.();
  setStatus(ctl.s.status);
}

function apply(next: ModSession): void {
  const prev = ctl.s;
  ctl.s = next;
  if (shape(prev) !== shape(next)) {
    for (const p of next.panes) {
      const was = prev.panes.find((x) => x.id === p.id);
      if (!was || was.opens !== p.opens) {
        if (p.focus) { bringForward(p.id); if (state.right !== 'open') setState({ right: 'open' }); }
      }
    }
    drawAll();
  } else if (prev !== next) updateTrees();
  if (prev.status !== next.status) setStatus(next.status);
  const sid = ctl.id;
  if (sid) {
    const lastLog = prev.log[prev.log.length - 1]?.id ?? 0;
    for (const l of next.log) if (l.id > lastLog) placeLog(l, sid, true);
    for (const p of next.placed) if (!prev.placed.includes(p)) {
      document.querySelector('[data-mod-placed="' + CSS.escape(p.id) + '"]')?.remove();
      placePlaced(p, sid, true);
    }
    for (const p of prev.placed) if (!next.placed.some((x) => x.id === p.id)) document.querySelector('[data-mod-placed="' + CSS.escape(p.id) + '"]')?.remove();
    if (prev.theme !== next.theme) {
      if (themeEl) { withdraw(themeEl); themeEl = null; }
      if (next.theme) { themeEl = themeCard(next.theme); if (themeEl) placeThemeCard(themeEl); }
    }
  }
  syncProps();
}

function follow(id: string): void {
  init();
  if (id === ctl.id) { drawBand(); setStatus(ctl.s.status); placeConversationParts(); return; }
  unsub?.();
  ctl.id = id;
  const w = data().mods.session(id);
  ctl.s = w.get();
  ctl.active = 'diff';
  ctl.bandOpen = false;
  unsub = w.subscribe(apply);
  drawAll();
  placeConversationParts();
  syncProps();
}

function notify(title: string, text: string): void {
  if (!inTauri()) { log.debug('a mod notification, and no desktop to show it on: ' + title); return; }
  void import('../../host/bindings').then(({ commands }) => commands.notify(title, text, null)).catch((e: unknown) => { log.warn('the notification was not shown', e); });
}

function init(): void {
  if (ready) return;
  ready = true;
  unsubEvents = data().mods.events.subscribe((e) => {
    if (e.type === 'notice') modNotice(e.plugin, e.text, e.timeoutMs);
    else notify(e.title || e.plugin, e.text);
  });
  setOnChange(() => { syncProps(); });
}

surface.onConversation = follow;
surface.onWorking = (on) => { working = on; syncProps(); };
surface.panelTabs = panelTabs;
surface.lineItems = statusItems;

export function resetMods(): void {
  unsub?.(); unsub = null; unsubEvents?.(); unsubEvents = null; ready = false; ctl.id = null; ctl.s = NO_MODS; ctl.active = 'diff'; ctl.roots.clear(); ctl.bandOpen = false;
  sent.clear(); themeEl = null; working = false; setStatus([]);
}
