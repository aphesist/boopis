/* The bot's computer, design renders only: the remote screen is a picture of an invented desktop, in its own colours (a screen does not
   follow the theme). The kit's Screen frames it. The helpers both of its stories share follow it. */
import { kit } from '@boopis/ui';
import type { ScreenOpts } from '@boopis/ui';
import type { AppCtx, State } from './types';

const W = 1600, H = 1000;
const mono = 'font-family="DejaVu Sans Mono, monospace"', sans = 'font-family="DejaVu Sans, sans-serif"';
const term = [
  '$ cd ~/qa/pricing', '$ ./check-widths.sh --site staging', 'Checking 3 widths: 390, 1200, 1440', '  390   ok', '  1200  2 spacing issues',
  '  1440  ok', 'The plan table needs a signed-in view.', 'Opening the sign-in page in the browser.', '$ _'
];
const desktop = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '">' +
  '<rect width="' + W + '" height="' + H + '" fill="#3a4250"/>' +
  /* the browser, to the right: a staging page asking to sign in */
  '<g transform="translate(560 60)"><rect width="980" height="820" rx="10" fill="#f4f5f7"/><rect width="980" height="44" rx="10" fill="#dfe2e7"/><rect y="34" width="980" height="10" fill="#dfe2e7"/>' +
  '<rect x="14" y="8" width="210" height="30" rx="7" fill="#f4f5f7"/><text x="30" y="28" ' + sans + ' font-size="14" fill="#2b2f36">Sign in · Staging</text>' +
  '<circle cx="930" cy="22" r="6" fill="#b9bec7"/><circle cx="954" cy="22" r="6" fill="#b9bec7"/><rect y="44" width="980" height="44" fill="#eceef1"/>' +
  '<rect x="60" y="53" width="860" height="26" rx="13" fill="#ffffff"/><text x="78" y="71" ' + sans + ' font-size="13" fill="#5b616b">staging.example.test/sign-in</text>' +
  '<rect x="330" y="230" width="320" height="330" rx="12" fill="#ffffff" stroke="#e1e4e8"/>' +
  '<text x="490" y="282" text-anchor="middle" ' + sans + ' font-size="22" font-weight="600" fill="#1f2328">Sign in</text>' +
  '<text x="358" y="330" ' + sans + ' font-size="13" fill="#5b616b">Username</text><rect x="358" y="340" width="264" height="38" rx="8" fill="#ffffff" stroke="#c9ced6"/>' +
  '<text x="358" y="410" ' + sans + ' font-size="13" fill="#5b616b">Password</text><rect x="358" y="420" width="264" height="38" rx="8" fill="#ffffff" stroke="#c9ced6"/>' +
  '<rect x="358" y="486" width="264" height="40" rx="8" fill="#3d5a80"/><text x="490" y="511" text-anchor="middle" ' + sans + ' font-size="14" fill="#ffffff">Sign in</text></g>' +
  /* the terminal, to the left and in front */
  '<g transform="translate(60 260)"><rect width="640" height="560" rx="10" fill="#15181d"/><rect width="640" height="40" rx="10" fill="#23272e"/><rect y="30" width="640" height="10" fill="#23272e"/>' +
  '<text x="320" y="26" text-anchor="middle" ' + sans + ' font-size="14" fill="#aab1bb">Terminal</text>' +
  term.map((l, i) => '<text x="24" y="' + (82 + i * 30) + '" ' + mono + ' font-size="17" fill="' + (l.startsWith('$') ? '#8fd18b' : '#d5dae1') + '">' + l.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</text>').join('') + '</g>' +
  /* the panel along the bottom: a few plain launchers and the clock */
  '<rect y="' + (H - 52) + '" width="' + W + '" height="52" fill="#1d2127"/>' +
  [0, 1, 2, 3].map((i) => '<rect x="' + (680 + i * 64) + '" y="' + (H - 40) + '" width="28" height="28" rx="6" fill="' + ['#5b6b82', '#6f8f6a', '#8a7a5c', '#6a6f8f'][i] + '"/>').join('') +
  '<text x="' + (W - 30) + '" y="' + (H - 20) + '" text-anchor="end" ' + sans + ' font-size="16" fill="#c9ced6">Wed 14:12</text></svg>';
export const DESKTOP = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(desktop);

const IRIS = { id: 'iris', name: 'iris', shape: 'flower', color: '#3b82f6', state: 'idle' } as const;
export const MOCK = { url: '/v6/__index.html', note: 'no board draws the bot\'s computer: a derived design for the owner (COVERAGE list 2)' };
export const nodes = (html: string): HTMLElement[] => { const t = document.createElement('template'); t.innerHTML = html.trim(); return [...t.content.children].map((e) => kit.wire(e as HTMLElement)); };
export const node = (html: string): HTMLElement => nodes(html)[0] as HTMLElement;
export const st = (tags: State['tags'], setup: (c: AppCtx) => Promise<void>, note: string, overlay?: State['overlay']): State => ({ tags, note, app: { provider: { sessions: 'none' }, setup }, ...(overlay ? { overlay } : {}) });
export const blur = (): void => { (document.activeElement as HTMLElement | null)?.blur(); };
/** the Bots tab with iris chosen, its details open or not */
export const open = (o: { right?: 'open' | 'closed'; left?: 'open' | 'closed' } = {}) => async (c: AppCtx): Promise<void> => {
  c.hx.setState({ tab: 'bots', right: o.right ?? 'closed', ...(o.left ? { left: o.left } : {}) });
  await c.wait(400); c.hx.emit('hx:bot-select', { id: 'iris', from: 'lab' }); await c.wait(700);
};
export const screen = (o: Partial<ScreenOpts>): string => kit.html.screen({ shows: 'live', src: DESKTOP, label: 'iris\'s computer', bot: IRIS, ...o });
export const note = (text: string): string => '<p class="k7-pane__note">' + text + '</p>';
/** a form Dialog in the shell's own modal host, as Settings is, as wide as a form Dialog so it stands centred */
export function showDialog(c: AppCtx, html: string): void {
  const d = document.createElement('dialog'); d.className = 'hx-dialog'; d.setAttribute('aria-label', 'boopis'); d.style.width = 'var(--dialog-form)'; d.style.height = 'fit-content';
  d.append(node(html)); c.$('#hx-app').append(d); d.showModal();
}
/** a Menu opened against an anchor, held open: the layer refuses one while the page is still settling, so it is asked again until it stands (a state draws the same every time) */
export async function menuAt(c: AppCtx, anchor: HTMLElement, o: Parameters<typeof kit.openMenu>[1]): Promise<void> {
  for (let i = 0; i < 8; i++) {
    const m = kit.openMenu(anchor, o);
    await c.wait(300);
    if (m?.isConnected) return;
  }
}
