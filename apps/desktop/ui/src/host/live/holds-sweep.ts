import { logger } from '../../core/log';
import type { GatewayClient } from '../gateway';
import { heldCall, holds } from './holds';

const log = logger('holds-sweep');
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);

function open(events: unknown): Array<Record<string, unknown>> {
  const asked = new Map<string, Record<string, unknown>>();
  for (const e of rows(events)) {
    const p = (e['payload'] && typeof e['payload'] === 'object' ? e['payload'] : {}) as Record<string, unknown>;
    const id = p['prompt_id'];
    if (typeof id !== 'string') continue;
    if (e['type'] === 'approval.request') asked.set(id, p);
    else if (e['type'] === 'approval.settled') asked.delete(id);
  }
  return [...asked.values()];
}

async function sweepBot(bot: string, link: GatewayClient): Promise<number> {
  const live = await link.requestRaw('session.list', { scope: 'live' }) as { sessions?: unknown };
  let answered = 0;
  for (const s of rows(live.sessions)) {
    const sid = s['session_id'];
    if (s['running'] !== true || typeof sid !== 'string') continue;
    const replay = await link.requestRaw('session.events.since', { session_id: sid, last_seen: 0 }) as { events?: unknown };
    for (const p of open(replay.events).filter((x) => heldCall(bot, x))) {
      await link.requestRaw('approval.respond', { session_id: sid, execution_generation: p['execution_generation'], prompt_id: p['prompt_id'], choice: 'once' });
      answered++;
    }
  }
  return answered;
}

export async function sweepHeld(left: () => Promise<string[]>, swept: (bots: string[]) => Promise<unknown>, linkTo: (bot: string) => Promise<GatewayClient>): Promise<void> {
  const done: string[] = [];
  for (const name of await left()) {
    if (holds.has(name)) continue;
    try {
      const n = await sweepBot(name, await linkTo(name));
      if (n) log.info('let go ' + String(n) + ' held call(s) of ' + name + ' that no take over was waiting on');
      done.push(name);
    } catch (e) { log.debug('no held calls read for ' + name, e); }
  }
  if (done.length) await swept(done);
}
