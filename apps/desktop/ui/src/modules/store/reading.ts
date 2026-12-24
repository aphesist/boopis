import { store } from '../../data/store';
import type { Watch } from '../../data/provider';
import type { StoreProvider } from '../../data/provider';
import type { StoreSource } from '../../data';

export type ReadState = 'waiting' | 'reading';
export interface Reading {
  states: ReadonlyMap<string, ReadState>;
  done: number;
  total: number;
  running: boolean;
  last: { total: number; failed: number } | null;
  order: readonly string[];
  finished: ReadonlySet<string>;
}
export interface Reader {
  state: Watch<Reading>;
  read(all: boolean, hold?: (s: StoreSource) => boolean): Promise<void>;
  readDue(hold?: (s: StoreSource) => boolean): Promise<void>;
}

const PLACEHOLDERS = new Set(['marketplace-url', 'local']);
export const isRefreshable = (s: StoreSource): boolean =>
  s.refreshable ?? !(s.fetch === 'compiled-in' || s.fetch === 'github-api' || (!s.user_added && PLACEHOLDERS.has(s.id)));
export const isStale = (s: StoreSource): boolean => s.stale ?? (isRefreshable(s) && (!s.refreshed_at || !!s.error));

export function dueSources(list: readonly StoreSource[], all: boolean, hold?: (s: StoreSource) => boolean): StoreSource[] {
  return list.filter((s) => s.enabled !== false && isRefreshable(s) && (all || isStale(s)) && !hold?.(s));
}

const IDLE: Reading = { states: new Map(), done: 0, total: 0, running: false, last: null, order: [], finished: new Set() };
const readers = new WeakMap<StoreProvider, Reader>();

export function readerFor(provider: StoreProvider): Reader {
  const have = readers.get(provider);
  if (have) return have;
  const state = store<Reading>(IDLE);
  let current: Promise<void> | null = null;
  const read = (all: boolean, hold?: (s: StoreSource) => boolean): Promise<void> => {
    if (current) return current;
    const list = dueSources(provider.sources.get(), all, hold);
    if (!list.length) return Promise.resolve();
    current = (async () => {
      const states = new Map<string, ReadState>(list.map((s) => [s.id, 'waiting']));
      const order = list.map((s) => s.id);
      const finished = new Set<string>();
      let done = 0;
      const publish = (running: boolean): void => { state.set({ states: new Map(states), done, total: list.length, running, order, finished: new Set(finished), last: running ? state.get().last : { total: list.length, failed: failedOf(list) } }); };
      publish(true);
      for (const s of list) {
        states.set(s.id, 'reading'); publish(true);
        try { await provider.refresh(s.id); } catch { }
        states.delete(s.id); finished.add(s.id); done++; publish(true);
      }
      publish(false);
    })().finally(() => { current = null; });
    return current;
  };
  const readDue = async (hold?: (s: StoreSource) => boolean): Promise<void> => {
    if (!current) { try { await provider.reloadSources?.(); } catch { } }
    return read(false, hold);
  };
  const failedOf = (list: readonly StoreSource[]): number => {
    const now = new Map(provider.sources.get().map((s) => [s.id, s]));
    return list.filter((s) => !!now.get(s.id)?.error).length;
  };
  const r: Reader = { state, read, readDue };
  readers.set(provider, r);
  return r;
}

export interface KeepFresh {
  open: () => boolean;
  every?: number;
  now?: () => number;
  wait?: (failures: number) => number;
}
export const retryWait = (failures: number): number => Math.min(5 * 60_000 * 2 ** Math.max(0, failures - 1), 60 * 60_000);

export function keepFresh(provider: StoreProvider, o: KeepFresh): () => void {
  const reader = readerFor(provider);
  const now = o.now ?? Date.now;
  const wait = o.wait ?? retryWait;
  const tried = new Map<string, { failures: number; at: number }>();
  const hold = (s: StoreSource): boolean => { const b = tried.get(s.id); return !!b && now() - b.at < wait(b.failures); };
  let busy = false;
  const tick = async (): Promise<void> => {
    if (busy || !o.open() || reader.state.get().running) return;
    busy = true;
    try {
      const before = reader.state.get();
      await reader.readDue(hold);
      const after = new Map(provider.sources.get().map((s) => [s.id, s]));
      for (const id of reader.state.get() === before ? [] : reader.state.get().order) {
        const s = after.get(id);
        if (s?.error) tried.set(id, { failures: (tried.get(id)?.failures ?? 0) + 1, at: now() });
        else tried.delete(id);
      }
      for (const id of [...tried.keys()]) if (!after.get(id)?.error) tried.delete(id);
    } finally { busy = false; }
  };
  const timer = setInterval(() => { void tick(); }, o.every ?? 60_000);
  return () => { clearInterval(timer); };
}
