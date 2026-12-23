import { entries } from '../data/providers';
import type { ProviderState } from './providers-bridge';

export const state = (way: string, status: ProviderState['status'], extra: Partial<ProviderState> = {}): ProviderState => {
  const kind = (way.endsWith('.local') ? 'local' : way.endsWith('.key') || way.includes('.key-') || way.startsWith('opencode.') ? 'key' : way === 'custom.endpoint' || way.startsWith('custom.') ? 'custom' : 'signin') as ProviderState['kind'];
  return { provider: way.split('.')[0] ?? way, way, kind, status, code: null, detail: null, plan: null, models_count: null, base_url: null, signin: null, checked_at: null, install: null, ...extra };
};
export const baseline = (): ProviderState[] => entries().flatMap((e) => e.ways.filter((w) => !w.hidden).map((w) => state(w.id, w.kind === 'key' ? 'needs_key' : w.kind === 'signin' ? 'signed_out' : w.kind === 'local' ? 'not_found' : 'connected')))
  .filter((x) => x.way !== 'custom.endpoint');
