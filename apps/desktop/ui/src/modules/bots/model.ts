import { emit } from '../../core/bus';
import { state } from '../../core/state';
import { botState } from '@boopis/ui';
import type { Bot, BotsEvent, Group, GroupMessage, ThreadMessage } from '../../data';
import type { Follower } from './orbs';
import { data } from '../../data';

type Row = { li: HTMLElement; btn: HTMLElement };
export interface RunMark { id: string }

export const S = {
  quiet: false,
  bots: [] as Bot[], threads: {} as Record<string, ThreadMessage[]>, sel: null as string | null, view: 'bot' as 'bot' | 'new' | 'group' | 'new-group',
  groups: [] as Group[], groupThreads: {} as Record<string, GroupMessage[]>, groupSel: null as string | null,
  groupPane: null as HTMLElement | null, newGroupPane: null as HTMLElement | null,
  groupRows: new Map<string, { li: HTMLElement; btn: HTMLElement }>(), groupsEl: null as HTMLElement | null, archivedGroupsEl: null as HTMLElement | null, offGroupsArchived: null as (() => void) | null,
  listRoot: null as HTMLElement | null, listWrap: null as HTMLElement | null, rowsEl: null as HTMLElement | null, viewRoot: null as HTMLElement | null, rows: new Map<string, Row>(),
  room: null as HTMLElement | null, newPane: null as HTMLElement | null, sheet: null as HTMLElement | null, presence: null as (HTMLElement & { _hover?: boolean; _held?: boolean }) | null, presenceEl: null as HTMLElement | null,
  scroll: null as HTMLElement | null, log: null as HTMLElement | null, zone: null as HTMLElement | null, pLine: null as HTMLElement | null, pActs: null as HTMLElement | null, place: null as import('@boopis/ui').KeepPlace | null,
  composer: null as import('./room').RoomComposer | null, transient: null as string | null, typing: false,
  follow: null as Follower | null,
  end: null as import('../chat/follow-end').FollowEnd | null, below: null as import('../chat/below').Below | null,
  runs: new Set<string>(),
  spend: {} as Record<string, { spent: string | null; cap: string | null }>,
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
export const railOn = (): boolean => state.left === 'rail';
export const bot = (id: string | null | undefined): Bot | undefined => S.bots.find((b) => b.id === id);
export const thread = (id: string): ThreadMessage[] => (S.threads[id] ??= []);
export const pending = (): Bot[] => S.bots.filter((b) => b.attention);
export const stateOf = (b: Bot, transient: string | null) => botState(transient && !b.attention ? { ...b, state: transient } : b);
export const BUSY_STATES = new Set(['working', 'thinking', 'speaking', 'compute']);

export function announceAttention(): void {
  const p = data().info.preview.has('bots') ? [] : pending();
  emit('hx:attention', { source: 'bots', tab: 'bots', count: p.length, ids: p.map((b) => b.id) });
}

export type { BotsEvent };

export function quietly(fn: () => void): void { const was = S.quiet; S.quiet = true; try { fn(); } finally { S.quiet = was; } }
