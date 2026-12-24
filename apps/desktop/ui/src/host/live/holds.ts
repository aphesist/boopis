const active = new Set<string>();
const waiting = new Map<string, Array<() => void>>();

type Say = 'taken' | 'done';
const heard: Record<Say, Set<(bot: string) => void>> = { taken: new Set(), done: new Set() };

export const holds = {
  on(say: Say, fn: (bot: string) => void): () => void { heard[say].add(fn); return () => { heard[say].delete(fn); }; },
  say(say: Say, bot: string): void { for (const fn of heard[say]) fn(bot); },
  begin(bot: string): void { active.add(bot); },
  end(bot: string): void {
    active.delete(bot);
    for (const answer of waiting.get(bot) ?? []) answer();
    waiting.delete(bot);
  },
  has: (bot: string): boolean => active.has(bot),
  wait(bot: string, answer: () => void): void {
    if (!active.has(bot)) { answer(); return; }
    waiting.set(bot, [...(waiting.get(bot) ?? []), answer]);
  }
};

const heldWords = (bot: string): string => bot + ' is paused: a person is in control of its screen. This step waits and goes ahead when they hand control back. Do not try another tool and do not end the task; wait.';
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
export const heldCall = (bot: string, p: Record<string, unknown>): boolean => text(p['description']) === heldWords(bot);

export interface Wire {
  onEvent(fn: (e: { type: string; session_id?: string; execution_generation?: number; payload?: unknown }) => void): () => void;
  requestRaw(method: string, params: Record<string, unknown>): Promise<unknown>;
}

export function keepWaiting(bot: string, link: Wire, onError: (e: unknown) => void): () => void {
  return link.onEvent((ev) => {
    const p = (ev.payload ?? {}) as Record<string, unknown>;
    const id = text(p['prompt_id']);
    if (ev.type !== 'approval.request' || !id || !heldCall(bot, p)) return;
    const gen = typeof p['execution_generation'] === 'number' ? p['execution_generation'] : ev.execution_generation;
    holds.wait(bot, () => { link.requestRaw('approval.respond', { session_id: ev.session_id, execution_generation: gen, prompt_id: id, choice: 'once' }).catch(onError); });
  });
}
