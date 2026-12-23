import type { FormSpec } from '../data';
import type { Entry, Way } from '../data/providers';
import type { ProviderState } from './providers-bridge';

const moment = (ms: number): string => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export function keyHint(state: ProviderState): string {
  const at = state.checked_at == null ? '' : moment(state.checked_at);
  if (state.status === 'error') return [state.detail, at && `Checked ${at}.`].filter(Boolean).join(' ');
  if (state.status === 'connected') return at && `Accepted ${at}`;
  return at ? `Checked ${at}, with no answer` : 'Not checked yet';
}

export function keyForm(entry: Entry, way: Way, changing: boolean): FormSpec {
  const url = way.key?.url ? way.key.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : '';
  const notes = way.notes.filter((n) => !(n.where === 'row' || n.kind === 'terms')).map((n) => n.text);
  const why = [url ? `Make a key at ${url}.` : '', ...notes].filter(Boolean).join(' ');
  return {
    id: 'provider.key.' + way.id, kind: 'credential', title: `${changing ? 'Change the key for' : 'Add a key for'} ${way.label}`, origin: { kind: 'host' }, defer: false, why,
    provider: entry.label, receipt: 'Saved', effect: 'Saving restarts boopis’s engine.',
    schema: { properties: { key: { type: 'string', title: 'API key', 'x-secret': true } }, required: ['key'] },
    submit: { label: 'Save key' }, cancel: { label: 'Cancel' }
  };
}
