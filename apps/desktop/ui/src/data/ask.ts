/* A bot asking for the person at its screen (spec bots-computer 2b): the card in its thread. Taking over is the screen's own state;
   the thread keeps only how the ask ended. */
export interface AskMessage {
  kind: 'ask'; id: string; who: string; t: string;
  /** what the bot asks the person to do on its screen */
  ask: string;
  /** waiting for the person; or handed back ("I'm done"), skipped, or over by itself (the question timed out or the step ended) */
  state: 'needs' | 'done' | 'skipped' | 'ended';
  resolvedAt?: string;
}
