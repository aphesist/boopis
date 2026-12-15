/* Where the boopis bot's chat is in the first run's part (d) (bots.ts draws it, team-step.ts its team and build), and the few words and
   looks its exchanges share. */
import { kit } from '@boopis/ui';
import type { ProposeProgress } from '../../data';
import { KEYS, readJSON, writeJSON } from '../../core/settings';
import examples from './examples.json';
import type { Kind } from './place';

/** where the conversation is: the exchange now asked; the ones answered before it stay in the thread above it (`S.past`) */
export type BotsStep = 'greet' | 'what' | 'goals' | 'place' | 'name' | 'team' | 'built' | 'reach';
/** the examples the bot shows of what a bot is (O-B02, as drawn), and the bot each goal gets (O-B03) */
type Look = { id: string; color: string; shape: string };
const LOOKS: Readonly<Record<string, { color: string; shape: string }>> = examples.looks;
const look = (id: string): Look => ({ id, ...(LOOKS[id] ?? { color: '', shape: 'circle' }) });
export const EXAMPLES: ReadonlyArray<Look & { job: string }> = examples.examples.map((e) => ({ ...look(e.id), job: e.job }));
export const GOALS: ReadonlyArray<{ label: string; icon: string; bot: Look | null }> = examples.goals.map((g) => ({ label: g.label, icon: g.icon, bot: g.bot ? look(g.bot) : null }));
/** the clock the exchange's time is read from (the lab sets the board's) */
export const botsClock = { now: (): Date => new Date(), /** the lab holds the step the board draws */ hold: false };

interface State {
  step: BotsStep; you: string; goals: string[]; name: string | null; plan: string | null; error: string;
  places: ReadonlyArray<{ id: string; label: string; hint: string; recommended?: boolean; state?: string }>; names: { full: string | null; login: string | null };
  built: string;
  /** the bots the build made, by the names the host gave them (O-B08 names them) */ made: string[];
  /** the team is being made: the hold's plan is applying (O-M4) */ building: boolean;
  /** which place's setup is open in the place card (8e to 8g) */ kind: Kind | null;
  /** the boopis bot is putting the team together (the host's propose-progress-event), and what it last said it does */ asking: number; proposing: ProposeProgress | null;
  /** O-X04: back after Later, the oo mark waits at the head before it becomes the bot */ back: boolean;
  /** Later was pressed at the greeting just now: the greeting stays, its card is answered, and one line follows it */ later: boolean;
  /** O-X01: the part stopped mid-way in an earlier launch; `asked` asks to pick up, `later` is Finish later's one line */ resume: 'asked' | 'later' | null;
  /** the exchanges answered so far, oldest first: the thread keeps them, each with its card in its answered form */ past: Past[];
  /** "Something else" was picked for the name: what the person sends next from the composer is the name */ naming: boolean;
  /** the place picked at "where bots work", by the host's id (null: Later, or none picked): the team waits until it is ready */ placeId: string | null;
}
/** an exchange that has been answered, as the thread keeps it (and the record, so the app opened again shows the thread as it stood): your
    answer that began it, the bot's lines, the card's question with the answer given, the receipt line of a build */
export interface Past {
  step: BotsStep; you: string; lines: string[]; ask?: string; receipt?: string; /** the card was a team plan's (the boopis mark leads it) */ plan?: boolean;
  /** the build's receipt line ("Built at 13:55: …") with its Undo */ sys?: string; /** the time at the thread's head (the greeting's) */ t?: string;
  /** the connector the team exchange offered, still offered */ connector?: { id: string; name: string; why: string };
}
export const S: State = { step: 'greet', you: '', goals: [], name: null, plan: null, error: '', places: [], names: { full: null, login: null }, built: '', made: [], building: false, kind: null, asking: 0, proposing: null, back: false, later: false, resume: null, past: [], naming: false, placeId: null };

export const hhmm = (d: Date): string => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
export const say = (t: string): string => kit.html.bubble({ kind: 'agent', text: t });
export const you = (t: string): string => (t ? kit.html.bubble({ kind: 'user', text: t }) : '');
export const words = (list: readonly string[]): string => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + (list[list.length - 1] ?? ''));
/** the boopis bot at work, as a status line or a bar's lead draws it */
export const BOOPIS = { id: 'boopis', name: 'boopis', state: 'working', attention: null } as never;

/** the thread's answered exchanges as the record keeps them (the onboarding record's `said`) */
export function savedPast(): Past[] {
  const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['said'];
  return Array.isArray(v) ? v.filter((x): x is Past => !!x && typeof x === 'object' && typeof (x as Past).step === 'string' && Array.isArray((x as Past).lines)) : [];
}
export function savePast(): void { writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? {}), said: S.past, placeId: S.placeId }); }
export function savedPlace(): string | null { const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['placeId']; return typeof v === 'string' ? v : null; }
/** what an exchange says, collected as it is drawn: what the thread keeps of it once it is answered */
export interface Said { lines: string[]; ask: string; plan: boolean; sys: string; connector: Past['connector'] | null; /** the bot's line, kept */ say(t: string): string }
export const said = (): Said => { const c: Said = { lines: [], ask: '', plan: false, sys: '', connector: null, say: (t) => { c.lines.push(t); return say(t); } }; return c; };
