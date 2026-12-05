/* O-X03 (ONBOARDING.md "The ledger"): an install from before the ledger, or with a ledger older than this page (ledger.ts `VERSION`), that has sign-ins,
   bots or sessions gets one page for reading drafts (`drafts`) in place of the first run, once: opening it stamps the ledger (REPASS rule 2) */
import { KEYS, readJSON } from '../../core/settings';
import { olderRecord } from './ledger';
import type { DataProvider } from '../../data';
import type { ProvidersBridge } from '../../host/providers-bridge';
import { foundRows } from './model';
import type { Returning } from './ledger-pages';

/** what this install already has, or null where the page is not for it */
export async function returningOf(p: DataProvider, providers: ProvidersBridge | null): Promise<Returning | null> {
  if ((readJSON(KEYS.onboarding) !== null && !olderRecord()) || !p.info.later?.has('drafts')) return null;
  const list = providers ? await providers.list().catch(() => []) : [];
  const models = [...new Set(foundRows(new Map(list.map((s) => [s.way, s]))).map((r) => r.name))];
  const bots = p.bots.snapshot().bots.filter((b) => b.id !== 'boopis').length, sessions = p.sessions.list.get().length;
  return models.length || bots || sessions ? { models, bots, sessions } : null;
}
