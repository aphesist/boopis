import { kit } from '@boopis/ui';
import type { LocalApiBridge, LocalApiStatus } from '../../host/local-api';
import { describeStatus } from '../../host/local-api';
import { localApiHost } from './host';
import { fill } from './page';
import { actionsHTML, buttonHTML, esc, said, section, switchHTML } from './rows';

const copy = async (text: string): Promise<void> => {
  try { await navigator.clipboard.writeText(text); kit.notify('Copied'); } catch { kit.notify('Copy is blocked here'); }
};
const monoSub = (text: string, id: string, hint: string): string => '<span class="k7-mono" id="' + id + '">' + esc(text) + '</span><br>' + esc(hint);

export function localApiHTML(s: LocalApiStatus): string {
  const on = s.running;
  return section('Local API', [
    { label: 'Let other apps on this computer connect', sub: describeStatus(s), control: switchHTML('local-api', 'Let other apps on this computer connect', s.enabled && (on || !!s.problem)) },
    ...(on && s.url ? [{ label: 'Address', subHTML: monoSub(s.url, 'hx-local-api-url', 'Only this computer can reach it.'), control: actionsHTML(buttonHTML('Copy', { variant: 'ghost', attrs: { 'data-copy': 'url', 'aria-label': 'Copy the address' } })) }] : []),
    ...(on && s.token_file ? [
      { label: 'Token file', subHTML: monoSub(s.token_file, 'hx-local-api-file', 'Only you can read it, and it changes at every start.'), control: actionsHTML(buttonHTML('Copy path', { variant: 'ghost', attrs: { 'data-copy': 'file', 'aria-label': 'Copy path of the token file' } })) },
      { label: 'Rotate token', sub: 'Disconnects apps until they read the new token.', control: buttonHTML('Rotate token', { attrs: { 'data-rotate': '' } }) }
    ] : [])
  ], { 'data-part': 'local-api' });
}

export function renderLocalApi(sec: HTMLElement, s: LocalApiStatus, bridge: LocalApiBridge | null): void {
  fill(sec, localApiHTML(s));
  if (!bridge) return;
  const redraw = (next: LocalApiStatus): void => { renderLocalApi(sec, next, bridge); };
  const fail = (e: unknown): void => { kit.notify(said(e)); void bridge.status().then(redraw, () => undefined); };
  sec.querySelector('[data-set="local-api"]')?.addEventListener('ui:change', (e) => { void bridge.setEnabled(!!(e as CustomEvent<{ value: boolean }>).detail.value).then(redraw, fail); });
  sec.querySelector('[data-copy="url"]')?.addEventListener('click', () => { if (s.url) void copy(s.url); });
  sec.querySelector('[data-copy="file"]')?.addEventListener('click', () => { if (s.token_file) void copy(s.token_file); });
  sec.querySelector('[data-rotate]')?.addEventListener('click', () => { void bridge.rotate().then((next) => { kit.notify('Token rotated and apps disconnected'); redraw(next); }, fail); });
}

export async function mountLocalApi(host: HTMLElement): Promise<void> {
  const bridge = await localApiHost();
  if (!bridge) return;
  try { renderLocalApi(host, await bridge.status(), bridge); } catch (e) { host.replaceChildren(); kit.notify(e instanceof Error ? e.message : 'Local API settings could not be read'); }
}
