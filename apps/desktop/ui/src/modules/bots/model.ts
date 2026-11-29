/* The bots module's view model: local copies of the provider's bots and threads, kept current by its events.
   The copies are mutated in place (closures in the settings sheet hold them); the provider stays the source of truth. */
import { emit } from '../../core/bus';
import { state } from '../../core/state';
import { botState } from '@boopis/ui';
import type { Bot, BotsEvent, Group, GroupMessage, ThreadMessage } from '../../data';
import type { Follower } from './orbs';
import { data } from '../../data';

export interface Draft { name: string; role: string; color: string; shape: string; tab: string }
type Row = { li: HTMLElement; btn: HTMLElement };
export interface RunMark { id: string }

export const S = {
  /** set while a background event (a bot or a group that went, a bot made late) redraws the view: nothing then changes the tab (QA A3) */
  quiet: false,
  bots: [] as Bot[], threads: {} as Record<string, ThreadMessage[]>, sel: null as string | null, view: 'bot' as 'bot' | 'new' | 'group' | 'new-group',
  /** the groups (team chat), their threads and the open one */
  groups: [] as Group[], groupThreads: {} as Record<string, GroupMessage[]>, groupSel: null as string | null,
  groupPane: null as HTMLElement | null, newGroupPane: null as HTMLElement | null,
  groupRows: new Map<string, { li: HTMLElement; btn: HTMLElement }>(), groupsEl: null as HTMLElement | null, archivedGroupsEl: null as HTMLElement | null, offGroupsArchived: null as (() => void) | null,
  listRoot: null as HTMLElement | null, listWrap: null as HTMLElement | null, rowsEl: null as HTMLElement | null, viewRoot: null as HTMLElement | null, rows: new Map<string, Row>(),
  room: null as HTMLElement | null, newPane: null as HTMLElement | null, sheet: null as HTMLElement | null, presence: null as (HTMLElement & { _hover?: boolean; _held?: boolean }) | null, presenceEl: null as HTMLElement | null,
  scroll: null as HTMLElement | null, log: null as HTMLElement | null, zone: null as HTMLElement | null, pLine: null as HTMLElement | null, pActs: null as HTMLElement | null,
  composer: null as import('./room').RoomComposer | null, transient: null as string | null, typing: false,
  /** New bot is making a bot now: the provider's bot-created takes the draft row as its own (owner test 1, 18) */ creating: false,
  /** the new bot's stand-in while it is being made (new-bot.ts): its chat is open already */ fresh: null as Bot | null,
  follow: null as Follower | null,
  draft: null as Draft | null, draftRow: null as { li: HTMLElement; o: HTMLElement; name: HTMLElement; btn: HTMLElement } | null,
  runs: new Set<string>(),
  /** each bot's current run against its cap per run, as the plugin last said (`spend` events); a bot not in it: unknown */
  spend: {} as Record<string, { spent: string | null; cap: string | null }>,
  /** the Archived group under the roster, and the way to stop listening to the provider's archived bots */
  archivedEl: null as HTMLElement | null, offArchived: null as (() => void) | null,
  sheetOpen: false, sheetFor: null as string | null, sheetReturn: null as Element | null
};

export function initModel(): void {
  if (S.bots.length) return;
  const snap = data().bots.snapshot();
  S.bots = snap.bots.map((b) => ({ ...b, cfg: { ...b.cfg, channels: { ...b.cfg.channels }, approvals: { ...b.cfg.approvals } } }));
  S.threads = Object.fromEntries(Object.entries(snap.threads).map(([k, v]) => [k, [...v]]));
  S.sel = (S.bots.find((b) => b.attention) ?? S.bots[0])?.id ?? null;
}
/** the groups are read once, then kept current by the provider's events */
let groupsRead: unknown = null;
export function initGroups(): void {
  const src = data().groups;
  if (groupsRead === src) return;
  groupsRead = src;
  const snap = src.snapshot();
  S.groups = snap.groups.map((g) => ({ ...g }));
  S.groupThreads = Object.fromEntries(Object.entries(snap.threads).map(([k, v]) => [k, [...v]]));
}
export const group = (id: string | null | undefined): Group | undefined => S.groups.find((g) => g.id === id);
export const groupThread = (id: string): GroupMessage[] => (S.groupThreads[id] ??= []);
/** the sidebar is a rail of orbs: names and states move into tooltips */
export const railOn = (): boolean => state.left === 'rail';
export const bot = (id: string | null | undefined): Bot | undefined => S.bots.find((b) => b.id === id) ?? (S.fresh && S.fresh.id === id ? S.fresh : undefined);
export const thread = (id: string): ThreadMessage[] => (S.threads[id] ??= []);
export const pending = (): Bot[] => S.bots.filter((b) => b.attention);
/** the one state map (botState); a transient reaction (listening while you type) overlays it */
export const stateOf = (b: Bot, transient: string | null) => botState(transient && !b.attention ? { ...b, state: transient } : b);
export const BUSY_STATES = new Set(['working', 'thinking', 'speaking', 'compute']);

export function announceAttention(): void {
  /* preview bots are sample data: what they "need" never counts as something that needs you */
  const p = data().info.preview.has('bots') ? [] : pending();
  emit('hx:attention', { source: 'bots', tab: 'bots', count: p.length, ids: p.map((b) => b.id) });
}

export type { BotsEvent };

/** run `fn` as a background redraw: the bots' view may change, the tab the person is on never does (QA A3) */
export function quietly(fn: () => void): void { const was = S.quiet; S.quiet = true; try { fn(); } finally { S.quiet = was; } }
