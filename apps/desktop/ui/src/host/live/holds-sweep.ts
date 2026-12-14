/* A window that died while holding a bot leaves its held cards at the engine's gate to be denied. A starting window answers
   them `once` unless a take over has the bot's screen, so a dead window costs at most one denial. */
import { logger } from '../../core/log';
import type { GatewayClient } from '../gateway';
import { heldCall, holds } from './holds';

const log = logger('holds-sweep');
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);

/** answer, once, the held cards of one bot that are waiting now; the number answered */
async function sweepBot(bot: string, link: GatewayClient): Promise<number> {
  const live = await link.requestRaw('session.list', { scope: 'live' }) as { sessions?: unknown };
  let answered = 0;
  for (const s of rows(live.sessions)) {
    if (s['running'] !== true || typeof s['session_id'] !== 'string') continue;
    const snap = await link.requestRaw('session.resume', { session_id: s['session_id'] }) as { prompts?: unknown };
    for (const p of rows(snap.prompts)) {
      if (p['kind'] !== 'approval' || !heldCall(bot, p) || typeof p['prompt_id'] !== 'string') continue;
      await link.requestRaw('approval.respond', { session_id: s['session_id'], execution_generation: p['execution_generation'], prompt_id: p['prompt_id'], choice: 'once' });
      answered++;
    }
  }
  return answered;
}

/** every bot the plugin knows, except one whose screen the person has now */
export async function sweepHeld(request: (method: string, params: Record<string, unknown>) => Promise<unknown>, linkTo: (bot: string) => Promise<GatewayClient>): Promise<void> {
  const res = await request('plugin.boopis.bots.read', {}) as { bots?: unknown };
  for (const b of rows(res.bots)) {
    const name = b['name'];
    if (typeof name !== 'string' || holds.has(name) || b['archived']) continue;
    try { const n = await sweepBot(name, await linkTo(name)); if (n) log.info('let go ' + String(n) + ' held call(s) of ' + name + ' that no take over was waiting on'); } catch (e) { log.debug('no held calls read for ' + name, e); }
  }
}
