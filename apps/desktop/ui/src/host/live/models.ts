import { modelMark } from '@boopis/ui';
import type { ModelChoice } from '../../data/types';
import type { ModelOptionsWire } from './wire';

export interface LadderTier { name: string; provider: string; id: string }
export const FEATURED_LIMIT = 6;

export function splitValue(value: string): { provider: string; model: string } {
  const i = value.indexOf('/');
  return i < 0 ? { provider: '', model: value } : { provider: value.slice(0, i), model: value.slice(i + 1) };
}
export const valueOf = (provider: string, model: string): string => (provider ? provider + '/' + model : model);

export const tiersFromHost = (tiers: readonly { name: string; model: string }[]): LadderTier[] =>
  tiers.map((t) => { const s = splitValue(t.model); return { name: t.name, provider: s.provider, id: s.model }; });

export const modelKey = (id: string): string => (id.split('/').pop() ?? id).trim().toLowerCase();
const seen = (id: string): string => (modelMark.called(id) || modelKey(id)).trim().toLowerCase();

export function choicesFrom(options: ModelOptionsWire | null, ladder: readonly LadderTier[]): ModelChoice[] {
  const out: ModelChoice[] = [];
  const engineName = new Map((options?.providers ?? []).map((p) => [p.slug, p.name]));
  const unusable = new Set((options?.providers ?? []).filter((p) => p.authenticated === false).map((p) => p.slug));
  ladder.forEach((t, i) => {
    if (unusable.has(t.provider)) return;
    out.push({ value: valueOf(t.provider, t.id), provider: t.provider, model: t.id, providerName: modelMark.provider(t.provider, engineName.get(t.provider)), tier: i, tierName: t.name });
  });
  for (const p of options?.providers ?? []) {
    if (p.authenticated === false) continue;
    const featured = p.featured_models?.length ? p.featured_models : (p.models ?? []).slice(0, FEATURED_LIMIT);
    for (const m of featured) {
      if (out.some((c) => c.provider === p.slug && modelMark.same(c.model, m))) continue;
      if (out.some((c) => modelKey(c.model) === modelKey(m))) continue;
      if (out.some((c) => c.provider === p.slug && seen(c.model) === seen(m))) continue;
      out.push({ value: valueOf(p.slug, m), provider: p.slug, model: m, providerName: modelMark.provider(p.slug, p.name) });
    }
  }
  return out;
}
