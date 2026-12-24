import { logger } from '../../core/log';
import type { ModelChoice } from '../../data/types';
import type { GatewayClient } from '../gateway';

const log = logger('live');
export interface RosterWord { alias: string; provider: string; model: string }

export const rosterOf = (choices: readonly Pick<ModelChoice, 'provider' | 'model'>[]): { provider: string; model: string }[] =>
  choices.filter((c) => c.model).map((c) => ({ provider: c.provider, model: c.model }));

export async function sendRoster(client: Pick<GatewayClient, 'requestRaw'>, choices: readonly Pick<ModelChoice, 'provider' | 'model'>[]): Promise<readonly RosterWord[]> {
  const models = rosterOf(choices);
  if (!models.length) return [];
  try {
    const res = await client.requestRaw('plugin.boopis.dispatch.roster', { models }) as { aliases?: readonly RosterWord[] } | null;
    return res?.aliases ?? [];
  } catch (e) {
    log.info('the plugin did not take the models, so this session cannot send tasks to a named model', e);
    return [];
  }
}
