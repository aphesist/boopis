import { commands } from './bindings';
import { asHostError } from './bridge';

export type BotsCommands = Pick<typeof commands, 'botsPrepare' | 'botsSetModel' | 'botsRelease' | 'botsNotice' | 'botRunLimitGet' | 'botRunLimitSet'>;

export const CONFIRM_MODEL = 'hx.bots.confirm_model';

export interface BotsBridge {
  prepare(name: string, fresh: boolean): Promise<{ changed: boolean; problems: readonly string[]; unfinished?: boolean }>;
  setModel(name: string, provider: string, model: string, confirm: boolean): Promise<{ provider: string; model: string; problems: readonly string[] }>;
  release(name: string): Promise<void>;
  notice(): Promise<string | null>;
  runLimit(name: string): Promise<{ turns: number | null; fallback: number }>;
  setRunLimit(name: string, turns: number | null): Promise<{ turns: number | null; fallback: number }>;
  ownerGrant?(purpose: 'bots.write.approvals' | 'bots.write.cap'): Promise<string>;
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}

export function tauriBotsBridge(api: BotsCommands = commands): BotsBridge {
  const view = (v: { max_turns: number | null; default_max_turns: number }): { turns: number | null; fallback: number } => ({ turns: v.max_turns, fallback: v.default_max_turns });
  return {
    prepare: (name, fresh) => call(api.botsPrepare(name, fresh)),
    setModel: (name, provider, model, confirm) => call(api.botsSetModel(name, provider, model, confirm)),
    release: async (name) => { await call(api.botsRelease(name)); },
    notice: () => call(api.botsNotice()),
    runLimit: async (name) => view(await call(api.botRunLimitGet(name))),
    setRunLimit: async (name, turns) => view(await call(api.botRunLimitSet(name, turns))),
    ownerGrant: (purpose) => call(commands.ownerGrant(purpose))
  };
}
