/* A turn the engine cut short is written into the session as an assistant row in the engine's own words (its gateway's
   session_settlement_recovery.py and agent/turn_failure_copy.py); matched by that text, never shown: the bot did not get to answer */
import { logger } from '../../core/log';
import type { NoteMessage, ThreadMessage } from '../../data/types';

const log = logger('bot-chat');
/* matched whole and exactly, as regular expressions: the engine's sentences are its own, never the app's copy */
const CUT: readonly RegExp[] = [
  /* RESTART_INTERRUPT_NOTICE, SHUTDOWN_INTERRUPT_NOTICE (the gateway restarted or shut down with the turn running) */
  /^Gateway restarting: this turn was interrupted and will not be run again\. Send your message again once Hermes reconnects\.$/,
  /^Gateway shutting down: this turn was interrupted and will not be run again\. Send your message again once Hermes is back\.$/,
  /* FAILED_TURN_NOTICE, PARTIAL_FAILED_TURN_NOTICE (the core's closer of an interrupted turn, and of one lost while it ran) */
  /^Your request was not processed\. Send it again if you still want me to carry it out\.$/,
  /^This turn did not complete\. Some actions may already have run; verify their effects before resending\.$/
];
export const isCut = (text: string): boolean => CUT.some((r) => r.test(text.trim()));
/** the engine's words when `text` is its line for a turn it cut short, else null; the words go to the log (Diagnostics), never the thread */
export function cutWords(botId: string, text: unknown): string | null {
  const t = typeof text === 'string' ? text.trim() : '';
  if (!isCut(t)) return null;
  log.info(botId + '’s turn was cut short by the engine: ' + t);
  return t;
}
const STOPPED = /^Operation interrupted(?:\.|: waiting for the provider to recover \(.*\)\.|: waiting for model response \(.*\)\.|: handling API error \(.*\)\.|: retrying (?:API call after error|empty response from model) \(.*\)\.| during retry \(.*\)\.)$/s;
export const REPLY_STOPPED = 'The reply was stopped.';
export function stoppedWords(who: string, text: unknown): boolean {
  const t = typeof text === 'string' ? text.trim() : '';
  if (!STOPPED.test(t)) return false;
  log.info(who + '’s turn was stopped: ' + t);
  return true;
}
/** the line a turn with no answer is drawn as, under the message it did not answer, which Ask again sends again */
export function didNotAnswer(id: string, name: string, before: readonly ThreadMessage[], t = ''): NoteMessage {
  const ask = [...before].reverse().find((m) => m.kind === 'text' && m.who === 'you');
  return { kind: 'note', id, who: 'app', t, text: name + ' did not get to answer this.', ...(ask?.kind === 'text' ? { again: ask.text } : {}) };
}
