/* Calls a bot waits on while the person has its screen (spec bots-computer 2b): held at the engine's approval gate, no chat card;
   "I'm done" (or any end of the take over) answers them. */
const active = new Set<string>();
const waiting = new Map<string, Array<() => void>>();

type Say = 'taken' | 'done';
const heard: Record<Say, Set<(bot: string) => void>> = { taken: new Set(), done: new Set() };

export const holds = {
  /** the host said the person has the screen (`taken`), or the person handed it back (`done`): not when it was lost or left */
  on(say: Say, fn: (bot: string) => void): () => void { heard[say].add(fn); return () => { heard[say].delete(fn); }; },
  say(say: Say, bot: string): void { for (const fn of heard[say]) fn(bot); },
  /** the person has the bot's screen */
  begin(bot: string): void { active.add(bot); },
  /** the person no longer has it: every call waiting at the gate goes ahead */
  end(bot: string): void {
    active.delete(bot);
    for (const answer of waiting.get(bot) ?? []) answer();
    waiting.delete(bot);
  },
  /** the person has the bot's screen now */
  has: (bot: string): boolean => active.has(bot),
  /** a call waits at the gate: answered when the take over ends, now if it already has */
  wait(bot: string, answer: () => void): void {
    if (!active.has(bot)) { answer(); return; }
    waiting.set(bot, [...(waiting.get(bot) ?? []), answer]);
  }
};

/* The engine's `approval.request` has the plugin's words, not its rule key: the hold is known by them.
   Keep in step with plugins/boopis/control `message` (tests/test_control.py). */
const heldWords = (bot: string): string => bot + ' is paused: a person is in control of its screen. This step waits and goes ahead when they hand control back. Do not try another tool and do not end the task; wait.';
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
/** whether an `approval.request` is the plugin holding a call of `bot` while the person has its screen: not a question for anyone */
export const heldCall = (bot: string, p: Record<string, unknown>): boolean => text(p['description']) === heldWords(bot);

/** what a bot's link gives: its events, and a way to answer the engine */
export interface Wire {
  onEvent(fn: (e: { type: string; session_id?: string; execution_generation?: number; payload?: unknown }) => void): () => void;
  requestRaw(method: string, params: Record<string, unknown>): Promise<unknown>;
}

/** answer, once, the calls the plugin holds for `bot` when the take over ends; returns the way to stop listening */
export function keepWaiting(bot: string, link: Wire, onError: (e: unknown) => void): () => void {
  return link.onEvent((ev) => {
    const p = (ev.payload ?? {}) as Record<string, unknown>;
    const id = text(p['prompt_id']);
    if (ev.type !== 'approval.request' || !id || !heldCall(bot, p)) return;
    const gen = typeof p['execution_generation'] === 'number' ? p['execution_generation'] : ev.execution_generation;
    holds.wait(bot, () => { link.requestRaw('approval.respond', { session_id: ev.session_id, execution_generation: gen, prompt_id: id, choice: 'once' }).catch(onError); });
  });
}
