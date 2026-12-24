import { commands } from './bindings';
import type { LocalApiStatus } from './bindings';
import { asHostError } from './bridge';

export type { LocalApiStatus };

export interface LocalApiBridge {
  status(): Promise<LocalApiStatus>;
  setEnabled(enabled: boolean): Promise<LocalApiStatus>;
  rotate(): Promise<LocalApiStatus>;
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}

export function tauriLocalApiBridge(): LocalApiBridge {
  return {
    status: () => call(commands.localApiStatus()),
    setEnabled: (enabled) => call(commands.localApiSetEnabled(enabled)),
    rotate: () => call(commands.localApiRotateToken())
  };
}

export function describeStatus(s: LocalApiStatus): string {
  if (s.problem) return s.problem;
  if (!s.running) return 'Lets apps see your bots, answer approvals and message them.';
  return s.streams === 0 ? 'No app connected.' : s.streams === 1 ? 'One app connected.' : s.streams + ' apps connected.';
}
