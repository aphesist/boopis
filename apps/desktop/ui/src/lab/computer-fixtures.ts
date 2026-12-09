/* The bot's computer, design renders only: the remote screen is a picture of an invented desktop, in its own colours (a screen does not
   follow the theme); the frame round it is tokens alone, since the kit has no picture part yet. */
import type { BotLike } from '@boopis/ui';
import { kit } from '@boopis/ui';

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

/** what the frame holds: the live screen, the bot asleep (its face at rest, eyes shut), or the loader while it connects */
export type ScreenShows = { kind: 'live' } | { kind: 'asleep'; bot: BotLike; size: number } | { kind: 'connecting'; bot: BotLike };
/** the frame of a remote screen: the Well's surface (--bg-0 and its hairline), concentric with a Block it stands in (`inBlock`), the
    screen's own 16 by 10 */
export function screenFrame(shows: ScreenShows, o: { inBlock?: boolean; width?: string; fill?: boolean; label?: string } = {}): string {
  const r = o.inBlock ? 'calc(var(--r-block) - var(--pad-block))' : 'var(--r-field)';
  const box = 'position: relative; display: grid; place-items: center; overflow: hidden; border-radius: ' + r + '; background: var(--bg-0); box-shadow: inset 0 0 0 var(--hl) var(--hair);' +
    (o.fill ? ' height: 100%; max-width: 100%;' : ' width: ' + (o.width ?? '100%') + ';') + ' aspect-ratio: 16 / 10; flex: none;';
  const inner = shows.kind === 'live'
    ? '<img alt="" src="' + DESKTOP + '" style="display: block; width: 100%; height: 100%; object-fit: contain; border-radius: inherit;">'
    : shows.kind === 'asleep' ? kit.html.avatar({ bot: { ...shows.bot, state: 'sleeping' }, size: shows.size, state: 'sleeping', still: true })
      : '<div style="display: grid; justify-items: center; gap: var(--sp-3);">' + kit.html.avatar({ bot: { ...shows.bot, state: 'working' }, size: 40, state: 'working', live: true }) +
        kit.html.statusLine({ kind: 'system', phrase: 'Connecting', working: true }) + '</div>';
  return '<div role="img" aria-label="' + (o.label ?? (shows.kind === 'asleep' ? 'Asleep' : shows.kind === 'connecting' ? 'Connecting' : 'The bot\'s screen')) + '" style="' + box + '">' + inner + '</div>';
}
