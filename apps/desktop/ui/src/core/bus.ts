/* The typed event bus: `HX.on/emit` of the v6 mock-up, with every event name and payload in one map.
   `on` returns its unsubscribe; a handler that throws is logged and never stops the others. */
import { logger } from './log';
import type { AppState, Layout, Tab, ThemeScheme } from './types';

const log = logger('bus');

/** a part of the session's right panel: its details (S40), a part of them, or the diff (`changes`, S24) */
export type PanelName = 'details' | 'context' | 'changes' | 'connectors' | 'environment';
export type RegionName = 'bar' | 'list' | 'messages' | 'composer' | 'panel' | 'dock';
export type DockMode = 'off' | 'minimal' | 'normal' | 'expanded' | 'edit';

export interface EventMap {
  /** the shell emits on every layout change; the composer and the dock centre themselves on `centerX` */
  'hx:layout': Layout;
  'hx:state': { state: Readonly<AppState>; changed: ReadonlyArray<keyof AppState>; initial?: boolean };
  'hx:tab': { tab: Tab; initial?: boolean };
  'hx:theme': { scheme: ThemeScheme; from: 'app' | 'kit' };
  /** the look changed (`setLook`: the corners, or following the system): what keeps a copy of it (the host's window ground) reads it again */
  'hx:look': Record<string, never>;
  /** a preview of colours started or ended (`theme.preview`, `theme.endPreview`) */
  'hx:theme-preview': { previewing: boolean };
  'hx:ready': { state: Readonly<AppState> };
  'hx:bot-select': { id: string; from?: string; source?: string };
  /** the first run's hand-off (board O-H01): the Bots tab opens on the boopis bot, whose chat takes the first run from there */
  'hx:onboarding-bots': { from: string };
  /** the first run's ledger changed (modules/onboarding/ledger.ts): the canvas and the boopis bot's chat draw their step again */
  'hx:onboarding': { sessions: string; bots: string };
  'hx:session-select': { id: string; from?: string; title?: string; project?: string };
  'hx:title': { tab?: Tab; title?: string | null; text?: string; project?: string; /** a session's branch, after its name in the pill ('' for none) */ sub?: string; /** a room's members (bot ids): the title pill's stack */ members?: readonly string[]; /** the bot whose chat this is: the pill's orb (owner test 1, 17) */ bot?: string; /** a glyph for a view with no bot yet (New bot, New group) */ icon?: string; /** the look of a bot that is not in the roster yet (a new bot being made) */ look?: { id: string; name: string; color: string; shape: string } };
  /** something needs the user: the shell and the dock show a dot */
  'hx:attention': { source: string; count: number; tab?: Tab; ids?: readonly string[] };
  'hx:open-panel': { panel: PanelName | string; from?: string; source?: string };
  /** the view in front may have gained or lost its details (core/registry `provideDetails`): the shell shows or hides "Show details" */
  'hx:details': { tab?: Tab };
  /** the rail was drawn again (patched in place): the shell puts its attention marks back on the rail's tab switch */
  'hx:rail-drawn': Record<string, never>;
  'hx:new': { tab: Tab };
  'hx:new-session': { from?: string; project?: string };
  'hx:new-bot': { from?: string; source?: string };
  'hx:new-group': { from?: string };
  /** open the store view (a module asks; the shell owns the dialog) */
  'hx:open-store': { screen?: 'browse' | 'installed' | 'sources'; from?: string };
  'hx:nav': { action: 'first' | 'last'; region: RegionName | null };
  'hx:region': { region: RegionName };
  /** a surface asks the shell to open Settings at a section (`models`) */
  /** the chrome's choices changed (Settings › General: the rail's size, how search shows) */
  'hx:chrome': Record<string, never>;
  /** what the session composer's line shows changed in Settings › General (`core/settings` `saveLineHidden`) */
  'hx:session-line': Record<string, never>;
  'hx:open-settings': { section: string; from?: string; /** Models: what its provider search starts with ("Claude"), so the person lands on that lab's sign-in */ find?: string;
    /** a part of the page to scroll to and focus: `voice` (Models › Voice and speech), `drafts` (Approvals' drafted exceptions) */ focus?: string };
  'hx:bot-settings': { open?: boolean; toggle?: boolean; from?: string; /** the bot whose sheet opens (the one open when absent) */ id?: string; /** the section it opens at (7a follow-ups: `approvals`, drafts first) */ section?: string };
  'hx:view-inset': { tab?: Tab; left?: number; right?: number; source?: string };
  'hx:notify': { text?: string; message?: string };
  /** the dock reports its size: the room the composer keeps above it */
  'hx:dock': { mode: DockMode; page: string; width: number; height: number; /** the slab at rest, without the hover headroom */ rest?: number };
  'hx:dock-expand': { toggle: boolean; from: string };
  /** the title bar's controls changed (the setting, or the host's answer); the lab sends it to draw a layout */
  'hx:window-controls': { layout: 'close' | 'all' | 'mac' };
  'hx:governance': { governed: boolean; smart: boolean; model: string; cap: string };
}
export type EventName = keyof EventMap;
export type Handler<K extends EventName> = (detail: EventMap[K]) => void;

const handlers = new Map<EventName, Set<Handler<never>>>();

export function on<K extends EventName>(type: K, fn: Handler<K>): () => void {
  let set = handlers.get(type);
  if (!set) { set = new Set(); handlers.set(type, set); }
  set.add(fn as Handler<never>);
  return () => off(type, fn);
}
export function off<K extends EventName>(type: K, fn: Handler<K>): void {
  handlers.get(type)?.delete(fn as Handler<never>);
}
let before: (<K extends EventName>(type: K, detail: EventMap[K]) => void) | null = null;
/** the shell's one look at an event before it goes out: a part not mounted yet mounts on its first event (modules/shell/stages.ts) */
export function setBeforeEmit(fn: (<K extends EventName>(type: K, detail: EventMap[K]) => void) | null): void { before = fn; }
export function emit<K extends EventName>(type: K, detail: EventMap[K]): void {
  before?.(type, detail);
  const set = handlers.get(type);
  if (!set) return;
  for (const fn of [...set]) {
    try { (fn as Handler<K>)(detail); } catch (err) { log.error('handler for ' + type + ' failed', err); }
  }
}
/** test hook: drop every handler (unit tests only) */
export function resetBus(): void { handlers.clear(); }
