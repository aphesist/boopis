import { logger } from '../../core/log';
import type { CarefulStep } from '../../data/session-s0';
import type { GatewayClient } from '../gateway';

const log = logger('live.reattach');

export async function settleLost(client: GatewayClient, session: string, pending: unknown): Promise<number> {
  const lost = (Array.isArray(pending) ? (pending as { admission_id?: string; status?: string; execution_generation?: number | null }[]) : []).filter((p) => p.status === 'unknown' && p.admission_id);
  for (const p of lost) await client.requestRaw('prompt.resolve_unknown', { session_id: session, admission_id: p.admission_id, execution_generation: p.execution_generation ?? 0 });
  return lost.length;
}

export interface Launched { step: CarefulStep | null; arm: Record<string, unknown> | null }

export async function restoreLaunch(client: GatewayClient, session: string, was: Launched): Promise<void> {
  if (!was.step) return;
  const now = (await client.requestRaw('plugin.boopis.describe', { session_id: session })) as { session?: { careful?: string | null } | null } | null;
  if (now?.session?.careful) return;
  log.info('the engine came back without this session\'s permission step; it is set again');
  await client.requestRaw('plugin.boopis.mode.set', { session_id: session, mode: was.step === 'full' ? 'ungoverned' : 'governed', careful: was.step, surface: 'session' });
  if (was.arm) await client.requestRaw('plugin.boopis.continue.arm', was.arm);
}
