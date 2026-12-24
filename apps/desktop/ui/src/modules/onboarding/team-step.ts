import { icon, itemTile, kit } from '@boopis/ui';
import { data } from '../../data';
import type { OnboardingSource, Place, TeamPlan } from '../../data';
import { reasonOf } from '../../core/reason';
import { ready } from './place';
import { sentenceFor } from '../../host/errors';
import { waitsWord } from '../../host/connector-add';
import { savedAnswers } from './ledger';
import { addable, checkable } from './add-step';
import { buildPhrase, latestOf, planBody, RETRY_LABEL, rootOf } from '../bots/team-card';
import type { LeadBot } from '../bots/team-card';
import { BOOPIS, GOALS, S, said, since, undoable, words, you } from './chat-state';
import type { Said } from './chat-state';

const glyph = (name: string): string => '<span class="hx-ob__glyph" aria-hidden="true">' + icon(name, { size: 's' }) + '</span>';
const logomark = (): string => kit.html.avatar({ variant: 'logomark', label: 'boopis' });
async function planNow(): Promise<{ plan: TeamPlan | null; list: readonly TeamPlan[] }> {
  const plans = data().teamPlans;
  const list = plans && S.plan ? await plans.list().catch(() => [] as TeamPlan[]) : [];
  return { plan: S.plan ? list.find((p) => p.hash === latestOf(S.plan as string, list)) ?? null : null, list };
}

const goalList = (goals: readonly string[]): string => goals.map((g) => g.toLowerCase()).join(', ');
let asks = 0;
export async function teamExchange(src: OnboardingSource, c: Said, redraw: () => void): Promise<string> {
  if (!S.plan && data().teamPlans && !S.asking && !S.error) {
    const ask = S.asking = ++asks; S.proposing = null;
    const mine = (): boolean => S.asking === ask;
    src.propose(S.goals).then((h) => { if (mine()) S.plan = h; }, (e: unknown) => { if (mine()) S.error = reasonOf(e, 'hx.onboarding.propose'); }).finally(() => { if (mine()) { S.asking = 0; redraw(); } });
  }
  const { plan, list } = await planNow();
  if (!plan && !S.error) return you(S.you) + proposingLine();
  const found = plan && src.addConnector && !S.past.some((p) => p.connector) ? await src.connector().catch(() => null) : null;
  const offer = found && plan ? forBots(found, plan) : null;
  const again = S.past.some((p) => p.step === 'team' && p.receipt === 'Change it');
  const greet = again ? 'Here’s another team for ' + goalList(S.goals) + '. Nothing is made until you hold the button.' : (S.name ? S.name + ' it is. ' : '') + 'Here’s a small team for ' + goalList(S.goals) + '. Nothing is made until you hold the button.';
  if (plan) { c.ask = plan.title; c.plan = true; c.hash = plan.hash; }
  c.connector = offer;
  return you(S.you) + c.say(greet) + (plan ? teamCard(plan, list) : proposingCard()) + (offer ? connectorCard(c, offer) : '');
}
function forBots(o: { id: string; name: string; why: string; bots?: string[] }, plan: TeamPlan): NonNullable<Said['connector']> | null {
  const made = plan.actions.flatMap((a) => (a.kind === 'create_bot' || (!a.kind && a.mark === '+') ? [a.name ?? a.target.replace(/^bot\s+/i, '')] : []));
  const bots = o.bots?.length ? o.bots : made.filter((n) => new RegExp('(^|[^\\w])' + n.replace(/[^\w-]/g, '\\$&') + '([^\\w]|$)', 'i').test(o.why));
  return bots.length ? { ...o, bots } : null;
}
const looks = (): LeadBot[] => GOALS.flatMap((g) => (g.bot ? [{ id: g.bot.id, name: g.bot.id, shape: g.bot.shape, color: g.bot.color }] : []));
function teamCard(plan: TeamPlan, list: readonly TeamPlan[]): string {
  const b = planBody(plan, [...data().bots.snapshot().bots, ...looks()], { canRetry: !!data().teamPlans?.retry });
  const failed = plan.state === 'failed', applying = plan.state === 'applying';
  const wait = failed || plan.state !== 'proposed' ? null : placeFailed();
  const answers = failed ? [...(b.retry ? [{ label: RETRY_LABEL, primary: true, hold: true, value: 'retry' }] : plan.nothingLeft ? [{ label: 'Next', primary: true, value: 'onward' }] : []), { label: 'Just you and me', value: 'alone' }]
    : [{ label: BUILD_LABEL, primary: true, hold: true, value: 'build' }, { label: 'Change it', value: 'change' }, { label: 'Just you and me', value: 'alone' }, ...(wait?.again ? [{ label: 'Set it up again', value: 'setup-again' }] : [])];
  return kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead: logomark(), word: b.word ?? { text: plan.state === 'proposed' ? 'nothing made yet' : applying ? 'making' : plan.state }, ask: plan.title,
    ...(failed ? { sub: b.sub } : {}), ...(b.countdown ? { countdown: b.countdown } : {}), fields: b.fields, answers, ...(wait ? { effect: wait.says } : {}), ...(applying || S.asking || S.removing ? { busy: true } : {}), ...(S.error ? { error: S.error } : {}),
    attrs: { 'data-ob': 'team', 'data-key': 'plan-' + rootOf(plan, list), 'data-plan-hash': plan.hash, 'data-plan-state': plan.state } });
}
export const BUILD_LABEL = 'Hold to build this team';
function placeFailed(): { says: string; again: boolean } | null {
  const p = pickedPlace();
  return p && p.state === 'install_failed' ? { says: 'The computer could not be set up' + (p.reason ? ': ' + p.reason.replace(/[.\s]+$/, '') : '') + '.', again: p.kind === 'container' } : null;
}
const pickedPlace = (): Place | undefined => (S.placeId ? data().places?.list.get().find((x) => x.id === S.placeId) : undefined);
function waitingFor(made: readonly string[]): Place | null {
  const p = pickedPlace();
  if (!p || p.state === 'install_failed') return null;
  return (p.waiting ? p.waiting.some((n) => !made.length || made.includes(n)) : !ready(p)) ? p : null;
}
function proposingCard(): string {
  return kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead: logomark(), word: { text: 'failed', tone: 'red' }, ask: S.error, answers: [{ label: 'Try again', primary: true, value: 'propose' }, { label: 'Just you and me', value: 'alone' }], attrs: { 'data-ob': 'team', 'data-key': 'proposing' } });
}
export function proposed(e: { state: string; hash?: string; reason?: string }): void {
  if (!S.asking || S.step !== 'team') return;
  if (e.state === 'ready' && e.hash) { S.plan = e.hash; S.asking = 0; }
  else if (e.state === 'failed') { S.error = e.reason || 'boopis could not put a team together.'; S.asking = 0; }
}
function proposingLine(): string {
  const e = S.proposing, phrase = e?.state === 'tool' && e.tool ? e.tool + (e.detail ? ' · ' + e.detail : '') : 'Putting a team together';
  return kit.html.statusLine({ kind: 'bot', bot: { ...(BOOPIS as object), state: 'thinking' } as never, phrase, working: true, attrs: { 'data-ob-propose': e?.state ?? 'asked', 'data-key': 'ob-work' } });
}
export function connectorCard(c: Said | null, offer: NonNullable<Said['connector']>): string {
  if (!data().onboarding?.addConnector) return '';
  const k = S.conn, end = k.state === 'busy' ? kit.html.statusWord({ text: 'adding', pulse: true }) : k.state === 'added' ? kit.html.statusWord({ text: 'added', tone: 'ok' })
    : k.state === 'waiting' ? kit.html.statusWord({ text: waitsWord(offer.bots ?? []) })
    : k.state === 'signin' ? kit.html.statusWord({ text: 'added, sign-in later', tone: 'owe' }) : k.state === 'broken' ? kit.html.statusWord({ text: 'not connected', tone: 'owe' })
    : k.state === 'testing' || k.state === 'signing' ? kit.html.statusWord({ text: k.state === 'testing' ? 'testing' : 'signing in', pulse: true }) : '';
  const act = (k.state === 'idle' || k.state === 'failed') && addable(offer) ? ['connector', 'Add ' + offer.name] : k.state === 'broken' && checkable(offer) ? ['retest', 'Test again']
    : k.state === 'signin' && checkable(offer) ? ['signin', 'Sign in'] : null;
  return (c ?? said()).say('They can also use tools you already work in. Each one asks before it does anything.') +
    kit.html.askCard({ variant: 'form', state: 'asked', who: 'Optional, from the Store', lead: glyph('plug'), word: { text: '' }, ask: '', ...(k.why && (k.state === 'failed' || k.state === 'broken' || k.state === 'signin') ? { error: k.why } : {}), ...(k.state === 'busy' ? { busy: true } : {}),
      fields: '<div role="list">' + kit.html.listRow({ variant: 'item', title: offer.name, sub: offer.why, ...itemTile({ name: offer.name, collection: offer.id }), ...(end ? { endHTML: end } : {}),
        ...(act ? { action: act[1], actionAttrs: { 'data-ob-act': act[0] ?? '', 'data-value': offer.id } } : {}) }) + '</div>',
      foot: 'Asks before every change. Remove it any time in Settings, Connectors.', attrs: { 'data-ob': 'connector', 'data-key': 'connector-' + offer.id + '-' + k.state } });
}
export async function moveFailed(p: Place, made: readonly string[]): Promise<string | null> {
  const failed = (p.moveFailed ?? []).filter((n) => !made.length || made.includes(n)), first = failed[0];
  if (!first) return null;
  const code = await data().places?.botState(first).then((b) => b.moveFailed ?? null, () => null);
  return words(failed) + (failed.length === 1 ? ' is' : ' are') + ' still on this computer: ' + (code ? sentenceFor(code) : 'boopis could not move ' + (failed.length === 1 ? 'it' : 'them') + ' there yet.');
}
function readyLine(c: Said, names: readonly string[]): string {
  return c.say(!names.length ? 'They’re ready. They’re in your sidebar, under me.' : names.length === 1 ? `${words(names)} is ready. It’s in your sidebar, under me.` : `${words(names)} are ready. They’re in your sidebar, under me.`);
}
export async function builtExchange(c: Said): Promise<string> {
  const lead = you(S.you);
  if (S.plan && (S.building || S.error || !S.built)) {
    const { plan, list } = await planNow();
    if (plan && !S.building && (plan.state === 'failed' || S.error)) { c.ask = failedAsk(plan); c.plan = true; c.hash = plan.hash; return lead + teamCard(plan, list) + (S.removing ? takingBack() : ''); }
    if (plan && plan.state === 'proposed' && !S.building && savedAnswers().planHash !== plan.hash) { c.ask = plan.title; c.plan = true; c.hash = plan.hash; return lead + teamCard(plan, list); }
    if (S.building || (plan && plan.state === 'applying')) {
      const live = plan && plan.state !== 'failed' ? { ...plan, state: 'applying' as const } : null;
      const b = live ? planBody(live, [...data().bots.snapshot().bots, ...looks()]) : null;
      const count = [b?.countdown, S.buildAt ? since(S.buildAt) : ''].filter(Boolean).join(' · ');
      const line = kit.html.statusLine({ kind: 'bot', bot: BOOPIS, phrase: live ? buildPhrase(live) : 'Starting the build', working: true, ...(count ? { count } : {}), attrs: { 'data-ob-build': '', 'data-key': 'ob-work' } });
      const rows = live && b ? kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead: logomark(), word: { text: 'making' }, ask: live.title, ...(b.countdown ? { countdown: b.countdown } : {}), fields: b.fields, busy: true,
        attrs: { 'data-ob-building': '', 'data-key': 'building-' + live.hash } }) : '';
      return lead + line + rows;
    }
  }
  c.sys = S.built; if (S.built && S.plan) c.hash = S.plan;
  const wait = S.plan && S.built ? waitingFor(S.made) : null;
  if (wait) S.waitPlace = wait.id;
  return lead + (S.built ? builtLine(S.built) : '') + (S.plan ? readyLine(c, S.made) : c.say('You and me, then. Make a bot any time with +.')) +
    (wait ? c.say((S.made.length === 1 ? 'It works' : 'They work') + ' on this computer for now and ' + (S.made.length === 1 ? 'moves' : 'move') + ' to ' + (wait.kind === 'container' ? (S.made.length === 1 ? 'its' : 'their') + ' container' : wait.label) + ' once it’s ready.') : '');
}
const takingBack = (): string => kit.html.statusLine({ kind: 'bot', bot: BOOPIS, phrase: 'Taking back what the build made', working: true, attrs: { 'data-ob-removing': '', 'data-key': 'ob-work' } });
export const builtLine = (text: string, hash?: string): string => kit.html.systemLine({ icon: 'check', text, ...(hash && undoable.has(hash) ? { action: 'Undo', attrs: { 'data-ob-act': 'undo', 'data-plan': hash } } : {}) });
const failedAsk = (p: TeamPlan): string => p.result?.summary || p.report || p.title;
