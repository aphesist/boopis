import { endpointRules } from '../data/providers';
import type { Entry, Way } from '../data/providers';
import type { ProvidersBridge } from './providers-bridge';

export interface LocalUse { model: string | null; builtin: boolean; said?: string }

export function localUseNote(entry: Entry, use: LocalUse): string {
  const off = 'Governed mode stays off for models on this computer.';
  if (use.builtin && use.said) return `${use.said} ${off}`;
  if (use.model) return `Using ${use.model} on ${entry.label}. ${off}`;
  return `${entry.label} is added to your model list.`;
}

export async function useLocalRuntime(bridge: ProvidersBridge, way: Way, baseUrl: string): Promise<LocalUse> {
  if (way.config === 'builtin') {
    const s = await bridge.useLocal(way.id, null);
    return { model: s.detail ? s.detail.replace(/^Using /, '').replace(/\.( .*)?$/, '') : null, builtin: true, ...(s.detail ? { said: s.detail } : {}) };
  }
  const mode = way.api_mode ?? 'chat_completions';
  const t = await bridge.testEndpoint({ base_url: baseUrl, api_mode: mode });
  const first = t.models[0] ?? null;
  await bridge.addEndpoint({
    name: (way.slug ?? way.engine ?? way.id).replace(/^custom-/, ''), base_url: baseUrl, api_mode: mode, key: null,
    models: t.models.slice(0, endpointRules().limits.max_models), discover: true, context_length: null, request_timeout_s: null, use_model: first
  });
  return { model: first, builtin: false };
}
