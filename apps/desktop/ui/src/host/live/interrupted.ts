import { logger } from '../../core/log';
import type { NoteMessage, ThreadMessage } from '../../data/types';

const log = logger('bot-chat');
const CUT: readonly RegExp[] = [
  /^Gateway restarting: this turn was interrupted and will not be run again\. Send your message again once Hermes reconnects\.$/,
  /^Gateway shutting down: this turn was interrupted and will not be run again\. Send your message again once Hermes is back\.$/,
  /^Your request was not processed\. Send it again if you still want me to carry it out\.$/,
  /^This turn did not complete\. Some actions may already have run; verify their effects before resending\.$/
];
export const isCut = (text: string): boolean => CUT.some((r) => r.test(text.trim()));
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
export function didNotAnswer(id: string, name: string, before: readonly ThreadMessage[], t = ''): NoteMessage {
  const ask = [...before].reverse().find((m) => m.kind === 'text' && m.who === 'you');
  return { kind: 'note', id, who: 'app', t, text: name + ' did not get to answer this.', ...(ask?.kind === 'text' ? { again: ask.text } : {}) };
}
