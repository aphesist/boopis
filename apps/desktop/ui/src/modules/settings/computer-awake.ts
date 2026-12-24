import type { RowOpts } from '@boopis/ui';
import type { Place } from '../../data/places';
import { esc, switchHTML } from './rows';

export interface Waking { on: ReadonlySet<string>; failed: ReadonlySet<string> }

const JUST_MS = 60_000;
const justNow = (p: Place, now = Date.now()): boolean => { const t = p.pairedAt ? Date.parse(p.pairedAt) : NaN; return Number.isFinite(t) && now - t >= 0 && now - t < JUST_MS; };

function powerWord(p: Place, w: Waking): string {
  if (w.on.has(p.id)) return 'Waking…';
  if (w.failed.has(p.id) && !p.awake) return 'Couldn\'t wake it';
  return p.power === 'awake' ? 'Awake' : p.power === 'asleep' ? 'Asleep' : p.power === 'off' ? 'Off' : '';
}

export function awakeRow(p: Place, w: Waking): RowOpts {
  const word = powerWord(p, w), who = justNow(p) ? 'Paired just now' : p.user ?? '';
  const sub = [who, word].filter(Boolean).join(' · ');
  if (!p.power) return { label: p.label, ...(sub ? { sub } : {}) };
  const locked = p.awake === true || !p.canWake || w.on.has(p.id);
  return { label: p.label, ...(sub ? { sub } : {}), control: switchHTML('computer-awake', 'Awake', p.awake === true || w.on.has(p.id), locked).replace('<button', '<button data-server="' + esc(p.id) + '"') };
}

export function wakeNote(p: Place, w: Waking): string {
  return w.failed.has(p.id) && !w.on.has(p.id) && !p.awake ? '<p class="k7-pane__note">Turn the ' + esc(p.label) + ' on by hand, then try again.</p>' : '';
}
