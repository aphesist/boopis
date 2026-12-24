import type { GatewayClient } from '../gateway';
import type { PendingPick } from './session-model';

export interface ModelOverride { model: string; provider?: string }
export const overrideOf = (c: { provider: string; model: string }): ModelOverride => ({ model: c.model, ...(c.provider ? { provider: c.provider } : {}) });

export interface MutateModelWire {
  status?: string; revision?: number; execution_generation?: number; model?: string;
  confirm?: string; confirm_message?: string; target_model?: string; target_provider?: string;
  warnings?: { kind?: string; title?: string; message?: string }[];
}
export interface Fences { revision: number | null; generation: number | null }

export class ModelNeedsConfirmation extends Error {
  readonly warnings: readonly string[];
  constructor(message: string, warnings: readonly string[]) { super(message); this.name = 'ModelNeedsConfirmation'; this.warnings = warnings; }
}

const uuid = (): string => (globalThis.crypto?.randomUUID?.() ?? 'pick-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));

export function pickFor(current: PendingPick | null, value: string): PendingPick {
  return current && current.value === value ? current : { value, requestId: uuid(), asked: null, confirmed: null };
}

export function freshFences(e: unknown): { revision: number; generation: number } | null {
  const data = (e as { data?: unknown } | null)?.data as { reason?: unknown; revision?: unknown; execution_generation?: unknown } | undefined;
  if (!data || (data.reason !== 'revision_conflict' && data.reason !== 'stale_generation')) return null;
  return typeof data.revision === 'number' && typeof data.execution_generation === 'number' ? { revision: data.revision, generation: data.execution_generation } : null;
}

export function fencesFrom(res: unknown, into: Fences): void {
  const r = res as { revision?: unknown; execution_generation?: unknown } | null;
  if (typeof r?.revision === 'number') into.revision = r.revision;
  if (typeof r?.execution_generation === 'number') into.generation = r.execution_generation;
}

export async function mutate(client: Pick<GatewayClient, 'requestRaw'>, gw: string, fences: Fences, operation: string, payload: Record<string, unknown>, requestId = uuid()): Promise<MutateModelWire | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = (await client.requestRaw('session.mutate', { session_id: gw, request_id: requestId, expected_revision: fences.revision ?? 0, expected_generation: fences.generation ?? 0, operation, payload })) as MutateModelWire | null;
      fencesFrom(r, fences);
      return r;
    } catch (e) {
      const fresh = attempt === 0 ? freshFences(e) : null;
      if (!fresh) throw e;
      fences.revision = fresh.revision; fences.generation = fresh.generation;
    }
  }
}

export type SwitchOutcome = 'applied' | 'deferred' | 'noop';

export async function mutateModel(client: GatewayClient, gw: string, fences: Fences, pick: PendingPick, target: { provider: string; model: string }): Promise<SwitchOutcome> {
  const confirm = pick.confirmed && pick.confirmed === pick.asked ? pick.confirmed : null;
  const payload = { model: target.model, ...(target.provider ? { provider: target.provider } : {}), ...(confirm ? { confirm } : {}) };
  const r = await mutate(client, gw, fences, 'model', payload, pick.requestId);
  if (r?.status === 'confirmation_required') {
    pick.asked = typeof r.confirm === 'string' ? r.confirm : null;
    pick.confirmed = null;
    const warnings = (r.warnings ?? []).map((w) => w.message ?? w.title ?? '').filter((x) => x);
    throw new ModelNeedsConfirmation(r.confirm_message || warnings.join(' ') || 'This model needs your confirmation first.', warnings);
  }
  return r?.status === 'deferred' ? 'deferred' : r?.status === 'noop' ? 'noop' : 'applied';
}

export async function mutateEffort(client: GatewayClient, gw: string, fences: Fences, effort: string): Promise<SwitchOutcome> {
  const r = await mutate(client, gw, fences, 'reasoning', { effort });
  return r?.status === 'deferred' ? 'deferred' : r?.status === 'noop' ? 'noop' : 'applied';
}
