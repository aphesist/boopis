/* UI preferences persistence (STANDARDS sections 2 and 9: `ui/core/settings`). Storage can be missing, full or
   blocked (private windows, previews, thumbnails), so every read and write is wrapped and the app renders
   without it. What is written carries a schema version `v`. Keys keep the v6 names, so a saved theme survives the port. */
import { logger } from './log';

const log = logger('settings');

export const KEYS = {
  shell: 'hx.v6.shell',
  theme: 'hx.v6.theme',
  lastDark: 'hx.v6.lastDark',
  dock: 'hx.dock.v6',
  bots: 'hx.v6.bots',
  boards: 'hx.v6.boards',
  /** feedforward (docs/specs/feedforward.md section 12): whether drafts are read as they are typed, globally and per context */
  feedforward: 'hx.v6.feedforward',
  window: 'hx.v6.window',
  size: 'hx.v6.size',
  /** the Session tab's last launch pick (how careful, the folder): a new session starts from it (ADR-0057) */
  sessionLaunch: 'hx.v7.sessionLaunch',
  /** what the session composer's line leaves out (its quick menu, board S05 B) */
  sessionLine: 'hx.v7.sessionLine',
  /** the chrome's own choices (Settings › General, board 14): the rail's size and how search shows */
  chrome: 'hx.v7.chrome',
  /** the v7 look (Settings › Appearance, board 14): the corners, following the system and the motion */
  look: 'hx.v7.look',
  /** the first run's ledger (board O01: "only for resume, skip and returning users"): which parts are done, put off or skipped */
  onboarding: 'hx.v7.onboarding'
} as const;
export type StoreKey = (typeof KEYS)[keyof typeof KEYS];

export const SCHEMA_VERSION = 1;

export function readText(key: StoreKey): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function writeText(key: StoreKey, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch (e) { log.debug('storage blocked: ' + key, e); return false; }
}
export function readJSON<T = unknown>(key: StoreKey): T | null {
  const t = readText(key);
  if (t == null) return null;
  try { return JSON.parse(t) as T; } catch { return null; }
}
/** Writes `{ v, ...value }`. Readers ignore `v` and unknown keys, so older data keeps loading. */
export function writeJSON(key: StoreKey, value: Record<string, unknown>): boolean {
  return writeText(key, JSON.stringify({ v: SCHEMA_VERSION, ...value }));
}
export function clearAll(): void {
  try { for (const k of Object.values(KEYS)) localStorage.removeItem(k); } catch { /* blocked */ }
}

/* ───────── the shell's saved layout ───────── */
export const TABS = ['session', 'bots'] as const;
export const LEFT = ['open', 'rail', 'closed'] as const;
export const RIGHT = ['closed', 'open'] as const;
export const DOCK = ['on', 'off'] as const;
export const COLLAPSE = ['rail', 'closed'] as const;
export type Tab = (typeof TABS)[number];
export type LeftMode = (typeof LEFT)[number];
export type RightMode = (typeof RIGHT)[number];
export type DockSwitch = (typeof DOCK)[number];
export type CollapseMode = (typeof COLLAPSE)[number];

export interface SavedShell {
  tab?: Tab; left?: LeftMode; leftBy?: 'user'; right?: RightMode; dock?: DockSwitch; collapse?: CollapseMode; orbGrow?: boolean; dockCentred?: boolean; dockCompact?: boolean;
}
export const loadShell = (): SavedShell => {
  const o = readJSON<Record<string, unknown>>(KEYS.shell);
  return o && typeof o === 'object' ? (o as SavedShell) : {};
};

/* ───────── the Bots tab's own: the Archived group is collapsed until the user opens it, and stays as they left it ───────── */
export interface SavedBots { archivedOpen?: boolean; archivedGroups?: readonly string[] }
export const loadBots = (): Required<SavedBots> => {
  const o = readJSON<Record<string, unknown>>(KEYS.bots);
  const groups = o?.['archivedGroups'];
  return { archivedOpen: o?.['archivedOpen'] === true, archivedGroups: Array.isArray(groups) ? groups.filter((x): x is string => typeof x === 'string') : [] };
};
/** merges into what is kept: a field left out stays as it was */
export const saveBots = (v: SavedBots): boolean => { const cur = loadBots(); return writeJSON(KEYS.bots, { archivedOpen: (v.archivedOpen ?? cur.archivedOpen) === true, archivedGroups: v.archivedGroups ?? cur.archivedGroups }); };

/* ───────── a group's kanban board: which of the engine's boards the user chose for it (the default is the board named like the group) ───────── */
export const loadBoardChoice = (group: string): string | null => {
  const m = readJSON<Record<string, unknown>>(KEYS.boards)?.['groups'];
  const v = m && typeof m === 'object' ? (m as Record<string, unknown>)[group] : null;
  return typeof v === 'string' && v ? v : null;
};
export const saveBoardChoice = (group: string, slug: string): boolean => {
  const m = readJSON<Record<string, unknown>>(KEYS.boards)?.['groups'];
  const cur = m && typeof m === 'object' ? (m as Record<string, unknown>) : {};
  return writeJSON(KEYS.boards, { groups: { ...cur, [group]: slug } });
};

/* ───────── feedforward: boopis reads a draft as it is typed (docs/specs/feedforward.md section 12) ───────── */
/** where a composer sends a message to an agent: a session, a bot's chat, a room */
export type ReadContext = 'sessions' | 'bots' | 'rooms';
/** `hx.v6.feedforward`: `{on, contexts: {sessions, bots, rooms}, bots: {<name>: on|off}, rooms: {<id>: on|off}, subscriptions, travels}`.
    Every field defaults when absent: on, every context on, no override, subscriptions read, everything the row shows travels */
export interface FeedforwardPrefs {
  on: boolean; contexts: Readonly<Record<ReadContext, boolean>>;
  bots: Readonly<Record<string, 'on' | 'off'>>; rooms: Readonly<Record<string, 'on' | 'off'>>;
  subscriptions: boolean; travels: 'row' | 'picked';
}
const overrides = (v: unknown): Record<string, 'on' | 'off'> => {
  const out: Record<string, 'on' | 'off'> = {};
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (x === 'on' || x === 'off') out[k] = x;
  return out;
};
export function loadFeedforward(): FeedforwardPrefs {
  const o = readJSON<Record<string, unknown>>(KEYS.feedforward) ?? {};
  const c = (o['contexts'] && typeof o['contexts'] === 'object' ? o['contexts'] : {}) as Record<string, unknown>;
  return {
    on: o['on'] !== false,
    contexts: { sessions: c['sessions'] !== false, bots: c['bots'] !== false, rooms: c['rooms'] !== false },
    bots: overrides(o['bots']), rooms: overrides(o['rooms']),
    subscriptions: o['subscriptions'] !== false, travels: o['travels'] === 'picked' ? 'picked' : 'row'
  };
}
export const saveFeedforward = (p: FeedforwardPrefs): boolean => writeJSON(KEYS.feedforward, { ...p });
/** the one rule for whether a composer reads its draft: the global switch beats everything; a bot's or a room's own `on` reads there
    even when its context is off, its `off` never reads there; otherwise the context's switch */
export function readsHere(context: ReadContext, id?: string, prefs: FeedforwardPrefs = loadFeedforward()): boolean {
  if (!prefs.on) return false;
  const own = id == null ? undefined : context === 'bots' ? prefs.bots[id] : context === 'rooms' ? prefs.rooms[id] : undefined;
  if (own) return own === 'on';
  return prefs.contexts[context];
}

/* ───────── the title bar's controls: automatic (the host reads the desktop), close only, or all three ───────── */
export type WindowControlsPref = 'auto' | 'close' | 'all';
export const loadWindowPref = (): WindowControlsPref => {
  const v = readJSON<Record<string, unknown>>(KEYS.window)?.['controls'];
  return v === 'close' || v === 'all' ? v : 'auto';
};
export const saveWindowPref = (controls: WindowControlsPref): boolean => writeJSON(KEYS.window, { controls });

/* ───────── the interface size: the window's zoom, one of three steps (Settings > Appearance > Size) ───────── */
export const UI_SIZES = ['default', 'larger', 'largest'] as const;
export type UiSize = (typeof UI_SIZES)[number];
/** what each step scales the web view by: text, layout and bots together, so no size changes against another */
export const UI_ZOOM: Readonly<Record<UiSize, number>> = { default: 1, larger: 1.12, largest: 1.25 };
export const isUiSize = (v: unknown): v is UiSize => typeof v === 'string' && (UI_SIZES as readonly string[]).includes(v);
export const loadUiSize = (): UiSize => { const v = readJSON<Record<string, unknown>>(KEYS.size)?.['size']; return isUiSize(v) ? v : 'default'; };
export const saveUiSize = (size: UiSize): boolean => writeJSON(KEYS.size, { size });

/** the items of the session composer's line (board S05 B: everything shows; the quick menu turns items off) */
export const LINE_ITEMS = ['careful', 'branch', 'model', 'context', 'cost'] as const;
export type LineItemId = (typeof LINE_ITEMS)[number];
/** each item's name, in the quick menu and in Settings › General › Under the composer (one list, the spec's S05 row) */
export const LINE_NAMES: Readonly<Record<LineItemId, string>> = { careful: 'How careful', branch: 'Branch', model: 'Model and effort', context: 'Context', cost: 'Cost' };
export const loadLineHidden = (): LineItemId[] => { const v = readJSON<Record<string, unknown>>(KEYS.sessionLine)?.['hidden']; return Array.isArray(v) ? LINE_ITEMS.filter((i) => v.includes(i)) : []; };
export const saveLineHidden = (hidden: readonly LineItemId[]): boolean => writeJSON(KEYS.sessionLine, { hidden: LINE_ITEMS.filter((i) => hidden.includes(i)) });

/* ───────── the chrome (Settings › General › Layout, board 14): the rail's size and how search shows ───────── */
export const RAIL_SIZES = ['auto', 'a', 'b'] as const;
export type RailSize = (typeof RAIL_SIZES)[number];
/** how search shows in the chrome when it shows (the owner: "Search default S5 … button and pill as Settings options") */
export const SEARCH_AS = ['hint', 'button', 'pill'] as const;
export type SearchAs = (typeof SEARCH_AS)[number];
export interface ChromePrefs { rail: RailSize; search: boolean; searchAs: SearchAs }
export const loadChrome = (): ChromePrefs => {
  const o = readJSON<Record<string, unknown>>(KEYS.chrome) ?? {};
  const rail = RAIL_SIZES.find((r) => r === o['rail']) ?? 'auto';
  const searchAs = SEARCH_AS.find((r) => r === o['searchAs']) ?? 'hint';
  return { rail, search: o['search'] !== false, searchAs };
};
/** the rail's size now: the one chosen, or Automatic's (compact under 1200 wide) */
export const railSizeNow = (): 'a' | 'b' => { const r = loadChrome().rail; return r !== 'auto' ? r : typeof window !== 'undefined' && window.innerWidth < 1200 ? 'b' : 'a'; };
export const saveChrome = (p: ChromePrefs): boolean => writeJSON(KEYS.chrome, { rail: p.rail, search: p.search, searchAs: p.searchAs });

/* ───────── the v7 look (Settings › Appearance, board 14): the corners, following the system, the motion ───────── */
export const CORNERS_V7 = ['standard', 'rounder'] as const;
export type CornersV7 = (typeof CORNERS_V7)[number];
/** `followSystem`: the theme follows the system's light or dark (board 14's "Follow system"); off, the theme is the one chosen.
    The accent is Iris, the one there is: a saved choice of another is ignored, and its key is dropped the next time the look is saved */
/** the standard motion's spring (owner Q-3, 4 Dec): every standard move in the app takes it; Smooth by default */
export const MOTIONS = ['smooth', 'snappy', 'bouncy'] as const;
type MotionPref = (typeof MOTIONS)[number];
export interface LookPrefs { corners: CornersV7; followSystem: boolean; motion: MotionPref }
export const loadLook = (): LookPrefs => {
  const o = readJSON<Record<string, unknown>>(KEYS.look) ?? {};
  const motion = MOTIONS.find((m) => m === o['motion']) ?? 'smooth';
  return { corners: o['corners'] === 'rounder' ? 'rounder' : 'standard', followSystem: o['followSystem'] === true, motion };
};
export const saveLook = (p: LookPrefs): boolean => writeJSON(KEYS.look, { corners: p.corners, followSystem: p.followSystem, motion: p.motion });
