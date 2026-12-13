/* The first run's "where bots work" with no containers yet (stories v7/bots-computer-setup 8e): the pick opens its setup in the same
   card, and containers that answer are the answer. */
import { kit } from '@boopis/ui';
import type { Place } from '../../data';
import { containersRow } from '../settings/computer';

/** the states in which This computer cannot take a bot yet */
const NOT_YET: readonly string[] = ['needs_runtime', 'stopped', 'installing', 'install_failed', 'manual', 'restart'];
/** whether picking this place opens its setup instead of answering */
export const needsSetup = (state: string | undefined): boolean => !!state && NOT_YET.includes(state);
/** whether the place can take a bot now */
export const ready = (p: Place | undefined): boolean => !!p && !NOT_YET.includes(p.state);

/** the card: what the containers need, the one thing to do, and Later */
export function setupCard(c: Place): string {
  return kit.html.askCard({ variant: 'form', ask: 'Bots work here, each in a container', word: { text: '' }, fields: kit.html.card({ rows: [containersRow(c)] }) + (c.state === 'installing' ? '<div class="k7-pane__note">' + kit.html.progress({ label: 'Installing ' + (c.installs ?? 'Docker') }) + '</div>' : ''),
    answers: [{ label: 'Later', value: 'later' }], foot: 'Change it any time in Settings, General.', attrs: { 'data-ob': 'place-setup' } });
}
