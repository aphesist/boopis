/* Settings › General › A computer of yours, its row (stories v7/bots-computer-setup 7e, v7/bots-computer 2a to 2j): who it is and whether it is awake, with
   the Awake switch that wakes it; "Waking…" while the host waits for it. A line no story draws is not written here. */
import type { RowOpts } from '@boopis/ui';
import type { Place } from '../../data/places';
import { esc, switchHTML } from './rows';

export interface Waking { on: ReadonlySet<string>; failed: ReadonlySet<string> }

/** a computer paired a minute ago or less says so (7e) */
const JUST_MS = 60_000;
const justNow = (p: Place, now = Date.now()): boolean => { const t = p.pairedAt ? Date.parse(p.pairedAt) : NaN; return Number.isFinite(t) && now - t >= 0 && now - t < JUST_MS; };

/** the state in the story's words: Awake, Asleep, Off, Waking…, Couldn't wake it */
function powerWord(p: Place, w: Waking): string {
  if (w.on.has(p.id)) return 'Waking…';
  if (w.failed.has(p.id) && !p.awake) return 'Couldn\'t wake it';
  return p.power === 'awake' ? 'Awake' : p.power === 'asleep' ? 'Asleep' : p.power === 'off' ? 'Off' : '';
}

/** its row: "kai · Asleep", the Awake switch on only while it is awake; pressing it on wakes it. Where this computer cannot wake it, the switch is off and cannot be pressed */
export function awakeRow(p: Place, w: Waking): RowOpts {
  const word = powerWord(p, w), who = justNow(p) ? 'Paired just now' : p.user ?? '';
  const sub = [who, word].filter(Boolean).join(' · ');
  if (!p.power) return { label: p.label, ...(sub ? { sub } : {}) };
  const locked = p.awake === true || !p.canWake || w.on.has(p.id);
  return { label: p.label, ...(sub ? { sub } : {}), control: switchHTML('computer-awake', 'Awake', p.awake === true || w.on.has(p.id), locked).replace('<button', '<button data-server="' + esc(p.id) + '"') };
}

/** the line under the rows when a wake did not work (2j) */
export function wakeNote(p: Place, w: Waking): string {
  return w.failed.has(p.id) && !w.on.has(p.id) && !p.awake ? '<p class="k7-pane__note">Turn the ' + esc(p.label) + ' on by hand, then try again.</p>' : '';
}
