import type { ModelChoice } from './types';

export interface Mention { start: number; end: number; text: string; choice: ModelChoice }

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const mentionName = (c: ModelChoice, called: (model: string) => string): string => called(c.model) || c.model;

export function findMentions(text: string, choices: readonly ModelChoice[], called: (model: string) => string): Mention[] {
  const names = choices.map((c) => ({ c, name: mentionName(c, called) })).filter((n) => n.name).sort((a, b) => b.name.length - a.name.length);
  const out: Mention[] = [];
  const re = /(^|[\s([{])@/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const at = m.index + m[1]!.length, rest = text.slice(at + 1);
    for (const n of names) {
      if (!new RegExp('^' + escape(n.name) + '(?=$|[\\s.,;:!?)\\]}])', 'i').test(rest)) continue;
      out.push({ start: at, end: at + 1 + n.name.length, text: text.slice(at, at + 1 + n.name.length), choice: n.c });
      re.lastIndex = at + 1 + n.name.length;
      break;
    }
  }
  return out;
}

export type MentionRoute =
  | { kind: 'none' }
  | { kind: 'one'; choice: ModelChoice }
  | { kind: 'many'; choices: ModelChoice[] };

export function routeMentions(text: string, choices: readonly ModelChoice[], called: (model: string) => string): MentionRoute {
  const seen = new Map<string, ModelChoice>();
  for (const m of findMentions(text, choices, called)) if (!seen.has(m.choice.value)) seen.set(m.choice.value, m.choice);
  const all = [...seen.values()];
  const [only] = all;
  return all.length === 0 || !only ? { kind: 'none' } : all.length === 1 ? { kind: 'one', choice: only } : { kind: 'many', choices: all };
}

export function mentionQuery(before: string): { at: number; query: string } | null {
  const m = /(^|[\s([{])@([^\s@]*)$/.exec(before);
  if (!m) return null;
  const query = m[2] ?? '';
  if (query && !/^[a-z][a-z0-9.-]*$/i.test(query)) return null;
  return { at: m.index + (m[1] ?? '').length, query };
}

export function bestMention(query: string, choices: readonly ModelChoice[], called: (model: string) => string): ModelChoice | null {
  const q = query.toLowerCase();
  if (!q) return null;
  for (const c of choices) {
    const name = mentionName(c, called).toLowerCase();
    if (name.startsWith(q) || name.split(/[\s/]+/).some((w) => w.startsWith(q)) || c.model.toLowerCase().startsWith(q)) return c;
  }
  return null;
}
