import { KEYS, readJSON } from '../../core/settings';
import { olderRecord, stampRecord } from './ledger';
import type { DataProvider } from '../../data';
import type { ProvidersBridge } from '../../host/providers-bridge';
import { foundRows } from './model';
import type { Returning } from './ledger-pages';

export const LIST_MS = 3000;

export async function returningOf(p: DataProvider, providers: ProvidersBridge | null): Promise<Returning | null> {
  if ((readJSON(KEYS.onboarding) !== null && !olderRecord()) || !p.info.later?.has('drafts')) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<[]>((res) => { timer = setTimeout(() => res([]), LIST_MS); });
  const list = providers ? await Promise.race([providers.list().catch(() => []), late]).finally(() => clearTimeout(timer)) : [];
  const models = [...new Set(foundRows(new Map(list.map((s) => [s.way, s]))).map((r) => r.name))];
  const bots = p.bots.snapshot().bots.filter((b) => b.id !== 'boopis').length, sessions = p.sessions.list.get().length;
  if (models.length || bots || sessions) return { models, bots, sessions };
  if (olderRecord()) stampRecord();
  return null;
}
