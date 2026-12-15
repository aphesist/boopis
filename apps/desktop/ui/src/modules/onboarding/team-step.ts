/* O-B06 to O-B08 in the boopis bot's chat: the team the bot proposed for the goals (a `teamPlans` plan: the kit's TeamPlan), the rules for
   every bot, and the build. As the boards draw it, the hold takes the plan, the rules follow, and the bots are made on "Keep these rules" (O-M4). */
import { icon, itemTile, kit } from '@boopis/ui';
import { data } from '../../data';
import type { OnboardingSource, TeamPlan } from '../../data';
import { reasonOf } from '../../core/reason';
import { BUILT_IN, everyBot, isDraft, ruleRow } from '../settings/rule-parts';
import { buildPhrase, latestOf, planBody, RETRY_LABEL, rootOf } from '../bots/team-card';
import { BOOPIS, GOALS, S, say, words, you } from './chat-state';

/** the rules for every bot (Settings › Approvals' list), the ones that ask */
async function readRules(): Promise<void> {
  const view = data().rules ? await data().rules?.get().catch(() => null) : null;
  S.rules = (view?.rules ?? []).filter((r) => everyBot(r) && !isDraft(r) && r.type === 'ask');
}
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
export async function teamExchange(src: OnboardingSource, time: string, redraw: () => void): Promise<string> {
  if (!S.plan && data().teamPlans && !S.asking && !S.error) {
    const ask = S.asking = ++asks; S.proposing = null;
    const mine = (): boolean => S.asking === ask;   /* a propose a restart left behind changes nothing */
    src.propose(S.goals).then((h) => { if (mine()) S.plan = h; }, (e: unknown) => { if (mine()) S.error = reasonOf(e, 'hx.onboarding.propose'); }).finally(() => { if (mine()) { S.asking = 0; redraw(); } });
  }
  const { plan, list } = await planNow();
  const offer = await src.connector().catch(() => null);
  const greet = (S.name ? S.name + ' it is. ' : '') + 'Here’s a small team for ' + goalList(S.goals) + '. Nothing is made until you hold the button.';
  return time + you(S.you) + say(greet) + (plan ? teamCard(plan, list) : proposingCard()) + (offer ? connectorCard(offer) : '');
}
/* the plan, as the host tells its build (team-card.ts, ADR-0069): its bots in their looks, each row where the apply is, the report, and a
   failed build's "Hold to try again" (team_plan_retry), followed to the plan that tries it as the same card */
function teamCard(plan: TeamPlan, list: readonly TeamPlan[]): string {
  const looks = GOALS.flatMap((g) => (g.bot ? [{ id: g.bot.id, name: g.bot.id, shape: g.bot.shape, color: g.bot.color }] : []));
  const b = planBody(plan, [...data().bots.snapshot().bots, ...looks], { canRetry: !!data().teamPlans?.retry });
  const failed = plan.state === 'failed', applying = plan.state === 'applying';
  const answers = failed ? [...(b.retry ? [{ label: RETRY_LABEL, primary: true, hold: true, value: 'retry' }] : plan.nothingLeft ? [{ label: 'Next', primary: true, value: 'onward' }] : []), { label: 'Just you and me', value: 'alone' }]
    : [{ label: 'Hold to build this team', primary: true, hold: true, value: 'build' }, { label: 'Change it', value: 'change' }, { label: 'Just you and me', value: 'alone' }];
  return kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead: logomark(), word: b.word ?? { text: plan.state === 'proposed' ? 'nothing made yet' : applying ? 'making' : plan.state }, ask: plan.title,
    ...(failed ? { sub: b.sub } : {}), ...(b.countdown ? { countdown: b.countdown } : {}), fields: b.fields, answers, ...(applying || S.asking ? { busy: true } : {}), ...(S.error ? { error: S.error } : {}),
    attrs: { 'data-ob': 'team', 'data-key': 'plan-' + rootOf(plan, list), 'data-plan-hash': plan.hash, 'data-plan-state': plan.state } });
}
/** while the boopis bot puts the team together: its steps as the host tells them (propose-progress-event), or why it could not */
function proposingCard(): string {
  if (S.error) return kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead: logomark(), word: { text: 'failed', tone: 'red' }, ask: S.error, answers: [{ label: 'Try again', primary: true, value: 'propose' }, { label: 'Just you and me', value: 'alone' }], attrs: { 'data-ob': 'team', 'data-key': 'proposing' } });
  const e = S.proposing, phrase = e?.state === 'tool' && e.tool ? e.tool + (e.detail ? ' · ' + e.detail : '') : 'Thinking';
  const line = kit.html.statusLine({ kind: 'bot', bot: { id: 'boopis', name: 'boopis', state: 'idle', attention: null }, phrase, attrs: { 'data-ob-propose': e?.state ?? 'asked' } });
  return kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead: logomark(), word: { text: 'thinking' }, ask: 'Putting a team together.', fields: line, attrs: { 'data-ob': 'team', 'data-key': 'proposing' } });
}
const connectorCard = (offer: { id: string; name: string; why: string }): string => say('They can also use tools you already work in. Each one asks before it does anything.') +
  kit.html.askCard({ variant: 'form', state: 'asked', who: 'Optional, from the Store', lead: glyph('plug'), word: { text: '' }, ask: '', fields: '<div role="list">' + kit.html.listRow({ variant: 'item', title: offer.name, sub: offer.why, ...itemTile({ name: offer.name, collection: offer.id }), action: 'Add ' + offer.name, actionAttrs: { 'data-ob-act': 'connector', 'data-value': offer.id } }) + '</div>',
    foot: 'Asks before every change. Remove it any time in Settings, Connectors.', attrs: { 'data-ob': 'connector' } });

/** O-B07: the rules every bot asks before, kept, edited or removed before the team is made */
export async function rulesExchange(time: string): Promise<string> {
  await readRules();
  const on = S.rules.filter((r) => r.enabled).length;
  const rows = S.rules.map((r) => ruleRow({ key: r.id, text: r.text, enabled: r.enabled }));
  return time + you(S.you) + say('Before they start: these are the things every bot asks you about first. Keep, edit or remove any of them.') +
    kit.html.askCard({ variant: 'form', state: 'asked', who: 'Your approval rules, for every bot', lead: glyph('shield'), word: { text: String(on) + ' on' }, ask: 'Your bots ask you before',
      fields: S.rules.length ? kit.html.card({ variant: 'settings', rows, attrs: { 'data-mark-reveal': 'hover' } }) : kit.html.emptyState({ text: 'No rules yet.' }), effect: BUILT_IN,
      answers: [{ label: 'Keep these rules', primary: true, value: 'keep' }, { label: 'Add a rule', value: 'add' }, { label: 'Open in Settings', value: 'settings' }], attrs: { 'data-ob': 'rules' } });
}
/** O-B08's last line: the bots the build made, by their names (one, two or three) */
function readyLine(names: readonly string[]): string {
  return say(!names.length ? 'They’re ready. They’re in your sidebar, under me.' : names.length === 1 ? `${words(names)} is ready. It’s in your sidebar, under me.` : `${words(names)} are ready. They’re in your sidebar, under me.`);
}
/** O-B08: while the team is made, the bot says what it makes (O-M4); a build that failed is its card with the host's report and the hold to try
    again; once made, the receipts (the rules kept, the team built, with Undo) and the bot names the bots */
export async function builtExchange(time: string): Promise<string> {
  if (!S.rules.length) await readRules();
  const lead = time + you(S.you);
  if (S.plan && (S.building || S.error)) {
    const { plan, list } = await planNow();
    if (plan && (plan.state === 'failed' || S.error)) return lead + teamCard(plan, list);
    return lead + kit.html.statusLine({ kind: 'bot', bot: BOOPIS, phrase: plan ? buildPhrase(plan) : 'Starting the build', attrs: { 'data-ob-build': '' } });
  }
  return lead + kit.html.systemLine({ icon: 'check', text: 'Kept: ' + String(S.rules.length) + ' approval rules for every bot' }) +
    (S.built ? kit.html.systemLine({ icon: 'check', text: S.built, action: 'Undo', attrs: { 'data-ob-act': 'undo' } }) : '') + (S.plan ? readyLine(S.made) : say('You and me, then. Make a bot any time with +.'));
}
