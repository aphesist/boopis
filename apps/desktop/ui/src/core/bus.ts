import { logger } from './log';
import type { AppState, Layout, Tab, ThemeScheme } from './types';

const log = logger('bus');

export type PanelName = 'details' | 'context' | 'changes' | 'connectors' | 'environment';
export type RegionName = 'bar' | 'list' | 'messages' | 'composer' | 'panel' | 'dock';
export type DockMode = 'off' | 'minimal' | 'normal' | 'expanded' | 'edit';

export interface EventMap {
  'hx:layout': Layout;
  'hx:state': { state: Readonly<AppState>; changed: ReadonlyArray<keyof AppState>; initial?: boolean };
  'hx:tab': { tab: Tab; initial?: boolean };
  'hx:theme': { scheme: ThemeScheme; from: 'app' | 'kit' };
  'hx:look': Record<string, never>;
  'hx:theme-preview': { previewing: boolean };
  'hx:ready': { state: Readonly<AppState> };
  'hx:bot-select': { id: string; from?: string; source?: string };
  'hx:onboarding-bots': { from: string };
  'hx:onboarding': { sessions: string; bots: string };
  'hx:session-select': { id: string; from?: string; title?: string; project?: string };
  'hx:title': { tab?: Tab; title?: string | null; text?: string; project?: string; sub?: string; members?: readonly string[]; bot?: string; icon?: string; look?: { id: string; name: string; color: string; shape: string } };
  'hx:attention': { source: string; count: number; tab?: Tab; ids?: readonly string[] };
  'hx:open-panel': { panel: PanelName | string; from?: string; source?: string };
  'hx:details': { tab?: Tab };
  'hx:rail-drawn': Record<string, never>;
  'hx:new': { tab: Tab };
  'hx:new-session': { from?: string; project?: string };
  'hx:new-bot': { from?: string; source?: string };
  'hx:new-group': { from?: string };
  'hx:open-store': { screen?: 'browse' | 'installed' | 'sources'; from?: string };
  'hx:nav': { action: 'first' | 'last'; region: RegionName | null };
  'hx:region': { region: RegionName };
  'hx:chrome': Record<string, never>;
  'hx:session-line': Record<string, never>;
  'hx:open-settings': { section: string; from?: string; find?: string;
    focus?: string };
  'hx:bot-settings': { open?: boolean; toggle?: boolean; from?: string; id?: string; section?: string };
  'hx:view-inset': { tab?: Tab; left?: number; right?: number; source?: string };
  'hx:notify': { text?: string; message?: string };
  'hx:dock': { mode: DockMode; page: string; width: number; height: number; rest?: number };
  'hx:dock-expand': { toggle: boolean; from: string };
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
export function setBeforeEmit(fn: (<K extends EventName>(type: K, detail: EventMap[K]) => void) | null): void { before = fn; }
export function emit<K extends EventName>(type: K, detail: EventMap[K]): void {
  before?.(type, detail);
  const set = handlers.get(type);
  if (!set) return;
  for (const fn of [...set]) {
    try { (fn as Handler<K>)(detail); } catch (err) { log.error('handler for ' + type + ' failed', err); }
  }
}
export function resetBus(): void { handlers.clear(); }
