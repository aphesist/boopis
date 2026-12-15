/* The first run's part (d), the boopis bot in its own chat (boards O-B01 to O-B09; O01's "(d) Bots"): Grok-style choice cards, one exchange
   at a time, drawn into the boopis bot's chat while its part is not done. Only where the host keeps these answers and the bot acts on them
   (`DataProvider.onboarding`): every provider lacks it today, so this stays hidden (REPASS rule 2). What exists elsewhere is used as it is:
   the team the bot proposes is a `teamPlans` plan, applied by the owner's hold (the kit's TeamPlan, 6e); the rules are Settings ›
   Approvals' rules for every bot, in its parts (rule-parts.ts); the dock is the app's own.

   The owner's decisions win over the boards (27 November): only the owner's Approvals list asks (bots have no asks of their own), paying
   with a saved card is a built-in protection, and there is no spending cap by default. */
import { botState, followState, icon, itemTile, kit, oc } from '@boopis/ui';
import type { Tile } from '@boopis/ui';
import { data } from '../../data';
import type { Bot, OnboardingSource, ProposeProgress, TeamPlan } from '../../data';
import type { Rule } from '../../data/settings-host';
import { emit } from '../../core/bus';
import { BUILT_IN, everyBot, isDraft, ruleRow } from '../settings/rule-parts';
import examples from './examples.json';
import { ledger, meetBoopis, metBoopis, saveAnswers, savedAnswers, savedStep, saveStep, writeLedger } from './ledger';
import { refreshPlanTitle, resumeReceipts } from './ledger-pages';
import { openAddServer } from '../settings/computer-setup';
import { openPair } from '../settings/computer-pair-flow';
import { kindTiles, laterRow, otherCard, ready, setupCard, type Kind } from './place';
import { morph } from '../../core/morph';
import { assemble, clearRoom, flyIn, landed, landedAll, morphMark, wakeTeam } from './motion';
import { tokenMs } from '../../core/dom';
import { reasonOf } from '../../core/reason';
import { buildPhrase, followBuild, followRows, latestOf, noteSuccessor, planBody, RETRY_LABEL, rootOf } from '../bots/team-card';

/** where the conversation is: one exchange each (the boards draw each on its own: the time, your last answer, the bot's words, the card) */
export type BotsStep = 'greet' | 'what' | 'goals' | 'place' | 'name' | 'team' | 'rules' | 'built' | 'reach';
/** the examples the bot shows of what a bot is (O-B02, as drawn), and the bot each goal gets (O-B03) */
type Look = { id: string; color: string; shape: string };
const LOOKS: Readonly<Record<string, { color: string; shape: string }>> = examples.looks;
const look = (id: string): Look => ({ id, ...(LOOKS[id] ?? { color: '', shape: 'circle' }) });
const EXAMPLES: ReadonlyArray<Look & { job: string }> = examples.examples.map((e) => ({ ...look(e.id), job: e.job }));
const GOALS: ReadonlyArray<{ label: string; icon: string; bot: Look | null }> = examples.goals.map((g) => ({ label: g.label, icon: g.icon, bot: g.bot ? look(g.bot) : null }));
/** the clock the exchange's time is read from (the lab sets the board's) */
export const botsClock = { now: (): Date => new Date(), /** the lab holds the step the board draws */ hold: false };

interface State {
  step: BotsStep; you: string; goals: string[]; name: string | null; plan: string | null; error: string;
  places: ReadonlyArray<{ id: string; label: string; hint: string; recommended?: boolean; state?: string }>; names: { full: string | null; login: string | null };
  rules: readonly Rule[]; built: string;
  /** which place's setup is open in the place card (8e to 8g) */ kind: Kind | null;
  /** the boopis bot is putting the team together (the host's propose-progress-event), and what it last said it does */ asking: number; proposing: ProposeProgress | null;
  /** O-X04: back after Later, the oo mark waits at the head before it becomes the bot */ back: boolean;
  /** Later was pressed at the greeting just now: the greeting stays, its card is answered, and one line follows it */ later: boolean;
  /** O-X01: the part stopped mid-way in an earlier launch; `asked` asks to pick up, `later` is Finish later's one line */ resume: 'asked' | 'later' | null;
}
const S: State = { step: 'greet', you: '', goals: [], name: null, plan: null, error: '', places: [], names: { full: null, login: null }, rules: [], built: '', kind: null, asking: 0, proposing: null, back: false, later: false, resume: null };
/** start the bot's part over from its greeting (Settings › General's "Start", the hand-off) */
export function restartBots(step: BotsStep = 'greet'): void {
  Object.assign(S, { step, you: '', goals: [], name: null, plan: null, built: '', kind: null, error: '', asking: 0, proposing: null, later: false, resume: null });
  saveStep(null, { goals: [], name: null, plan: null, planHash: null });   /* the plan and the name are asked again: the receipt keeps only the model */
}
/** the lab's way to put the conversation at a step with the board's answers */
export function botsAt(step: BotsStep, o: Partial<Pick<State, 'you' | 'goals' | 'name' | 'plan' | 'built'>> & { later?: boolean; resume?: boolean } = {}): void {
  Object.assign(S, { step, error: '', asking: 0, proposing: null, later: false, resume: null }, o, { resume: null }); laterHere = !!o.later; resumeAsked = !o.resume;
  meetBoopis();   /* the boards draw the chat after the hand-off */
}
/* O-X01 in the chat: asked once per launch, where the part stopped beyond its greeting in an earlier one (the step saved as it went) */
const STEPS: readonly BotsStep[] = ['greet', 'what', 'goals', 'place', 'name', 'team', 'rules', 'built', 'reach'];
let resumeAsked = false;
const stoppedAt = (): BotsStep | null => { const st = savedStep() as BotsStep | null; return st && st !== 'greet' && STEPS.includes(st) ? st : null; };
const resumable = (): boolean => !resumeAsked && S.step === 'greet' && !S.back && !S.later && ledger().bots === 'todo' && !!stoppedAt();

/** the boopis bot is not met yet (O-X04): its chat waits for the morph, and nothing typed there is sent */
export function boopisAwaited(b: Pick<Bot, 'id'>): boolean { return botsPartShown(b) && !metBoopis(); }
/** whether the bot's chat is the first run's now: the part exists and is not done */
export function botsPartShown(b: Pick<Bot, 'id'>): boolean {
  return b.id === 'boopis' && !!data().onboarding && ledger().bots !== 'done';
}
const hhmm = (d: Date): string => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const say = (t: string): string => kit.html.bubble({ kind: 'agent', text: t });
const you = (t: string): string => (t ? kit.html.bubble({ kind: 'user', text: t }) : '');
/* an example bot: at rest at the home angle, or alive where it moves (O-M3's wake, O-M7's free bots and their flight) */
const orbOf = (b: { id: string; color: string; shape: string }, size: number, live = false): string => kit.html.avatar({ bot: { id: b.id, name: b.id, color: b.color, shape: b.shape, state: 'idle', attention: null } as never, size, ...(live ? {} : { still: true }) });
const words = (list: readonly string[]): string => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + (list[list.length - 1] ?? ''));

/** the head of the bot's chat where the first run starts (O-B01, O01's morph lands here): its orb at 64, alive, its name, what it is */
function head(): string {
  return '<div class="hx-ob__head">' + kit.html.avatar({ bot: { id: 'boopis', name: 'boopis', state: 'idle', attention: null } as never, size: 64, ink: true }) +
    '<p class="k7-type-l hx-ob__name">boopis</p><p class="k7-type-xs hx-ob__what">Your main bot. It makes and runs the others.</p></div>';
}

/** the rules for every bot (Settings › Approvals' list), the ones that ask */
async function readRules(): Promise<void> {
  const view = data().rules ? await data().rules?.get().catch(() => null) : null;
  S.rules = (view?.rules ?? []).filter((r) => everyBot(r) && !isDraft(r) && r.type === 'ask');
}
/** the exchange for the step, as kit markup */
async function exchange(src: OnboardingSource, redraw: () => void): Promise<string> {
  const time = kit.html.timeSeparator({ text: 'Today ' + hhmm(botsClock.now()) });
  switch (S.step) {
    case 'greet':
      if (S.resume === 'later') return head() + time + say('Whenever you’re ready.');
      if (S.resume) { await refreshPlanTitle(savedAnswers()); return head() + time + resumeReceipts(savedAnswers()) + kit.html.askCard({ variant: 'choices', heading: true, ask: 'Pick up where we left off?', something: false, choices: [{ label: 'Pick up', value: 'pickup' }, { label: 'Start again', value: 'again' }, { label: 'Finish later', value: 'later' }], attrs: { 'data-ob': 'resume' } }); }
      if (S.back) return '<div class="hx-ob__head">' + kit.html.avatar({ variant: 'logomark', label: 'boopis' }) + '<p class="k7-type-l hx-ob__name">boopis</p><p class="k7-type-xs hx-ob__what">Back for your bots? One moment.</p></div>';
      if (S.later) return head() + time + say('Hi again. Same eyes, now with a body.') + say('I’m the boopis bot. I make your bots, hand them work, and tell you what it cost. Shall we build your team?') + say('Whenever you’re ready.');
      return head() + time + say('Hi again. Same eyes, now with a body.') + say('I’m the boopis bot. I make your bots, hand them work, and tell you what it cost. Shall we build your team?') +
        kit.html.askCard({ variant: 'choices', heading: true, ask: 'Build your team now?', something: false, choices: [{ label: 'Yes, let’s go', hint: 'about two minutes', value: 'yes' }, { label: 'Tell me what bots are first', value: 'what' }, { label: 'Later', hint: 'I’ll be here, in Bots', value: 'later' }], attrs: { 'data-ob': 'greet' } });
    case 'what':
      return time + you(S.you) + say('A bot is a teammate with one job. It works on its own computer, on its own time, and asks you before anything your rules name.') + say('Here are three I could make for you:') +
        kit.html.tiles({ variant: 'bots', label: 'Three bots I could make', tiles: EXAMPLES.map((b): Tile => ({ label: b.job, value: b.id, leadHTML: orbOf(b, 40, true) })), action: { label: 'Got it', value: 'got' }, note: 'Yours get their own jobs next', attrs: { 'data-ob': 'what' } });
    case 'goals': {
      const free = GOALS.filter((g) => g.bot && !S.goals.includes(g.label)).map((g) => orbOf(g.bot as { id: string; color: string; shape: string }, 24, true)).join('');
      return time + you(S.you) + say('So what should your bots work on first?') +
        kit.html.tiles({ label: 'What your bots work on first', head: 'Pick up to three. Each pick gets a bot.', headEndHTML: free, max: 3, action: { label: 'Next', on: S.goals.length > 0, value: 'next' },
          tiles: GOALS.map((g): Tile => ({ label: g.label, value: g.label, icon: g.icon, chosen: S.goals.includes(g.label), ...(g.bot ? { colour: g.bot.color, leadHTML: orbOf(g.bot, 24, true) } : {}) })), attrs: { 'data-ob': 'goals' } });
    }
    case 'place': {
      S.places = await src.places();
      const box = data().places?.list.get().find((p) => p.kind === 'container');
      const lead = time + you(S.you) + say('Good picks. Your bots need a computer to work on. Where should it be?');
      /* the three places as equals and Later; a pick opens its setup under the tiles (stories 8a to 8g) */
      if (data().places) return lead + '<div data-ob="place" style="display: flex; flex-direction: column; gap: var(--sp-3); width: 100%;">' + kindTiles(S.kind ?? undefined) +
        (S.kind === 'here' && box ? setupCard(box) : S.kind === 'server' || S.kind === 'yours' ? otherCard(S.kind) : laterRow) + '</div>';
      return lead +
        kit.html.askCard({ variant: 'choices', heading: true, ask: 'Where should your bots work?', something: false, foot: 'Change it any time in Settings, Bots.', choices: S.places.map((p) => ({ label: p.label, hint: p.hint, value: p.id })), attrs: { 'data-ob': 'place' } });
    }
    case 'name': {
      S.names = await src.names();
      const p = src.setup.get();
      const line = p ? setupLine(p) : '';
      const choices = [...(S.names.full ? [{ label: S.names.full, hint: 'your name on this computer', value: 'full' }] : []), ...(S.names.login ? [{ label: S.names.login, hint: 'your login name', value: 'login' }] : []),
        { label: 'Something else', value: 'else' }, { label: 'Don’t use a name', value: 'none' }];
      return time + you(S.you) + (p ? say('Setting it up in the background; I’ll tell you when it’s ready.') + line : '') + say(p ? 'While it does, what should I call you?' : 'What should I call you?') +
        kit.html.askCard({ variant: 'choices', heading: true, ask: 'What should I call you?', something: false, foot: 'Your bots use it too. Change it in Settings, Bots.', choices, attrs: { 'data-ob': 'name' } });
    }
    case 'team': return teamExchange(src, time, redraw);
    case 'rules': {
      await readRules();
      const on = S.rules.filter((r) => r.enabled).length;
      const rows = S.rules.map((r) => ruleRow({ key: r.id, text: r.text, enabled: r.enabled }));
      return time + you(S.you) + say('Before they start: these are the things every bot asks you about first. Keep, edit or remove any of them.') +
        kit.html.askCard({ variant: 'form', state: 'asked', who: 'Your approval rules, for every bot', lead: '<span class="hx-ob__glyph" aria-hidden="true">' + icon('shield', { size: 's' }) + '</span>', word: { text: String(on) + ' on' }, ask: 'Your bots ask you before',
          fields: S.rules.length ? kit.html.card({ variant: 'settings', rows, attrs: { 'data-mark-reveal': 'hover' } }) : kit.html.emptyState({ text: 'No rules yet.' }), effect: BUILT_IN,
          answers: [{ label: 'Keep these rules', primary: true, value: 'keep' }, { label: 'Add a rule', value: 'add' }, { label: 'Open in Settings', value: 'settings' }], attrs: { 'data-ob': 'rules' } });
    }
    case 'built':
      if (!S.rules.length) await readRules();
      /* O-B08: the receipts (the rules kept, the team built, with Undo), and the bot says where they are; the next exchange follows */
      return time + you(S.you) + kit.html.systemLine({ icon: 'check', text: 'Kept: ' + String(S.rules.length) + ' approval rules for every bot' }) +
        (S.built ? kit.html.systemLine({ icon: 'check', text: S.built, action: 'Undo', attrs: { 'data-ob-act': 'undo' } }) : '') + say(S.plan ? 'They’re ready. They’re in your sidebar, under me.' : 'You and me, then. Make a bot any time with +.');
    case 'reach':
      return time + say('You don’t need this window open to keep up with your bots.') +
        kit.html.askCard({ variant: 'form', state: 'asked', who: 'Keeping up without this window', lead: kit.html.avatar({ variant: 'logomark', label: 'boopis' }), word: { text: '' }, ask: '',
          fields: kit.html.card({ variant: 'settings', rows: [{ label: 'The dock, in Sessions', sub: 'Your bots under the composer while you work in a session.', control: kit.html.button({ label: 'Show me', variant: 'ghost', size: 28, attrs: { 'data-ob-act': 'dock' } }) }] }),
          answers: [{ label: 'Done with this', primary: true, value: 'done' }, { label: 'Skip', value: 'skip', end: true, ghost: true }], attrs: { 'data-ob': 'reach' } });
  }
}
/* O-B05's download (L-onboard-1): the boopis bot at work beside a real bar and its size; drawn once, then moved in place (followSetup) */
const BOOPIS = { id: 'boopis', name: 'boopis', state: 'working', attention: null } as never;
/** the boopis bot as its chat's head draws it, at `size` (asleep for the hand-off's morph, which wakes it): what the morph grows (session/new.ts) */
export const boopisOrb = (size: number, state = 'idle'): string => kit.html.avatar({ bot: { id: 'boopis', name: 'boopis', state, attention: null } as never, size, ink: true });
const gb = (p: { done: number; total: number }): string => (p.done / 1e9).toFixed(1) + ' of ' + (p.total / 1e9).toFixed(1) + ' GB';
const setupLine = (p: { label: string; done: number; total: number }): string => '<div class="hx-ob__setup" data-ob-setup>' +
  kit.html.statusLine({ kind: 'bot', bot: BOOPIS, phrase: p.label }) + kit.html.progress({ label: p.label, value: { read: p.done, total: p.total }, caption: gb(p) }) + '</div>';
/** move the drawn bar; false when there is none to move (the exchange is drawn again) */
function followSetup(box: HTMLElement, p: { label: string; done: number; total: number } | null): boolean {
  const bar = box.querySelector<HTMLElement>('[data-ob-setup] .k7-progress');
  if (!p || !bar) return false;
  kit.setProgress(bar, { read: p.done, total: p.total }, gb(p));
  return true;
}
/* O-B06: the team the bot proposed for the goals (a `teamPlans` plan: the kit's TeamPlan, built only by the owner's hold), then one connector
   its bots would use, from the store's collection */
let asks = 0;
async function teamExchange(src: OnboardingSource, time: string, redraw: () => void): Promise<string> {
  const plans = data().teamPlans;
  if (!S.plan && plans && !S.asking && !S.error) {
    const ask = S.asking = ++asks; S.proposing = null;
    const mine = (): boolean => S.asking === ask;   /* a propose a restart left behind changes nothing */
    src.propose(S.goals).then((h) => { if (mine()) S.plan = h; }, (e: unknown) => { if (mine()) S.error = reasonOf(e, 'hx.onboarding.propose'); }).finally(() => { if (mine()) { S.asking = 0; redraw(); } });
  }
  const list = plans && S.plan ? await plans.list().catch(() => [] as TeamPlan[]) : [];
  const plan: TeamPlan | null = S.plan ? list.find((p) => p.hash === latestOf(S.plan as string, list)) ?? null : null;
  const offer = await src.connector().catch(() => null);
  const greet = (S.name ? S.name + ' it is. ' : '') + 'Here’s a small team for ' + words(S.goals.map((g) => g.toLowerCase())) + '. Nothing is made until you hold the button.';
  const lead = kit.html.avatar({ variant: 'logomark', label: 'boopis' });
  /* while it builds, the bot says what it is making under the card (O-M4), its orb at work; the card's rows fill in as the host tells them */
  const building = plan?.state === 'applying' ? kit.html.statusLine({ kind: 'bot', bot: BOOPIS, phrase: buildPhrase(plan), attrs: { 'data-ob-build': '' } }) : '';
  return time + you(S.you) + say(greet) + (plan ? teamCard(plan, list, lead) + building : proposingCard(lead)) + (offer ? connectorCard(offer) : '');
}
/* the plan, as the host tells its build (team-card.ts, ADR-0069): its bots in their looks, each row where the apply is, the report, and a
   failed build's "Hold to try again" (team_plan_retry), followed to the plan that tries it as the same card */
function teamCard(plan: TeamPlan, list: readonly TeamPlan[], lead: string): string {
  const looks = GOALS.flatMap((g) => (g.bot ? [{ id: g.bot.id, name: g.bot.id, shape: g.bot.shape, color: g.bot.color }] : []));
  const b = planBody(plan, [...data().bots.snapshot().bots, ...looks], { canRetry: !!data().teamPlans?.retry });
  const failed = plan.state === 'failed', applying = plan.state === 'applying';
  const answers = failed ? [...(b.retry ? [{ label: RETRY_LABEL, primary: true, hold: true, value: 'retry' }] : plan.nothingLeft ? [{ label: 'Next', primary: true, value: 'onward' }] : []), { label: 'Just you and me', value: 'alone' }]
    : [{ label: 'Hold to build this team', primary: true, hold: true, value: 'build' }, { label: 'Change it', value: 'change' }, { label: 'Just you and me', value: 'alone' }];
  return kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead, word: b.word ?? { text: plan.state === 'proposed' ? 'nothing made yet' : applying ? 'making' : plan.state }, ask: plan.title,
    ...(failed ? { sub: b.sub } : {}), ...(b.countdown ? { countdown: b.countdown } : {}), fields: b.fields, answers, ...(applying || S.asking ? { busy: true } : {}), ...(S.error ? { error: S.error } : {}),
    attrs: { 'data-ob': 'team', 'data-key': 'plan-' + rootOf(plan, list), 'data-plan-hash': plan.hash, 'data-plan-state': plan.state } });
}
/** while the boopis bot puts the team together: its steps as the host tells them (propose-progress-event), or why it could not */
function proposingCard(lead: string): string {
  if (S.error) return kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead, word: { text: 'failed', tone: 'red' }, ask: S.error, answers: [{ label: 'Try again', primary: true, value: 'propose' }, { label: 'Just you and me', value: 'alone' }], attrs: { 'data-ob': 'team', 'data-key': 'proposing' } });
  const e = S.proposing, phrase = e?.state === 'tool' && e.tool ? e.tool + (e.detail ? ' · ' + e.detail : '') : 'Thinking';
  const line = kit.html.statusLine({ kind: 'bot', bot: { id: 'boopis', name: 'boopis', state: 'idle', attention: null }, phrase, attrs: { 'data-ob-propose': e?.state ?? 'asked' } });
  return kit.html.askCard({ variant: 'form', state: 'asked', who: 'Team plan', lead, word: { text: 'thinking' }, ask: 'Putting a team together.', fields: line, attrs: { 'data-ob': 'team', 'data-key': 'proposing' } });
}
const connectorCard = (offer: { id: string; name: string; why: string }): string => say('They can also use tools you already work in. Each one asks before it does anything.') +
  kit.html.askCard({ variant: 'form', state: 'asked', who: 'Optional, from the Store', lead: '', word: { text: '' }, ask: '', fields: '<div role="list">' + kit.html.listRow({ variant: 'item', title: offer.name, sub: offer.why, ...itemTile({ name: offer.name, collection: offer.id }), action: 'Add ' + offer.name, actionAttrs: { 'data-ob-act': 'connector', 'data-value': offer.id } }) + '</div>',
    foot: 'Asks before every change. Remove it any time in Settings, Connectors.', attrs: { 'data-ob': 'connector' } });

/** Later was pressed in this chat just now: its redraw is not a first open after Later (O-X04), and shows the one line after it */
let laterHere = false;
/** draw the bot's part into `box` (its chat's log), and answer what the person picks; `redraw` draws it again */
export function mountBotsPart(box: HTMLElement, o: { draft(text: string): void; redraw(): void }): void {
  const src = data().onboarding;
  if (!src) return;
  /* O-X04: after Later, or opened before the hand-off, the chat starts from the oo mark at its head, never from words nobody watched arrive */
  S.back = (ledger().bots === 'later' || !metBoopis()) && S.step === 'greet' && !laterHere;
  S.later = laterHere && S.step === 'greet';
  laterHere = false;
  let gone = false, seq = 0, drawn: BotsStep | null = null;
  const draw = async (): Promise<void> => {
    const n = ++seq;
    if (!S.resume && resumable()) S.resume = 'asked';
    const html = await exchange(src, () => { void draw(); });
    if (gone || !box.isConnected || n !== seq) return;
    /* where each free bot waits in the goals' head before a pick moves it (O-M7) */
    const waiting = new Map([...box.querySelectorAll<HTMLElement>('[data-ob="goals"] .k7-tiles__free [data-bot]')].map((e) => [e.dataset['bot'] ?? '', e.getBoundingClientRect()] as const));
    if (S.step !== 'team') clearRoom(box.parentElement);   /* the room the newborns were made leaves with the step (motion.ts makeRoom) */
    morph(box, html);   /* patched in place: an orb on show is never drawn again (the team's rows follow its build) */
    kit.wire(box);
    enter(box, drawn, waiting);
    drawn = S.step;
    /* O-X04: the mark at the head becomes the boopis bot after a beat, then it greets you as after the hand-off */
    const mark = S.back ? box.querySelector<HTMLElement>('.hx-ob__head .k7-logomark') : null;
    if (mark && !botsClock.hold) whenSeen(mark, () => gone || !mark.isConnected, () => {
      void morphMark(mark, boopisOrb).then(() => {
        if (gone) return;
        /* the mark has gone into the bot (its shrink and fade stay on it): its place is kept by an empty box of its size, so the greeting's
           head is drawn fresh where it stood, never the faded mark patched into it */
        const keep = document.createElement('div');   /* its layout size: the shrink is a transform */
        keep.setAttribute('aria-hidden', 'true'); keep.style.width = String(mark.offsetWidth) + 'px'; keep.style.height = String(mark.offsetHeight) + 'px';
        mark.replaceWith(keep);
        S.back = false; S.later = false; drawn = null; meetBoopis(); writeLedger({ bots: 'todo' }); void draw();
      });
    });
    followRows(box);
    const p = box.querySelector('[data-ob-propose] orb-avatar'), at = S.proposing?.state;
    if (p) followState(p, botState(at === 'tool' ? 'working' : 'thinking').reaction);
    /* after the build the bot goes on by itself: how to keep up without the window (O-B09) */
    if (S.step === 'built' && !botsClock.hold) window.setTimeout(() => { if (S.step === 'built' && !gone) next('reach', ''); }, 1600);
  };
  const next = (step: BotsStep, said: string): void => { S.step = step; S.you = said; S.error = ''; saveStep(step, { you: said, goals: S.goals, name: S.name, plan: S.plan }); void draw(); };
  const onTeam = (): void => { if (S.step === 'team') void draw(); };
  let seen = new Set<string>(), pairing: ReturnType<typeof openPair> | null = null;
  const stopPair = (): void => { pairing?.(); pairing = null; };
  /* the place is kept before the conversation goes on; a refusal is said and the card stays */
  const answerPlace = (id: string, label: string): void => {
    void Promise.resolve(src.answer('place', id)).then(() => next('name', label), (err: unknown) => { emit('hx:notify', { text: err instanceof Error ? err.message : 'That did not work' }); void draw(); });
  };
  /* the containers came up while their setup was open: that is the answer; any other change redraws the setup's state */
  const onPlaces = (): void => {
    if (S.step !== 'place' || !S.kind) return;
    const list = data().places?.list.get() ?? [];
    const c = list.find((p) => p.kind === 'container');
    if (S.kind === 'here') { if (c && ready(c)) { S.kind = null; answerPlace(c.id, c.label); } else void draw(); return; }
    /* a server or a computer of yours that came while its setup was open, and answers, is the answer */
    const fresh = list.find((p) => p.kind === 'server' && !seen.has(p.id) && p.state === 'ok' && (S.kind === 'yours') === !!p.yours);
    if (fresh) { S.kind = null; stopPair(); answerPlace(fresh.id, fresh.label); }
  };
  const offs = [src.setup.subscribe((p) => { if (S.step === 'name' && !followSetup(box, p)) void draw(); }), followBuild(data().teamPlans, onTeam), data().teamPlans?.subscribe(onTeam), data().places?.list.subscribe(onPlaces),
    src.proposing?.((e) => { S.proposing = e; onTeam(); }), data().bots.subscribe((ev) => { if (ev.type === 'bot-created' && S.step === 'team') newborn(ev.bot); })];
  new MutationObserver(() => { if (!box.isConnected) { gone = true; for (const f of offs) f?.(); } }).observe(box.parentElement ?? box, { childList: true });
  /* O-M7: the free bots look where the pointer is over the goals, and back when it leaves them */
  box.addEventListener('pointerover', (e) => {
    if (!(e.target as Element).closest('[data-ob="goals"] .k7-tiles__tile')) return;
    for (const o of box.querySelectorAll('[data-ob="goals"] .k7-tiles__free orb-avatar')) oc(o, 'lookAt', e.clientX, e.clientY);
  });
  box.addEventListener('pointerout', (e) => {
    const to = e.relatedTarget as Element | null;
    if (!(e.target as Element).closest('[data-ob="goals"] .k7-tiles__tile') || to?.closest('[data-ob="goals"] .k7-tiles__tile')) return;
    for (const o of box.querySelectorAll('[data-ob="goals"] .k7-tiles__free orb-avatar')) oc(o, 'lookAt');
  });
  box.addEventListener('ui:change', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-ob="goals"]')) { const v = (e as CustomEvent<{ value: string }>).detail.value as string; S.goals = S.goals.includes(v) ? S.goals.filter((g) => g !== v) : [...S.goals, v]; void draw(); }   /* its bot leaves the head for its tile (O-M7) */
    const sw = t.closest<HTMLElement>('[data-rule-switch]');
    if (sw && data().rules) { const id = sw.dataset['ruleSwitch'] ?? ''; void data().rules?.get().then((v) => data().rules?.setEnabled(id, !!(e as CustomEvent<{ value: boolean }>).detail.value, v.revision)).catch(() => undefined); }
  });
  box.addEventListener('click', (e) => {
    const t = e.target as Element;
    const ch = t.closest<HTMLElement>('.k7-ask__choice');
    const card = t.closest<HTMLElement>('[data-ob]')?.dataset['ob'];
    const label = ch?.querySelector('.k7-ask__label')?.textContent ?? '';
    const v = ch?.dataset['value'] ?? t.closest<HTMLElement>('[data-value]')?.dataset['value'] ?? '';
    if (card === 'resume' && ch) {
      resumeAsked = true; S.resume = v === 'later' ? 'later' : null;
      if (v === 'later') { laterHere = true; writeLedger({ bots: 'later' }); void draw(); o.redraw(); return; }
      if (v === 'again') { restartBots(); void draw(); return; }
      const a = savedAnswers(); Object.assign(S, { goals: a.goals ?? [], name: a.name ?? null, plan: a.plan ?? null }); next(stoppedAt() ?? 'greet', a.you ?? ''); return;
    }
    if (card === 'greet' && ch) { if (v === 'later') { laterHere = true; S.later = true; writeLedger({ bots: 'later' }); void draw(); o.redraw(); return; } next(v === 'what' ? 'what' : 'goals', label); return; }
    if (card === 'what' && t.closest('[data-tiles-act]')) { next('goals', 'Got it'); return; }
    if (card === 'goals' && t.closest('[data-tiles-act]:not([aria-disabled="true"])')) { void src.answer('goals', S.goals); next('place', S.goals.join(', ')); return; }
    if (card === 'place' && ch) {
      answerPlace(v, label); return;
    }
    if (card === 'place' && !ch) {
      const k = t.closest<HTMLElement>('[data-lab-kinds] [data-value]')?.dataset['value'];
      if (k === 'here' || k === 'server' || k === 'yours') {
        stopPair(); S.kind = k === S.kind ? null : k; seen = new Set((data().places?.list.get() ?? []).map((p) => p.id));
        const c = data().places?.list.get().find((p) => p.kind === 'container');
        if (S.kind === 'here' && c && ready(c)) { S.kind = null; answerPlace(c.id, c.label); return; }
        const places = data().places;
        if (S.kind === 'yours' && places) pairing = openPair(places, true);
        void draw(); return;
      }
      if (v === 'later') { stopPair(); S.kind = null; next('name', 'Later'); return; }
    }
    if (card === 'place-setup') {
      const act = t.closest<HTMLElement>('[data-computer]')?.dataset['computer'];
      if (act === 'install') void data().places?.installRuntime().catch((err: unknown) => { emit('hx:notify', { text: err instanceof Error ? err.message : 'That did not work' }); });
      else if (act === 'check') void data().places?.checkRuntime().catch(() => undefined);
      else if (v === 'later') { stopPair(); S.kind = null; next('name', 'Later'); }
      else if (v === 'check') { const pl = data().places; if (pl) openAddServer(pl, undefined, box.querySelector<HTMLInputElement>('[data-ob-host]')?.value ?? ''); }
      else if (t.closest('[data-pair-other]')) pairing?.other();
      return;
    }
    if (card === 'name' && ch) {
      if (v === 'else') { o.draft(''); return; }
      S.name = v === 'full' ? S.names.full : v === 'login' ? S.names.login : null;
      void src.answer('name', S.name ?? ''); next('team', S.name ?? label); return;
    }
    if (card === 'connector' && t.closest('[data-ob-act="connector"]')) { emit('hx:open-settings', { section: 'connectors', from: 'first-run' }); return; }
    if (card === 'team') {
      if (v === 'alone') { next('rules', 'Just you and me'); return; }
      if (v === 'change') { o.draft('Change the team: '); return; }
      if (v === 'propose') { S.error = ''; void draw(); return; }
      if (v === 'onward') { next('rules', 'Next'); return; }
    }
    if (card === 'rules') {
      if (v === 'keep') { next('built', 'Keep these rules'); return; }
      if (v === 'add' || v === 'settings' || t.closest('[data-rule-edit], [data-rule-remove]')) { emit('hx:open-settings', { section: 'approvals', from: 'first-run' }); return; }
    }
    if (t.closest('[data-ob-act="undo"]') && S.plan && data().teamPlans) { void data().teamPlans?.undo(S.plan).catch(() => undefined); return; }
    if (card === 'reach') {
      if (t.closest('[data-ob-act="dock"]')) { emit('hx:state', { tab: 'session' } as never); return; }
      if (v === 'done' || v === 'skip') { finish(); o.redraw(); }
    }
  });
  /* the team is built by the owner's hold on the plan's primary (ui:commit), never by a click */
  box.addEventListener('ui:commit', (e) => {
    const card = (e.target as Element).closest<HTMLElement>('[data-ob="team"][data-plan-hash]'), plans = data().teamPlans;
    const hash = card?.dataset['planHash'], retry = card?.dataset['planState'] === 'failed';
    if (!hash || !plans || (retry && !plans.retry)) return;
    S.error = '';
    (retry ? plans.retry?.(hash) : plans.apply(hash))?.then((p) => {
      if (p.hash !== hash) noteSuccessor(hash, p.hash);
      S.plan = p.hash;
      if (p.state !== 'applied') { void draw(); return; }   /* the card says what was made and what was not (the host's report) */
      saveAnswers({ planHash: p.hash });   /* the plan is chosen once it is built: O-X01's receipt names it, by what the host calls it then */
      S.built = 'Built at ' + hhmm(botsClock.now()) + ': ' + (p.result?.summary || p.report || p.title);
      void landedAll().then(() => { next('rules', retry ? RETRY_LABEL : 'Hold to build this team'); });   /* what comes next is drawn once the last newborn has landed, never under it */
    }, (err: unknown) => { S.error = reasonOf(err, 'hx.team.plan'); void draw(); });
  });
  void draw();
}
/** O-M4: a bot the build made comes to its sidebar row (bots/index.ts has drawn it) from above the composer, looking at the boopis bot */
function newborn(b: Bot): void {
  const row = document.querySelector<HTMLElement>('#hx-list-bots [data-kit~="ListRow"][data-value="' + CSS.escape(b.id) + '"]');
  if (row) void assemble(row, (size) => kit.html.avatar({ bot: b, size }), document.querySelector('#hx-view-bots .bt-composer-zone'), document.querySelector('#hx-list-bots [data-value="boopis"] orb-avatar'), document.querySelector<HTMLElement>('#hx-view-bots .bt-scroll'));
}
/** what a step brings on screen as it comes (the clips' motion): the greeting after the hand-off, the example bots waking, a pick's flight */
function enter(box: HTMLElement, was: BotsStep | null, waiting: ReadonlyMap<string, DOMRect>): void {
  if (S.step === 'greet' && was === null) landed(box.querySelector('.hx-ob__head .k7-avatar'), [...box.querySelectorAll<HTMLElement>('.hx-ob__head > p, :scope > .k7-time, :scope > [data-kit~="Bubble"], :scope > [data-ob="greet"]')]);
  const what = box.querySelector<HTMLElement>('[data-ob="what"]');
  if (S.step === 'what' && was !== 'what' && what) wakeTeam(what);
  for (const [id, from] of waiting) {
    const to = box.querySelector<HTMLElement>('[data-ob="goals"] .k7-tiles__tile[aria-pressed="true"] [data-bot="' + CSS.escape(id) + '"]');
    if (to) flyIn(to, from);
  }
}
/** `then` once `el` is on screen (its view is the active one and the window is shown) and has stood a hold there: the mark's morph is
    never played where nobody sees it (a view drawn behind another, a hidden window); `stop` ends the wait */
function whenSeen(el: HTMLElement, stop: () => boolean, then: () => void): void {
  const seen = (): boolean => el.isConnected && !!el.closest('.hx-view.is-active') && document.visibilityState !== 'hidden' && el.getBoundingClientRect().width > 0;
  const wait = (): void => {
    if (stop()) return;
    if (!seen()) { window.setTimeout(wait, tokenMs('--dur-3', 300)); return; }
    window.setTimeout(() => { if (stop()) return; if (seen()) then(); else wait(); }, tokenMs('--dur-hold', 1000));
  };
  wait();
}
/** the bot's part is over: the chat is the bot's own from here */
function finish(): void { writeLedger({ bots: 'done' }); saveStep(null); }
/** the hand-off and Settings › General's "Start": the Bots tab opens on the boopis bot, whose chat starts the part */
export function startBotsPart(): void {
  if (!data().onboarding) return;
  if (ledger().bots === 'done') writeLedger({ bots: 'todo' });
  if (ledger().bots === 'later') writeLedger({ bots: 'todo' });
  restartBots();
  emit('hx:bot-select', { id: 'boopis', from: 'first-run' });
}
