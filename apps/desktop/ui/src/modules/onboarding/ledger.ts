import { KEYS, readJSON, writeJSON } from '../../core/settings';
import { emit } from '../../core/bus';
import { data } from '../../data';

export type SessionsPart = 'careful' | 'ready' | 'done' | 'skipped';
export type BotsPart = 'todo' | 'later' | 'done';
export interface Ledger { sessions: SessionsPart; bots: BotsPart }
const SESSIONS: readonly SessionsPart[] = ['careful', 'ready', 'done', 'skipped'];
const BOTS: readonly BotsPart[] = ['todo', 'later', 'done'];

export const VERSION = 4;
export function olderRecord(): boolean {
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding), v = o?.['version'];
  return o !== null && !(typeof v === 'number' && v >= VERSION);
}
export function stampRecord(): void { writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? {}), version: VERSION }); }

function host(): ReturnType<typeof data>['onboarding'] {
  try { return data().onboarding; } catch { return undefined; }
}
let replay: (Ledger & { met: boolean; step: string | null; answers: Answers; beat: number }) | null = null;
export function beginReplay(): void { if (!replay) replay = { ...ledger(), met: metBoopis(), step: savedStep(), answers: savedAnswers(), beat: 0 }; }
export function ledger(): Ledger {
  if (replay) return { sessions: replay.sessions, bots: replay.bots };
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding);
  const s = o?.['sessions'], b = host()?.part?.get() ?? o?.['bots'];
  return { sessions: SESSIONS.includes(s as SessionsPart) ? (s as SessionsPart) : 'done', bots: BOTS.includes(b as BotsPart) ? (b as BotsPart) : 'done' };
}
export function writeLedger(patch: Partial<Ledger>): void {
  if (replay) {
    Object.assign(replay, patch);
    if ((replay.sessions === 'done' || replay.sessions === 'skipped') && replay.bots === 'done') replay = null;
    emit('hx:onboarding', ledger()); return;
  }
  if (patch.bots) void host()?.answer('bots', patch.bots).catch(() => undefined);
  const now = ledger(), o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? {};
  writeJSON(KEYS.onboarding, { version: VERSION, ...o, sessions: patch.sessions ?? now.sessions, bots: patch.bots ?? now.bots });
  emit('hx:onboarding', ledger());
}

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
let startedNow = false;
export const partsStartedNow = (): boolean => startedNow;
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

export function metBoopis(): boolean { if (replay) return replay.met; return readJSON<Record<string, unknown>>(KEYS.onboarding)?.['met'] === true; }
export function meetBoopis(): void {
  if (metBoopis()) return;
  if (replay) { replay.met = true; return; }
  writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION }), met: true });
}
export function forgetBoopis(): void {
  if (replay) replay.met = false; else if (metBoopis()) writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION }), met: false });
}

export interface Answers { model?: string; goals?: string[]; name?: string | null; plan?: string | null; planHash?: string | null; you?: string }
export function savedStep(): string | null { if (replay) return replay.step; const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['step']; return typeof v === 'string' ? v : null; }
export function savedAnswers(): Answers { if (replay) return replay.answers; const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['answers']; return v && typeof v === 'object' ? (v as Answers) : {}; }
export function saveStep(step: string | null, answers: Answers = {}): void {
  if (replay) { replay.step = step; replay.answers = { ...replay.answers, ...answers }; return; }
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION };
  writeJSON(KEYS.onboarding, { ...o, step, answers: { ...savedAnswers(), ...answers } });
}
export const saveAnswers = (a: Answers): void => { saveStep(savedStep(), a); };

export function knownGuided(): boolean { const g = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['guided']; return typeof g === 'boolean' ? g : true; }
export function rememberGuided(on: boolean): void {
  if (knownGuided() === on) return;
  const o = readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION };
  writeJSON(KEYS.onboarding, { ...o, guided: on });
}
export function savedBeat(): number { if (replay) return replay.beat; const v = readJSON<Record<string, unknown>>(KEYS.onboarding)?.['beat']; return typeof v === 'number' && v >= 0 ? v : 0; }
export function saveBeat(n: number): void {
  if (replay) { replay.beat = n; return; }
  writeJSON(KEYS.onboarding, { ...(readJSON<Record<string, unknown>>(KEYS.onboarding) ?? { version: VERSION }), beat: n });
}
