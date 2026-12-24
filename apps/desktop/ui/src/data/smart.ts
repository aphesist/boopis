import { isHeavy } from './frontier';

export interface SmartInput {
  text: string;
  attachments?: number;
  failures?: number;
}
export type SmartLevel = 0 | 1 | 2;
export interface SmartPick { level: SmartLevel; reason: string }

export const LONG_CHARS = 1500;
export const MEDIUM_CHARS = 400;
export const CODE_LINES = 40;
export const MANY_ATTACHMENTS = 4;

const DESIGN = /\b(design|architect(?:ure)?|re-?design|migrat(?:e|ion)|system design|data model|schema design|from scratch)\b/i;
const DEBUG = /\b(debug|diagnos(?:e|is)|root cause|why (?:does|is|did|are|do)|flaky|race condition|deadlock|stack ?trace|regression|intermittent|investigate|not working|crash(?:es|ing)?)\b/i;
const REFACTOR = /\b(refactor|re-?write|restructure|re-?organi[sz]e|rename (?:across|everywhere|all)|split (?:up|into)|extract (?:a |the )?(?:module|class|service)|clean ?up)\b/i;
const DIFF = /^(diff --git |@@ .* @@|\+\+\+ |--- [ab]\/)/m;
const MENTION = /@(?:file|folder):/;

export function codeLines(text: string): number {
  let n = 0, inside = false;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) { inside = !inside; continue; }
    if (inside) n++;
  }
  return n;
}

export function smartLevel(i: SmartInput): SmartPick {
  const text = i.text ?? '';
  const files = (i.attachments ?? 0) + (text.match(/@(?:file|folder):/g)?.length ?? 0);
  const failures = i.failures ?? 0;
  if (DESIGN.test(text)) return { level: 2, reason: 'design work' };
  if (text.length > LONG_CHARS) return { level: 2, reason: 'a long request' };
  if (codeLines(text) > CODE_LINES) return { level: 2, reason: 'a lot of code' };
  if (files >= MANY_ATTACHMENTS) return { level: 2, reason: 'many attachments' };
  if (failures >= 2) return { level: 2, reason: 'it failed twice already' };
  if (DEBUG.test(text)) return { level: 1, reason: 'debugging' };
  if (REFACTOR.test(text)) return { level: 1, reason: 'refactoring' };
  if (DIFF.test(text) || text.includes('```')) return { level: 1, reason: 'code in the message' };
  if (text.length > MEDIUM_CHARS) return { level: 1, reason: 'a longer request' };
  if (files >= 1 || MENTION.test(text)) return { level: 1, reason: 'an attachment' };
  if (failures >= 1) return { level: 1, reason: 'the last turn failed' };
  return { level: 0, reason: 'a short, plain request' };
}

export function tierFor(level: SmartLevel, tiers: number): number {
  if (tiers <= 1) return 0;
  return Math.min(tiers - 1, Math.floor((level * (tiers - 1)) / 2));
}

export function automaticTiers<T>(tiers: readonly T[], of: (t: T) => { provider: string; model: string }): T[] {
  return tiers.filter((t) => { const m = of(t); return !isHeavy(m.provider, m.model); });
}

export function smartPick(i: SmartInput, tiers: number): { index: number; level: SmartLevel; reason: string } | null {
  if (tiers < 1) return null;
  const p = smartLevel(i);
  return { index: tierFor(p.level, tiers), ...p };
}

export const recentFailures = (turns: readonly boolean[]): number => turns.slice(-3).filter(Boolean).length;
