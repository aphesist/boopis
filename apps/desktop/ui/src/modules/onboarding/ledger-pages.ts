/* The ledger's setup pages (boards O-X01 and O-X03, ONBOARDING.md "The ledger"): the resume question when setup stopped mid-way, and the
   one page a returning user gets in place of the first run. setup.ts draws them; their looks are the kit's (SetupPage, Steps, Block). */
import { kit } from '@boopis/ui';
import type { SetupPageOpts } from '@boopis/ui';
import type { Answers } from './ledger';

type Page = Omit<SetupPageOpts, 'windowParts'>;
export const receipts = (lines: readonly string[]): string => '<div class="hx-fr__rcpts">' + kit.html.steps(lines.map((text) => ({ text, state: 'done' as const }))) + '</div>';

/** O-X01's receipt, the same on its three surfaces (the setup page, the canvas, the boopis bot's chat): the model setup connected, then the
    plan and the name once each has been chosen; what is not chosen is not there */
export function resumeLines(a: Answers): string[] {
  return [...(a.model ? ['Connected: ' + a.model] : []), ...(a.planTitle ? ['Plan: ' + a.planTitle] : []), ...(a.name ? ['Name: ' + a.name] : [])];
}
export const resumeReceipts = (a: Answers): string => { const lines = resumeLines(a); return lines.length ? receipts(lines) : ''; };

/** O-X01 on a setup page: what is done and what comes next, Pick up, Start again, and Finish later at the foot. `answers.model` is the model
    setup connected (Try it is next), else the model is; `guided`: the boopis bot's part follows (only then are the bots promised) */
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

/** what a returning user already has, for O-X03's receipts (each line only where there is something to say) */
export interface Returning { models: readonly string[]; bots: number; sessions: number }
const count = (n: number, one: string): string => String(n) + ' ' + one + (n === 1 ? '' : 's');
const list = (xs: readonly string[]): string => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + (xs[xs.length - 1] ?? ''));
/** O-X03: an upgrade that already has sign-ins, bots or sessions gets this page, not the first run: receipts for what was found, the one
    new thing (reading drafts, feedforward), Show me (Try it), Keep it on, skip the example, and Turn it off at the foot */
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
