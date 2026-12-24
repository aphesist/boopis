import { emit } from '../../core/bus';
import { beginReplay, forgetBoopis, ledger, startParts, writeLedger } from './ledger';

export function runSessionsAgain(from: string): void {
  if (ledger().sessions !== 'skipped') beginReplay();
  writeLedger({ sessions: 'careful' });
  emit('hx:new-session', { from });
}

export function runFirstRunAgain(from: string): void {
  beginReplay();
  forgetBoopis();
  startParts(false);
  runSessionsAgain(from);
}
