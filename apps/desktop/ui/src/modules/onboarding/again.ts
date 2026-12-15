/* The first run's parts again (O-X02's "Run it again", ADR-0073), from Settings and from the boopis bot (main.ts hears the host's
   event). Only the Sessions and Bots parts' record starts over: the model setup, bots, folders, rules and conversations stay. */
import { emit } from '../../core/bus';
import { forgetBoopis, startParts, writeLedger } from './ledger';

/** the Sessions part again, from how careful sessions should be (Settings' Sessions row) */
export function runSessionsAgain(from: string): void {
  writeLedger({ sessions: 'careful' });
  emit('hx:new-session', { from });
}

/** the whole first run in the app again: the Sessions part, then the hand-off to the boopis bot and its part (the bot asked for it) */
export function runFirstRunAgain(from: string): void {
  forgetBoopis();
  startParts(false);   /* started in this launch: the canvas plays it, never asks whether to pick it up */
  runSessionsAgain(from);
}
