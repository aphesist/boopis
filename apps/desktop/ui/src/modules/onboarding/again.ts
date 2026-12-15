/* The first run's parts again (O-X02's "Run it again", ADR-0073), from Settings and the boopis bot (main.ts hears the host's event), played
   on a copy of the parts' record for this launch (ledger.ts beginReplay): the record a relaunch reads, model setup, bots and folders stay */
import { emit } from '../../core/bus';
import { beginReplay, forgetBoopis, ledger, startParts, writeLedger } from './ledger';

/** the Sessions part again, from its walk (Settings' Sessions row); a part skipped before is started for real, and kept */
export function runSessionsAgain(from: string): void {
  if (ledger().sessions !== 'skipped') beginReplay();
  writeLedger({ sessions: 'careful' });
  emit('hx:new-session', { from });
}

/** the whole first run in the app again: the Sessions part, then the hand-off to the boopis bot and its part (the bot asked for it) */
export function runFirstRunAgain(from: string): void {
  beginReplay();
  forgetBoopis();
  startParts(false);   /* started in this launch: the canvas plays it, never asks whether to pick it up */
  runSessionsAgain(from);
}
