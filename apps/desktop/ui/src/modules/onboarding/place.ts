import { kit } from '@boopis/ui';
import type { Place } from '../../data';
import { containersRow } from '../settings/computer';
import { yoursSetup } from '../settings/computer-pair';

const NOT_YET: readonly string[] = ['needs_runtime', 'stopped', 'installing', 'install_failed', 'manual', 'restart'];
export const needsSetup = (state: string | undefined): boolean => !!state && NOT_YET.includes(state);
export const ready = (p: Place | undefined): boolean => !!p && !NOT_YET.includes(p.state);

export function setupCard(c: Place): string {
  return kit.html.askCard({ variant: 'form', ask: 'Bots work here, each in a container', word: { text: '' }, fields: kit.html.card({ rows: [containersRow(c)] }) + (c.state === 'installing' ? '<div class="k7-pane__note">' + kit.html.progress({ label: 'Installing ' + (c.installs ?? 'Docker') }) + '</div>' : ''),
    answers: [{ label: 'Later', value: 'later' }], foot: 'Change it any time in Settings, General.', attrs: { 'data-ob': 'place-setup' } });
}

export type Kind = 'here' | 'server' | 'yours';
export const KIND_LIST: readonly { label: string; value: Kind; icon: string; word: { text: string } }[] = [
  { label: 'This computer', value: 'here', icon: 'computer', word: { text: 'Containers' } },
  { label: 'A server you rent', value: 'server', icon: 'terminal', word: { text: 'Always on' } },
  { label: 'A computer of yours', value: 'yours', icon: 'plug', word: { text: 'Paired by a code' } }];
const FOOT = 'Change it any time in Settings, General.';
const LATER = { label: 'Later', value: 'later' };

export const kindTiles = (picked?: Kind): string => kit.html.tiles({ variant: 'labs', label: 'Where bots work', compact: !!picked,
  tiles: KIND_LIST.map((t) => ({ label: t.label, value: t.value, icon: t.icon, opens: true, chosen: t.value === picked, ...(picked ? {} : { word: t.word }) })), attrs: { 'data-lab-kinds': '' } });

export function otherCard(k: 'server' | 'yours', address = ''): string {
  return k === 'server'
    ? kit.html.askCard({ variant: 'form', ask: 'A server you rent', word: { text: '' }, sub: 'Bots there keep working when this computer is off.', fields: kit.html.field({ id: 'hx-ob-host', label: 'Address', value: address, attrs: { 'data-ob-host': '' } }), answers: [{ label: 'Check', primary: true, value: 'check' }, LATER], foot: FOOT, attrs: { 'data-ob': 'place-setup', 'data-lab-setup': '' } })
    : kit.html.askCard({ variant: 'form', ask: 'A computer of yours', word: { text: '' }, sub: 'A Mac mini, an old laptop: any computer of yours that stays on. boopis on it sets it up for you.', fields: yoursSetup(), answers: [LATER], foot: FOOT, attrs: { 'data-ob': 'place-setup', 'data-lab-setup': '' } });
}
export const laterRow = '<div data-lab-later style="display: flex; align-items: center; gap: var(--sp-3);">' + kit.html.chip({ label: 'Later', variant: 'answer', value: 'later' }) + '<span class="k7-type-xs" style="color: var(--text-dim);">' + FOOT + '</span></div>';
