/* A new bot's interview (the owner, 29 November 2026, after the reference app: "too much going on", "make it create its description
   automatically", yes to the bot asking with choice cards): what is asked and what the answers become, pure, with no DOM.

   Three cards. The first is boopis's own, drawn at once. The second (it narrows the work) and the third (tone, or how often to check in)
   come from one short side call of the bot's own model each (the plugin's `bots.interview`, `next`), checked here again before they are
   drawn; a call that fails, times out (NEXT_MS) or answers out of shape gives the fixed cards. After the last answer, or a message typed
   instead, one more call (`write`) gives the bot's description (8 words at most) and its instructions; a failure gives the template. */

export interface Answer { q: string; a: string }
export interface Card { ask: string; choices: readonly string[]; /** one line the bot says before it (Q2 and Q3) */ ack?: string }
export interface Written { description: string; instructions: string }

export const NEXT_MS = 8000;
export const WRITE_MS = 22000;
export const DESCRIPTION_WORDS = 8;
export const SOMETHING_ELSE = 'Something else';

export const greeting = (name: string): string => 'Hi, I’m ' + name + '. Let’s figure out how I can help.';
export const Q1: Card = { ask: 'What should I help with most?', choices: ['Research and summaries', 'Writing and drafting', 'Code and reviews', 'Email, calendar and errands'] };
export const TONE: Card = { ask: 'What tone should I use?', choices: ['Warm and friendly', 'Professional', 'Casual and witty', 'Short and direct'] };
export const CHECK_IN: Card = { ask: 'When should I check in?', choices: ['Only when done', 'At each step', 'When unsure'] };
/** the second card when the model gives none: what the first answer was, narrowed */
const NARROW: Readonly<Record<string, Card>> = {
  'Research and summaries': { ask: 'What do you research most?', choices: ['Work topics', 'News and trends', 'Papers and reports', 'Products and prices'] },
  'Writing and drafting': { ask: 'What kind of writing do you do most?', choices: ['Blog posts and articles', 'Emails and messages', 'Docs and reports', 'Social posts'] },
  'Code and reviews': { ask: 'What kind of code work?', choices: ['Reviewing pull requests', 'Writing features', 'Fixing bugs', 'Tests and tooling'] }
};
/** the fixed second card: narrowed from a known first answer, else tone */
export function fallbackSecond(first: string): Card { return NARROW[first] ?? TONE; }
/** the fixed third card: check-in when the second was tone, else tone */
export function fallbackThird(second: Card): Card { return second.ask === TONE.ask ? CHECK_IN : TONE; }

const line = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  return t && t.length <= max ? t : null;
};
/** the plugin's `next` answer, checked again: `ok`, one acknowledgement line, a question, 3 or 4 distinct options, no "Something else"
    (the card adds it); null when it is anything else */
export function validNext(raw: unknown): Card | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r['ok'] !== true) return null;
  const ack = line(r['ack'], 120), ask = line(r['ask'], 120), list = r['choices'];
  if (!ack || !ask || !ask.endsWith('?') || !Array.isArray(list) || list.length < 3 || list.length > 4) return null;
  const choices: string[] = [];
  for (const c of list) {
    const t = line(c, 48);
    if (!t || /^(something else|other)\.?$/i.test(t) || choices.some((x) => x.toLowerCase() === t.toLowerCase())) return null;
    choices.push(t);
  }
  return { ack, ask, choices };
}
/** a description of 8 words at most, one line, no closing period */
export function clampDescription(s: string): string {
  const words = s.replace(/\s+/g, ' ').trim().replace(/[.。]+$/, '').split(' ').filter(Boolean);
  return words.slice(0, DESCRIPTION_WORDS).join(' ');
}
/** the plugin's `write` answer, checked again; null when it is anything else */
export function validWritten(raw: unknown): Written | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r['ok'] !== true) return null;
  const d = line(r['description'], 72), ins = typeof r['instructions'] === 'string' ? r['instructions'].trim() : '';
  if (!d || !ins || ins.length > 4000) return null;
  const description = clampDescription(d);
  if (!description || d.replace(/[.。]+$/, '').split(' ').filter(Boolean).length > DESCRIPTION_WORDS) return null;
  return { description, instructions: ins + '\n' };
}

const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** the description and instructions when the model gives none: built from the answers alone, nothing added */
export function template(name: string, answers: readonly Answer[]): Written {
  const [work, ...rest] = answers;
  const what = work ? work.a.replace(/\s+/g, ' ').trim() : '';
  const description = clampDescription(what ? 'Helps with ' + lower(what) : 'Helps with whatever you need');
  const lines = [
    'You are ' + name + ', a helper for one person.',
    what ? 'You help them with ' + lower(what) + '.' : 'Ask them what they need.',
    ...rest.map((x) => cap(x.q.replace(/\?$/, '')) + ': ' + lower(x.a) + '.'),
    'Keep replies short. When you start, say in a line or two what you will do, then ask what to begin with.'
  ];
  return { description, instructions: lines.join('\n') + '\n' };
}
/** the message the bot's first turn answers: the person's answers in their own words (a message typed instead is sent as it is) */
export function kickoff(answers: readonly Answer[]): string {
  return answers.map((x) => x.a.replace(/\s+/g, ' ').trim().replace(/\.+$/, '')).filter(Boolean).join('. ') + '.';
}
/** a promise that rejects after `ms` */
export function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((ok, no) => {
    const t = setTimeout(() => no(new Error('timed out')), ms);
    p.then((v) => { clearTimeout(t); ok(v); }, (e: unknown) => { clearTimeout(t); no(e); });
  });
}
