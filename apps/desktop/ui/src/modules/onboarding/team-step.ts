/* O-B06 and O-B08 in the boopis bot's chat: the team the bot proposed for the goals (a `teamPlans` plan: the kit's TeamPlan) and the build.
   The hold takes the plan and makes the bots (O-M4); the owner took the rules step out of the first run (15 December). */
import { icon, itemTile, kit } from '@boopis/ui';
import { data } from '../../data';
import type { OnboardingSource, Place, TeamPlan } from '../../data';
import { reasonOf } from '../../core/reason';
import { ready } from './place';
import { sentenceFor } from '../../host/errors';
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

/** the goals as the bot says them: the labels hold their own "and", so two or three are joined by commas alone */
const goalList = (goals: readonly string[]): string => goals.map((g) => g.toLowerCase()).join(', ');
/* O-B06: the plan, then one connector its bots would use, from the store's collection */
let asks = 0;
export async function teamExchange(src: OnboardingSource, c: Said, redraw: () => void): Promise<string> {
  if (!S.plan && data().teamPlans && !S.asking && !S.error) {
    const ask = S.asking = ++asks; S.proposing = null;
    const mine = (): boolean => S.asking === ask;   /* a propose a restart left behind changes nothing */
    src.propose(S.goals).then((h) => { if (mine()) S.plan = h; }, (e: unknown) => { if (mine()) S.error = reasonOf(e, 'hx.onboarding.propose'); }).finally(() => { if (mine()) { S.asking = 0; redraw(); } });
  }
  const { plan, list } = await planNow();
  /* while the boopis bot puts the team together it works where you can see it: its line at the thread's tail, as a bot's chat shows a run */
  if (!plan && !S.error) return you(S.you) + proposingLine();
  const found = plan && src.addConnector && !S.past.some((p) => p.connector) ? await src.connector().catch(() => null) : null;   /* offered once in the thread */
  const offer = found && plan ? forBots(found, plan) : null;
  const again = S.past.some((p) => p.step === 'team' && p.receipt === 'Change it');
  const greet = again ? 'Here’s another team for ' + goalList(S.goals) + '. Nothing is made until you hold the button.' : (S.name ? S.name + ' it is. ' : '') + 'Here’s a small team for ' + goalList(S.goals) + '. Nothing is made until you hold the button.';
  if (plan) { c.ask = plan.title; c.plan = true; c.hash = plan.hash; }
  c.connector = offer;
  return you(S.you) + c.say(greet) + (plan ? teamCard(plan, list) : proposingCard()) + (offer ? connectorCard(c, offer) : '');
}
/** the row's connector with the bots it names, which the add gives it to: the host's list, else the plan's new bots its line names; none: not offered */
function forBots(o: { id: string; name: string; why: string; bots?: string[] }, plan: TeamPlan): NonNullable<Said['connector']> | null {
  const made = plan.actions.flatMap((a) => (a.kind === 'create_bot' || (!a.kind && a.mark === '+') ? [a.name ?? a.target.replace(/^bot\s+/i, '')] : []));
  const bots = o.bots?.length ? o.bots : made.filter((n) => new RegExp('(^|[^\\w])' + n.replace(/[^\w-]/g, '\\$&') + '([^\\w]|$)', 'i').test(o.why));
  return bots.length ? { ...o, bots } : null;
}
/* the plan, as the host tells its build (team-card.ts, ADR-0069): its bots in their looks, each row where the apply is, the report, and a
   failed build's "Hold to try again" (team_plan_retry), followed to the plan that tries it as the same card */
/** the looks the first run shows its bots in before they are made (O-B03) */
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
/** the computer picked for the bots could not be set up (the host's reason): the card says so, and offers to set it up again; the
    team can still be built, its bots working on this computer until that one is ready (the host moves them) */
function placeFailed(): { says: string; again: boolean } | null {
  const p = pickedPlace();
  return p && p.state === 'install_failed' ? { says: 'The computer could not be set up' + (p.reason ? ': ' + p.reason.replace(/[.\s]+$/, '') : '') + '.', again: p.kind === 'container' } : null;
}
/** the place picked at "where bots work", as the host lists it now */
const pickedPlace = (): Place | undefined => (S.placeId ? data().places?.list.get().find((x) => x.id === S.placeId) : undefined);
/** the bots just made that wait for the picked computer (the host's `waiting`, else the place not ready yet): they work here meanwhile */
function waitingFor(made: readonly string[]): Place | null {
  const p = pickedPlace();
  if (!p || p.state === 'install_failed') return null;
  return (p.waiting ? p.waiting.some((n) => !made.length || made.includes(n)) : !ready(p)) ? p : null;
}
/** why the boopis bot could not put a team together, with Try again */
function proposingCard(): string {
  return kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead: logomark(), word: { text: 'failed', tone: 'red' }, ask: S.error, answers: [{ label: 'Try again', primary: true, value: 'propose' }, { label: 'Just you and me', value: 'alone' }], attrs: { 'data-ob': 'team', 'data-key': 'proposing' } });
}
/** what the host says of a proposal as it goes ends the wait as soon as it is known, whatever the call does after: the plan it names (a new
    hash or the same one), or why there is none */
export function proposed(e: { state: string; hash?: string; reason?: string }): void {
  if (!S.asking || S.step !== 'team') return;
  if (e.state === 'ready' && e.hash) { S.plan = e.hash; S.asking = 0; }
  else if (e.state === 'failed') { S.error = e.reason || 'boopis could not put a team together.'; S.asking = 0; }
}
/** the boopis bot putting the team together: its line at work, as a bot's chat draws a run (its steps as the host tells them, propose-progress-event) */
function proposingLine(): string {
  const e = S.proposing, phrase = e?.state === 'tool' && e.tool ? e.tool + (e.detail ? ' · ' + e.detail : '') : 'Putting a team together';
  return kit.html.statusLine({ kind: 'bot', bot: { ...(BOOPIS as object), state: 'thinking' } as never, phrase, working: true, attrs: { 'data-ob-propose': e?.state ?? 'asked', 'data-key': 'ob-work' } });
}
/** the store's connector, offered only where the chat can add it in place (the add Settings › Connectors runs); its row says where the add
    is: its action, adding, added, or why it was not */
export function connectorCard(c: Said | null, offer: NonNullable<Said['connector']>): string {
  if (!data().onboarding?.addConnector) return '';
  const k = S.conn, end = k.state === 'busy' ? kit.html.statusWord({ text: 'adding', pulse: true }) : k.state === 'added' ? kit.html.statusWord({ text: 'added', tone: 'ok' })
    : k.state === 'waiting' ? kit.html.statusWord({ text: 'adds once ' + words(offer.bots ?? []) + (offer.bots && offer.bots.length > 1 ? ' are' : ' is') + ' made' })
    : k.state === 'signin' ? kit.html.statusWord({ text: 'added, sign-in later', tone: 'owe' }) : k.state === 'broken' ? kit.html.statusWord({ text: 'added, not connected', tone: 'owe' })
    : k.state === 'testing' || k.state === 'signing' ? kit.html.statusWord({ text: k.state === 'testing' ? 'testing' : 'signing in', pulse: true }) : '';
  /* its one control: Add, or once added and not working, Test again (Sign in where the test owes one) */
  const act = (k.state === 'idle' || k.state === 'failed') && addable(offer) ? ['connector', 'Add ' + offer.name] : k.state === 'broken' && checkable(offer) ? ['retest', 'Test again']
    : k.state === 'signin' && checkable(offer) ? ['signin', 'Sign in'] : null;
  return (c ?? said()).say('They can also use tools you already work in. Each one asks before it does anything.') +
    kit.html.askCard({ variant: 'form', state: 'asked', who: 'Optional, from the Store', lead: glyph('plug'), word: { text: '' }, ask: '', ...(k.why && (k.state === 'failed' || k.state === 'broken' || k.state === 'signin') ? { error: k.why } : {}), ...(k.state === 'busy' ? { busy: true } : {}),
      fields: '<div role="list">' + kit.html.listRow({ variant: 'item', title: offer.name, sub: offer.why, ...itemTile({ name: offer.name, collection: offer.id }), ...(end ? { endHTML: end } : {}),
        ...(act ? { action: act[1], actionAttrs: { 'data-ob-act': act[0] ?? '', 'data-value': offer.id } } : {}) }) + '</div>',
      foot: 'Asks before every change. Remove it any time in Settings, Connectors.', attrs: { 'data-ob': 'connector', 'data-key': 'connector-' + offer.id + '-' + k.state } });   /* drawn anew for each state: its error line never patched into its foot */
}
/** the bots that wait for `p` and whose last move there failed (the host retries when it is ready again): that they are still on this
    computer and why, in the catalog's words; null when none failed */
export async function moveFailed(p: Place, made: readonly string[]): Promise<string | null> {
  const failed = (p.moveFailed ?? []).filter((n) => !made.length || made.includes(n)), first = failed[0];
  if (!first) return null;
  const code = await data().places?.botState(first).then((b) => b.moveFailed ?? null, () => null);
  return words(failed) + (failed.length === 1 ? ' is' : ' are') + ' still on this computer: ' + (code ? sentenceFor(code) : 'boopis could not move ' + (failed.length === 1 ? 'it' : 'them') + ' there yet.');
}
/** O-B08's last line: the bots the build made, by their names (one, two or three) */
function readyLine(c: Said, names: readonly string[]): string {
  return c.say(!names.length ? 'They’re ready. They’re in your sidebar, under me.' : names.length === 1 ? `${words(names)} is ready. It’s in your sidebar, under me.` : `${words(names)} are ready. They’re in your sidebar, under me.`);
}
/** O-B08: while the team is made, the bot says what it makes (O-M4); a build that failed is its card with the host's report and the hold to try
    again; once made, the receipt (the team built, with Undo) and the bot names the bots */
export async function builtExchange(c: Said): Promise<string> {
  const lead = you(S.you);
  if (S.plan && (S.building || S.error || !S.built)) {
    const { plan, list } = await planNow();
    /* the plan that failed: its report and the hold to try again; held, the build starts again as a new exchange (bots.ts) */
    if (plan && !S.building && (plan.state === 'failed' || S.error)) { c.ask = failedAsk(plan); c.plan = true; c.hash = plan.hash; return lead + teamCard(plan, list) + (S.removing ? takingBack() : ''); }
    /* while it builds the boopis bot works where you can see it, saying what it makes and how many are made (the host's own steps) */
    /* a plan not built after all (the app closed before its build began): its card again, with the hold */
    if (plan && plan.state === 'proposed' && !S.building && savedAnswers().planHash !== plan.hash) { c.ask = plan.title; c.plan = true; c.hash = plan.hash; return lead + teamCard(plan, list); }
    if (S.building || (plan && plan.state === 'applying')) {
      /* a retry not yet followed to its plan: the failed one's steps are not this build's; the plan the hold started is applying */
      const live = plan && plan.state !== 'failed' ? { ...plan, state: 'applying' as const } : null;
      const b = live ? planBody(live, [...data().bots.snapshot().bots, ...looks()]) : null;
      const count = [b?.countdown, S.buildAt ? since(S.buildAt) : ''].filter(Boolean).join(' · ');   /* how many are made, and how long it has run */
      const line = kit.html.statusLine({ kind: 'bot', bot: BOOPIS, phrase: live ? buildPhrase(live) : 'Starting the build', working: true, ...(count ? { count } : {}), attrs: { 'data-ob-build': '', 'data-key': 'ob-work' } });
      /* the plan's rows as the host tells each one: the bot made now, the ones made, the ones left, a reason where one failed */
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
/** the bot at work while it takes back what a failed build half-made (Just you and me) */
const takingBack = (): string => kit.html.statusLine({ kind: 'bot', bot: BOOPIS, phrase: 'Taking back what the build made', working: true, attrs: { 'data-ob-removing': '', 'data-key': 'ob-work' } });
/** the build's receipt: Undo only where the host still offers it and the way back can be held here (the chat kept after the first run, where
    the held plans show it), never a control that does nothing */
export const builtLine = (text: string, hash?: string): string => kit.html.systemLine({ icon: 'check', text, ...(hash && undoable.has(hash) ? { action: 'Undo', attrs: { 'data-ob-act': 'undo', 'data-plan': hash } } : {}) });
/** what a failed build's card is called once it is answered: the host's own report where it gave one */
const failedAsk = (p: TeamPlan): string => p.result?.summary || p.report || p.title;
