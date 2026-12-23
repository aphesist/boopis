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

export interface State {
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
  /** when the build now running began (this window's clock), for the time its line shows; 0 when none runs */ buildAt: number;
  /** Just you and me after a failed build: what it made is being taken back */ removing: boolean;
  /** the bots a failed build half-made, by name: off the sidebar while its card is on screen */ unfinished: string[];
  /** Change it was pressed on the plan: what the person sends next is the change, and the boopis bot proposes again */ changing: boolean;
  /** the place picked at "where bots work", by the host's id (null: Later, or none picked) */ placeId: string | null;
  /** the place the bots just made wait for (they work on this computer meanwhile); its waiting list emptied, the thread says they moved */ waitPlace: string | null;
  /** how many of the chat's own messages were there as the exchange now asked was drawn: it stands after them when the chat is opened again */ seen: number;
  /** a quiet line the app says under the exchange asked now (the bots moved): kept with it once it is answered */ note: string;
  /** the store row's add: `busy` while its cards are out, `waiting` for its bots to be made, `added` (`signin`: its sign-in put off;
      `broken`: it did not connect, `why`; `testing`, `signing` while asked again), or why it was not (`failed`) */ conn: { state: 'idle' | 'busy' | 'waiting' | 'added' | 'signin' | 'broken' | 'failed' | 'testing' | 'signing'; why: string };
}
/** an exchange that has been answered, as the thread keeps it (and the record, so the app opened again shows the thread as it stood): your
    answer that began it, the bot's lines, the card's question with the answer given, the receipt line of a build */
export interface Past {
  step: BotsStep; you: string; lines: string[]; ask?: string; receipt?: string; /** the card was a team plan's (the boopis mark leads it) */ plan?: boolean;
  /** the build's receipt line ("Built at 13:55: …") with its Undo */ sys?: string; /** the time at the thread's head (the greeting's) */ t?: string;
  /** the connector the team exchange offered, still offered, for the bots it names */ connector?: { id: string; name: string; why: string; bots?: string[] };
  /** a quiet line the app said under it ("kai moved to its container.") */ note?: string;
  /** the plan its card was, by hash: a plan answered here is never offered again elsewhere (bots/held.ts) */ hash?: string;
  /** how many of the chat's own messages came before it: opened again, it stands after them */ seen?: number;
}
export const S: State = { step: 'greet', you: '', goals: [], name: null, plan: null, error: '', places: [], names: { full: null, login: null }, built: '', made: [], building: false, kind: null, asking: 0, proposing: null, back: false, later: false, resume: null, past: [], naming: false, removing: false, buildAt: 0, unfinished: [], changing: false, placeId: null, waitPlace: null, seen: 0, note: '', conn: { state: 'idle', why: '' } };

/** how long since `at`, as m:ss */
export const since = (at: number): string => { const s = Math.max(0, Math.floor((Date.now() - at) / 1000)); return String(Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0'); };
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
export function savePast(): void { writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? {}), said: S.past, placeId: S.placeId, waitPlace: S.waitPlace, seen: S.seen, conn: ['busy', 'waiting', 'testing', 'signing'].includes(S.conn.state) ? 'idle' : S.conn.state, connWhy: S.conn.why }); }
export function firstAt(said: number, fresh: boolean): number {
  const past = S.past.length ? S.past : savedPast();
  if (past.length) return past[0]?.seen ?? 0;
  if (fresh) S.seen = said;
  return S.seen;
}
export function moveDown(by: number): void { S.seen += by; S.past = S.past.map((p) => ({ ...p, seen: (p.seen ?? 0) + by })); savePast(); }
/** what the record kept beside the thread: the place picked, the place bots wait for, the messages before the exchange asked now */
export function savedBeside(): { placeId: string | null; waitPlace: string | null; seen: number; conn: State['conn'] } {
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? {}, s = (k: string): string | null => (typeof o[k] === 'string' ? o[k] as string : null), c = s('conn');
  return { placeId: s('placeId'), waitPlace: s('waitPlace'), seen: typeof o['seen'] === 'number' ? o['seen'] : 0, conn: { state: c === 'added' || c === 'signin' || c === 'broken' || c === 'failed' ? c : 'idle', why: s('connWhy') ?? '' } };
}
/** the build receipts whose Undo the host still offers (their plan applied, no way back asked yet), as the chat last read them */
export const undoable = new Set<string>();
/** what an exchange says, collected as it is drawn: what the thread keeps of it once it is answered */
export interface Said { lines: string[]; ask: string; plan: boolean; hash?: string; sys: string; note: string; connector: Past['connector'] | null; /** the bot's line, kept */ say(t: string): string }
export const said = (): Said => { const c: Said = { lines: [], ask: '', plan: false, sys: '', note: '', connector: null, say: (t) => { c.lines.push(t); return say(t); } }; return c; };

/** a plan whose card the first run's thread answered: the thread shows it, so the held plans do not offer it again (bots/held.ts) */
export const firstRunPlan = (hash: string): boolean => S.past.some((p) => p.hash === hash) || savedPast().some((p) => p.hash === hash);
/** what the boopis bot's composer asks while the part waits for typed words (the name, a change to the plan); null: its own words */
export const botsAsking = (): string | null => (S.step === 'name' ? (S.naming ? 'Your name' : 'Your name, or ask something else') : S.step === 'team' && S.changing ? 'What should change in the team?' : null);
