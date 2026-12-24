/* The first run's ledger (board O01, "The ledger": written as answers are given, only for resume, skip and returning users). The host
   keeps setup's own steps (it recomputes them from reality); this keeps what the app's parts need to know: whether the Sessions part
   and the Bots part are still to come, put off or done. It lives in the app's settings on this computer (core/settings.ts); where the
   host keeps the bot part (`DataProvider.onboarding`, ADR-0066), the host's word on it wins and each change is passed to it. */
import { KEYS, readJSON, writeJSON } from '../../core/settings';
import { emit } from '../../core/bus';
import { data } from '../../data';

/** the Sessions part (boards O-S01 to O-S04): `careful` asks how careful sessions should be, `ready` says "You're set"; `done` and
    `skipped` ask nothing */
export type SessionsPart = 'careful' | 'ready' | 'done' | 'skipped';
/** the Bots part (boards O-H01, O-B01 to O-B10): `todo` until the hand-off, `later` when put off (the Bots tab's first open starts it,
    O-X04), `done` */
export type BotsPart = 'todo' | 'later' | 'done';
export interface Ledger { sessions: SessionsPart; bots: BotsPart }
const SESSIONS: readonly SessionsPart[] = ['careful', 'ready', 'done', 'skipped'];
const BOTS: readonly BotsPart[] = ['todo', 'later', 'done'];

/** The record's version: 3 until O-X03, 4 from it. A record older than this is an upgrade's, and the upgrade page (O-X03) shows for it once;
    stamping the record ends that (`stampRecord`, as the page opens), and a record this build starts is born stamped. */
export const VERSION = 4;
export function olderRecord(): boolean {
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding), v = o?.['version'];
  return o !== null && !(typeof v === 'number' && v >= VERSION);
}
export function stampRecord(): void { writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? {}), version: VERSION }); }

/** the host's source of the bot part, where there is one (none before a provider is set: the lab, a test) */
function host(): ReturnType<typeof data>['onboarding'] {
  try { return data().onboarding; } catch { return undefined; }
}
/* A replay (again.ts, ADR-0073) is played from a copy held for this launch only: the record a relaunch reads stays finished, and a quit in
   the middle of it opens the normal app. Its part, met, step and answers live here; the host is not told of its part either */
let replay: (Ledger & { met: boolean; step: string | null; answers: Answers; beat: number }) | null = null;
/** the first run played again from here on, in this launch only (again.ts); a replay already playing goes on */
export function beginReplay(): void { if (!replay) replay = { ...ledger(), met: metBoopis(), step: savedStep(), answers: savedAnswers(), beat: 0 }; }
/** no ledger is a computer set up before the first run had parts in the app: nothing is asked */
export function ledger(): Ledger {
  if (replay) return { sessions: replay.sessions, bots: replay.bots };
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding);
  const s = o?.['sessions'], b = host()?.part?.get() ?? o?.['bots'];
  return { sessions: SESSIONS.includes(s as SessionsPart) ? (s as SessionsPart) : 'done', bots: BOTS.includes(b as BotsPart) ? (b as BotsPart) : 'done' };
}
export function writeLedger(patch: Partial<Ledger>): void {
  if (replay) {
    Object.assign(replay, patch);
    if ((replay.sessions === 'done' || replay.sessions === 'skipped') && replay.bots === 'done') replay = null;   /* played through: the record as it was */
    emit('hx:onboarding', ledger()); return;
  }
  if (patch.bots) void host()?.answer('bots', patch.bots).catch(() => undefined);   /* the host's part changes at once (its watch) */
  const now = ledger(), o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? {};
  writeJSON(KEYS.onboarding, { version: VERSION, ...o, sessions: patch.sessions ?? now.sessions, bots: patch.bots ?? now.bots });
  emit('hx:onboarding', ledger());
}

/* Where setup itself stands for this computer (QA on 0.1.10, G1 and G5: a skip did nothing and every launch came back to the screen
   that failed; a relaunch began at the welcome again). `started`: the person pressed Let's start, so a relaunch resumes at the step the
   host is on; `skipped`: setup was skipped and the app opens straight away (Settings › General › Getting started runs it again);
   `refused`: the ways the engine refused here, never offered again on this computer. The host keeps the steps themselves. */
export type SetupMark = 'none' | 'started' | 'skipped';
export function setupMark(): SetupMark {
  const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['setup'];
  return v === 'started' || v === 'skipped' ? v : 'none';
}
export function markSetup(mark: SetupMark): void {
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION };
  writeJSON(KEYS.onboarding, { ...o, setup: mark });
}
export function refusedWays(): string[] {
  const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['refused'];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
export function refuseWay(way: string): void {
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION };
  writeJSON(KEYS.onboarding, { ...o, refused: [...new Set([...refusedWays(), way])] });
}
/** the parts started in this launch: a part still open from an earlier launch asks first whether to pick up (O-X01) */
let startedNow = false;
export const partsStartedNow = (): boolean => startedNow;
/** setup has just run on a new computer: the Sessions part comes next (or not, when setup was skipped) and the Bots part after it */
export function startParts(skipped: boolean): void {
  startedNow = true;
  const o = replay ? null : readJSON<Record<string, unknown>>(KEYS.onboarding), sessionsDone = o?.['sessions'] === 'done', botsDone = !replay && (host()?.part?.get() ?? o?.['bots']) === 'done';
  if (!sessionsDone) saveBeat(0);
  writeLedger({ sessions: sessionsDone ? 'done' : skipped ? 'skipped' : 'careful', bots: botsDone ? 'done' : skipped ? 'later' : 'todo' });
}
export function putOffParts(): void {
  if (replay) { replay = null; emit('hx:onboarding', ledger()); return; }
  const now = ledger();
  writeLedger({ sessions: now.sessions === 'done' ? 'done' : 'skipped', bots: now.bots === 'done' ? 'done' : 'later' });
}

/* The boopis bot has been met: the oo mark became it in front of the person, at the hand-off (O-H01) or on the Bots tab's first open
   (O-X04). Until then its chat holds nothing it said (owner, 15 December: "a bunch of already sent messages" before the hand-off) */
export function metBoopis(): boolean { if (replay) return replay.met; return readJSON<Record<string, unknown>>(KEYS.onboarding)?.['met'] === true; }
export function meetBoopis(): void {
  if (metBoopis()) return;
  if (replay) { replay.met = true; return; }
  writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION }), met: true });
}
/** the first run is played again (ADR-0073): the boopis bot is met again at its hand-off */
export function forgetBoopis(): void {
  if (replay) replay.met = false; else if (metBoopis()) writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION }), met: false });
}

/* Resume (O-X01): where the boopis bot's part stopped and the answers given so far, written as each is given (the spec's `step` and
   `answers`), so Pick up goes on from there; the model setup connected, for the setup page's receipt */
export interface Answers { model?: string; goals?: string[]; name?: string | null; plan?: string | null; /** the plan that was built, by its hash: the receipt reads its title from the host as it is now */ planHash?: string | null; you?: string }
export function savedStep(): string | null { if (replay) return replay.step; const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['step']; return typeof v === 'string' ? v : null; }
export function savedAnswers(): Answers { if (replay) return replay.answers; const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['answers']; return v && typeof v === 'object' ? (v as Answers) : {}; }
export function saveStep(step: string | null, answers: Answers = {}): void {
  if (replay) { replay.step = step; replay.answers = { ...replay.answers, ...answers }; return; }
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION };
  writeJSON(KEYS.onboarding, { ...o, step, answers: { ...savedAnswers(), ...answers } });
}
export const saveAnswers = (a: Answers): void => { saveStep(savedStep(), a); };

/* whether the boopis bot's own part follows setup (`DataProvider.onboarding`, from the host's `onboarding-v1` once it carries it): known
   only once a provider is up, which is after setup, so the last provider's answer is kept for the next first run's hello (owner test 1,
   finding 6: the lede promises the bots' part only where it exists) */
export function knownGuided(): boolean { const g = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['guided']; return typeof g === 'boolean' ? g : true; }   /* unknown (a first launch): the installer's plugin carries the part (O-P01's line) */
export function rememberGuided(on: boolean): void {
  if (knownGuided() === on) return;
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION };
  writeJSON(KEYS.onboarding, { ...o, guided: on });
}
/** how far the walk through Sessions went (a beat of onboarding/tour.ts, their count once it is over): Pick up goes on from there */
export function savedBeat(): number { if (replay) return replay.beat; const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['beat']; return typeof v === 'number' && v >= 0 ? v : 0; }
export function saveBeat(n: number): void {
  if (replay) { replay.beat = n; return; }
  writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION }), beat: n });
}
