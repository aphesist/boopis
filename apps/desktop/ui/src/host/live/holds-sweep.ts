/* A take over that ended with its window leaves held cards at the engine's gate to be denied. The next window answers
   them `once`, for the bots the host names only, so one denial at most. */
import { logger } from '../../core/log';
import type { GatewayClient } from '../gateway';
import { heldCall, holds } from './holds';

const log = logger('holds-sweep');
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);

/** the approvals a replay of a session's events leaves open: asked and not settled */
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

/** answer, once, the held cards of one bot that are waiting now; the number answered. Only reads (`session.list`, `session.events.since`). */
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

/** the bots whose take over the host ended without a window; each is looked at, and told to the host as looked at when it was */
export async function sweepHeld(left: () => Promise<string[]>, swept: (bots: string[]) => Promise<unknown>, linkTo: (bot: string) => Promise<GatewayClient>): Promise<void> {
  const done: string[] = [];
  for (const name of await left()) {
    if (holds.has(name)) continue;   /* a person has it again: nothing of the last take over waits */
    try {
      const n = await sweepBot(name, await linkTo(name));
      if (n) log.info('let go ' + String(n) + ' held call(s) of ' + name + ' that no take over was waiting on');
      done.push(name);
    } catch (e) { log.debug('no held calls read for ' + name, e); }
  }
  if (done.length) await swept(done);
}
