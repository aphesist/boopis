/* Who can answer next, from what the engine and the plugin say: the ladder's tiers first (the user's own configuration, cheapest
   first), then the models of the other configured providers (`model.options`). Pure, so it is tested against recorded shapes.
   The engine names providers and lists model ids; it has no label for a model, so the readable names come from the kit's
   parser at the places that draw them (`modelMark.called`), and a provider's plan name from `modelMark.provider`. */
import { modelMark } from '@boopis/ui';
import type { ModelChoice } from '../../data/types';
import type { ModelOptionsWire } from './wire';

/** a tier of the ladder: its name and the model it runs */
export interface LadderTier { name: string; provider: string; id: string }
/** how many of a provider's models are offered when the engine does not say which are featured */
export const FEATURED_LIMIT = 6;

/** 'provider/id' (the first slash splits: an id may have slashes of its own) */
export function splitValue(value: string): { provider: string; model: string } {
  const i = value.indexOf('/');
  return i < 0 ? { provider: '', model: value } : { provider: value.slice(0, i), model: value.slice(i + 1) };
}
export const valueOf = (provider: string, model: string): string => (provider ? provider + '/' + model : model);

/** the host's saved ladder (`provider/id` per tier) as tiers */
export const tiersFromHost = (tiers: readonly { name: string; model: string }[]): LadderTier[] =>
  tiers.map((t) => { const s = splitValue(t.model); return { name: t.name, provider: s.provider, id: s.model }; });

/** a model's own id, whoever serves it ("deepseek/deepseek-v4-pro" and "deepseek-v4-pro" are one model): the menu lists each once (QA B5) */
export const modelKey = (id: string): string => (id.split('/').pop() ?? id).trim().toLowerCase();
/** a model as the menu names it, for telling two rows apart */
const seen = (id: string): string => (modelMark.called(id) || modelKey(id)).trim().toLowerCase();

export function choicesFrom(options: ModelOptionsWire | null, ladder: readonly LadderTier[]): ModelChoice[] {
  const out: ModelChoice[] = [];
  const engineName = new Map((options?.providers ?? []).map((p) => [p.slug, p.name]));
  /* a provider the engine says it cannot use (no key, not signed in) offers nothing, a tier on it included (QA B5) */
  const unusable = new Set((options?.providers ?? []).filter((p) => p.authenticated === false).map((p) => p.slug));
  ladder.forEach((t, i) => {
    if (unusable.has(t.provider)) return;
    out.push({ value: valueOf(t.provider, t.id), provider: t.provider, model: t.id, providerName: modelMark.provider(t.provider, engineName.get(t.provider)), tier: i, tierName: t.name });
  });
  for (const p of options?.providers ?? []) {
    if (p.authenticated === false) continue;
    const featured = p.featured_models?.length ? p.featured_models : (p.models ?? []).slice(0, FEATURED_LIMIT);
    for (const m of featured) {
      if (out.some((c) => c.provider === p.slug && modelMark.same(c.model, m))) continue;   /* the pinned id of a tier is the tier */
      if (out.some((c) => modelKey(c.model) === modelKey(m))) continue;   /* one model is listed once, by the first that serves it (QA B5) */
      /* a provider's dated snapshots read as the model they snapshot ("deepseek-v4-pro-0813" is "DeepSeek V4 Pro"): a row the person
         cannot tell from another is listed once (QA B5, seen on the real app's OpenRouter) */
      if (out.some((c) => c.provider === p.slug && seen(c.model) === seen(m))) continue;
      out.push({ value: valueOf(p.slug, m), provider: p.slug, model: m, providerName: modelMark.provider(p.slug, p.name) });
    }
  }
  return out;
}
