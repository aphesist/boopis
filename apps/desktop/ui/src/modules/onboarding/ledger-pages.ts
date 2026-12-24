import { kit } from '@boopis/ui';
import type { SetupPageOpts } from '@boopis/ui';
import { data } from '../../data';
import { latestOf } from '../bots/team-card';
import type { Answers } from './ledger';

type Page = Omit<SetupPageOpts, 'windowParts'>;
export const receipts = (lines: readonly string[]): string => '<div class="hx-fr__rcpts">' + kit.html.steps(lines.map((text) => ({ text, state: 'done' as const }))) + '</div>';

const titles = new Map<string, string | null>();
export async function refreshPlanTitle(a: Answers): Promise<boolean> {
  const hash = a.planHash;
  if (!hash) return false;
  const list = await Promise.resolve().then(() => data().teamPlans?.list()).catch(() => undefined);
  if (!list) return false;
  const plan = list.find((p) => p.hash === latestOf(hash, list)), undone = !!plan && list.some((p) => p.undoes === plan.hash && p.state === 'applied');
  const now = plan && !undone ? plan.title : null, was = titles.get(hash);
  titles.set(hash, now);
  return was !== now;
}
export function resumeLines(a: Answers): string[] {
  const plan = a.planHash ? titles.get(a.planHash) ?? null : null;
  return [...(a.model ? ['Connected: ' + a.model] : []), ...(plan ? ['Plan: ' + plan] : []), ...(a.name ? ['Name: ' + a.name] : [])];
}
export const resumeReceipts = (a: Answers): string => { const lines = resumeLines(a); return lines.length ? receipts(lines) : ''; };

export function resumePage(o: { answers: Answers; tryNext: boolean; guided: boolean }): Page {
  const model = o.answers.model ?? null, after = o.guided ? 'sessions and your bots' : '';
  const next = model && o.tryNext ? (after ? 'Try it, then ' + after : 'Try it, then you can start') : model ? (after || 'you can start') : (after ? 'a model, then ' + after : 'a model, then you can start');
  const body = resumeReceipts(o.answers);
  return {
    title: 'Pick up where we left off?', lede: (model ? 'Your model is connected. ' : '') + 'Next: ' + next + '.', mark: 'top', markState: 'happy',
    ...(body ? { bodyHTML: body } : {}),
    actions: [{ label: 'Pick up', primary: true, value: 'pickup' }, { label: 'Start again', value: 'again' }], skip: { label: 'Finish later', value: 'later' }
  };
}

export interface Returning { models: readonly string[]; bots: number; sessions: number }
const count = (n: number, one: string): string => String(n) + ' ' + one + (n === 1 ? '' : 's');
const list = (xs: readonly string[]): string => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + (xs[xs.length - 1] ?? ''));
export function returningPage(r: Returning): Page {
  const have = [r.bots ? count(r.bots, 'bot') : '', r.sessions ? count(r.sessions, 'session') : ''].filter(Boolean);
  const lines = [...(r.models.length ? ['Models: ' + list(r.models) + ', as before'] : []), 'Settings boopis needs: already set', ...(have.length ? ['Your ' + have.join(' and ') + ': all here'] : [])];
  const news = kit.html.block({ body: '<p class="k7-type-m hx-fr__news">I read what you write before you send it.</p><p class="k7-type-s hx-fr__news-sub">And mark what I’d otherwise ask you later.</p>', attrs: { 'data-fr-new': '' } });
  return {
    title: 'Welcome to the new boopis', lede: 'You’re already set up, so this takes a few seconds. One thing is new.', mark: 'top',
    bodyHTML: receipts(lines) + news,
    actions: [{ label: 'Show me', primary: true, value: 'show' }, { label: 'Keep it on, skip the example', value: 'keep' }], skip: { label: 'Turn it off', value: 'off' }
  };
}
