import { kit } from '@boopis/ui';
import type { ProposeProgress } from '../../data';
import { KEYS, readJSON, writeJSON } from '../../core/settings';
import examples from './examples.json';
import type { Kind } from './place';

export type BotsStep = 'greet' | 'what' | 'goals' | 'place' | 'name' | 'team' | 'built' | 'reach';
type Look = { id: string; color: string; shape: string };
const LOOKS: Readonly<Record<string, { color: string; shape: string }>> = examples.looks;
const look = (id: string): Look => ({ id, ...(LOOKS[id] ?? { color: '', shape: 'circle' }) });
export const EXAMPLES: ReadonlyArray<Look & { job: string }> = examples.examples.map((e) => ({ ...look(e.id), job: e.job }));
export const GOALS: ReadonlyArray<{ label: string; icon: string; bot: Look | null }> = examples.goals.map((g) => ({ label: g.label, icon: g.icon, bot: g.bot ? look(g.bot) : null }));
export const botsClock = { now: (): Date => new Date(), hold: false };

export interface State {
  step: BotsStep; you: string; goals: string[]; name: string | null; plan: string | null; error: string;
  places: ReadonlyArray<{ id: string; label: string; hint: string; recommended?: boolean; state?: string }>; names: { full: string | null; login: string | null };
  built: string;
  made: string[];
  building: boolean;
  kind: Kind | null;
  asking: number; proposing: ProposeProgress | null;
  back: boolean;
  later: boolean;
  resume: 'asked' | 'later' | null;
  past: Past[];
  naming: boolean;
  buildAt: number;
  removing: boolean;
  unfinished: string[];
  changing: boolean;
  placeId: string | null;
  waitPlace: string | null;
  seen: number;
  note: string;
  conn: { state: 'idle' | 'busy' | 'waiting' | 'added' | 'signin' | 'broken' | 'failed' | 'testing' | 'signing'; why: string };
}
export interface Past {
  step: BotsStep; you: string; lines: string[]; ask?: string; receipt?: string; plan?: boolean;
  sys?: string; t?: string;
  connector?: { id: string; name: string; why: string; bots?: string[] };
  note?: string;
  hash?: string;
  seen?: number;
}
export const S: State = { step: 'greet', you: '', goals: [], name: null, plan: null, error: '', places: [], names: { full: null, login: null }, built: '', made: [], building: false, kind: null, asking: 0, proposing: null, back: false, later: false, resume: null, past: [], naming: false, removing: false, buildAt: 0, unfinished: [], changing: false, placeId: null, waitPlace: null, seen: 0, note: '', conn: { state: 'idle', why: '' } };

export const since = (at: number): string => { const s = Math.max(0, Math.floor((Date.now() - at) / 1000)); return String(Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0'); };
export const hhmm = (d: Date): string => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
export const say = (t: string): string => kit.html.bubble({ kind: 'agent', text: t });
export const you = (t: string): string => (t ? kit.html.bubble({ kind: 'user', text: t }) : '');
export const words = (list: readonly string[]): string => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + (list[list.length - 1] ?? ''));
export const BOOPIS = { id: 'boopis', name: 'boopis', state: 'working', attention: null } as never;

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
export function savedBeside(): { placeId: string | null; waitPlace: string | null; seen: number; conn: State['conn'] } {
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? {}, s = (k: string): string | null => (typeof o[k] === 'string' ? o[k] as string : null), c = s('conn');
  return { placeId: s('placeId'), waitPlace: s('waitPlace'), seen: typeof o['seen'] === 'number' ? o['seen'] : 0, conn: { state: c === 'added' || c === 'signin' || c === 'broken' || c === 'failed' ? c : 'idle', why: s('connWhy') ?? '' } };
}
export const undoable = new Set<string>();
export interface Said { lines: string[]; ask: string; plan: boolean; hash?: string; sys: string; note: string; connector: Past['connector'] | null; say(t: string): string }
export const said = (): Said => { const c: Said = { lines: [], ask: '', plan: false, sys: '', note: '', connector: null, say: (t) => { c.lines.push(t); return say(t); } }; return c; };

export const firstRunPlan = (hash: string): boolean => S.past.some((p) => p.hash === hash) || savedPast().some((p) => p.hash === hash);
export const botsAsking = (): string | null => (S.step === 'name' ? (S.naming ? 'Your name' : 'Your name, or ask something else') : S.step === 'team' && S.changing ? 'What should change in the team?' : null);
