import { logger } from './log';

const log = logger('registry');

export const SLOTS = ['session-list', 'bots-list', 'session', 'bots', 'session-right', 'dock'] as const;
export type SlotName = (typeof SLOTS)[number];

export interface UiModule {
  mount(root: HTMLElement): void;
  prepare?(): void;
}

const registry = new Map<SlotName, UiModule>();
export function register(name: SlotName, mod: UiModule | ((root: HTMLElement) => void)): void {
  registry.set(name, typeof mod === 'function' ? { mount: mod } : mod);
}
export const registered = (name: SlotName): UiModule | undefined => registry.get(name);

export interface ProvideDetail { tab?: string; toggle?: boolean; from?: string }
export type ProviderName = 'find' | 'stop' | 'bot-settings';
export type Provider = (detail: ProvideDetail) => boolean | void;
const providers: Record<ProviderName, Provider[]> = { find: [], stop: [], 'bot-settings': [] };

export function provide(name: ProviderName, fn: Provider): () => void {
  providers[name].push(fn);
  return () => { providers[name] = providers[name].filter((f) => f !== fn); };
}
export const hasProvider = (name: ProviderName): boolean => providers[name].length > 0;
export function callProvided(name: ProviderName, detail: ProvideDetail): boolean {
  for (const fn of providers[name]) {
    try { if (fn(detail) === true) return true; } catch (err) { log.error('provider ' + name + ' failed', err); }
  }
  return false;
}

export type DetailsTab = 'session' | 'bots';
const detailsOf: Partial<Record<DetailsTab, () => boolean>> = {};
export function provideDetails(tab: DetailsTab, has: () => boolean): () => void {
  detailsOf[tab] = has;
  return () => { if (detailsOf[tab] === has) delete detailsOf[tab]; };
}
export function viewHasDetails(tab: string): boolean {
  const fn = detailsOf[tab as DetailsTab];
  if (!fn) return false;
  try { return fn(); } catch (err) { log.error('details of ' + tab + ' failed', err); return false; }
}

export interface DockApi {
  setMode(mode: string): void;
  setOn(on: boolean): void;
  focus(): void;
  botAt(n: number): string | null;
  openSession(id: string): void;
  openAsks(): void;
  closeSession(): void;
  readonly state: { shown: boolean; compact: boolean; open: 'stack' | 'card' | null; card: string | null; asks: number; row: readonly string[]; more: number; hover: string | null; width: number };
  timeScale(f: number): void;
  hover(x: number | null): void;
}
let dockApi: DockApi | null = null;
export const setDockApi = (a: DockApi): void => { dockApi = a; };
export const getDockApi = (): DockApi | null => dockApi;

export interface NeedsSource {
  ids(): string[];
  open(id: string): void;
  parts(id: string): HTMLElement[];
  row(id: string): HTMLElement | null;
  shown(): string | null;
}
const needs = new Map<'session' | 'bots', NeedsSource>();
export const provideNeeds = (tab: 'session' | 'bots', src: NeedsSource): void => { needs.set(tab, src); };
export const needsOf = (tab: 'session' | 'bots'): NeedsSource | null => needs.get(tab) ?? null;
