/* The first run's part (d), the boopis bot in its own chat (boards O-B01 to O-B09; O01's "(d) Bots"): Grok-style choice cards, one exchange
   at a time, drawn into the boopis bot's chat while its part is not done. Only where the host keeps these answers and the bot acts on them
   (`DataProvider.onboarding`): every provider lacks it today, so this stays hidden (REPASS rule 2). What exists elsewhere is used as it is:
   the team the bot proposes is a `teamPlans` plan, applied by the owner's hold (the kit's TeamPlan, 6e); the rules are Settings ›
   Approvals' rules for every bot, in its parts (rule-parts.ts); the dock is the app's own.

   The owner's decisions win over the boards (27 November): only the owner's Approvals list asks (bots have no asks of their own), paying
   with a saved card is a built-in protection, and there is no spending cap by default. */
import { botState, followState, kit, oc } from '@boopis/ui';
import type { Tile } from '@boopis/ui';
import { data } from '../../data';
import type { Bot, OnboardingSource } from '../../data';
import { emit } from '../../core/bus';
import { ledger, meetBoopis, metBoopis, saveAnswers, savedAnswers, savedStep, saveStep, writeLedger } from './ledger';
import { refreshPlanTitle, resumeReceipts } from './ledger-pages';
import { openAddServer } from '../settings/computer-setup';
import { openPair } from '../settings/computer-pair-flow';
import { kindTiles, laterRow, otherCard, ready, setupCard } from './place';
import { morph } from '../../core/morph';
import { assemble, clearRoom, flyIn, landed, landedAll, morphMark, wakeTeam } from './motion';
import { tokenMs } from '../../core/dom';
import { reasonOf } from '../../core/reason';
import { followBuild, followRows, noteSuccessor, RETRY_LABEL } from '../bots/team-card';
import { BOOPIS, botsClock, EXAMPLES, GOALS, hhmm, S, say, you, type BotsStep } from './chat-state';
import { builtExchange, rulesExchange, teamExchange } from './team-step';
import { keepHeld, signature, stage } from './stage';

export { botsClock, type BotsStep };
/** start the bot's part over from its greeting (Settings › General's "Start", the hand-off) */
export function restartBots(step: BotsStep = 'greet'): void {
  drawn = null;
  Object.assign(S, { step, you: '', goals: [], name: null, plan: null, built: '', made: [], building: false, kind: null, error: '', asking: 0, proposing: null, later: false, resume: null });
  saveStep(null, { goals: [], name: null, plan: null, planHash: null });   /* the plan and the name are asked again: the receipt keeps only the model */
}
/** the lab's way to put the conversation at a step with the board's answers */
export function botsAt(step: BotsStep, o: Partial<Pick<typeof S, 'you' | 'goals' | 'name' | 'plan' | 'built' | 'made' | 'building'>> & { later?: boolean; resume?: boolean } = {}): void {
  drawn = null; Object.assign(S, { step, error: '', asking: 0, proposing: null, later: false, resume: null, made: [], building: false }, o, { resume: null }); laterHere = !!o.later; resumeAsked = !o.resume;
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
/* an example bot: at rest at the home angle, or alive where it moves (O-M3's wake, O-M7's free bots and their flight) */
const orbOf = (b: { id: string; color: string; shape: string }, size: number, live = false): string => kit.html.avatar({ bot: { id: b.id, name: b.id, color: b.color, shape: b.shape, state: 'idle', attention: null } as never, size, ...(live ? {} : { still: true }) });
/** the head of the bot's chat where the first run starts (O-B01, O01's morph lands here): its orb at 64, alive, its name, what it is */
function head(): string {
  return '<div class="hx-ob__head">' + kit.html.avatar({ bot: { id: 'boopis', name: 'boopis', state: 'idle', attention: null } as never, size: 64, ink: true }) +
    '<p class="k7-type-l hx-ob__name">boopis</p><p class="k7-type-xs hx-ob__what">Your main bot. It makes and runs the others.</p></div>';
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
    case 'rules': return rulesExchange(time);
    case 'built': return builtExchange(time);
    case 'reach':
      return time + say('You don’t need this window open to keep up with your bots.') +
        kit.html.askCard({ variant: 'form', state: 'asked', who: 'Keeping up without this window', lead: kit.html.avatar({ variant: 'logomark', label: 'boopis' }), word: { text: '' }, ask: '',
          fields: kit.html.card({ variant: 'settings', rows: [{ label: 'The dock, in Sessions', sub: 'Your bots under the composer while you work in a session.', control: kit.html.button({ label: 'Show me', variant: 'ghost', size: 28, attrs: { 'data-ob-act': 'dock' } }) }] }),
          answers: [{ label: 'Done with this', primary: true, value: 'done' }, { label: 'Skip', value: 'skip', end: true, ghost: true }], attrs: { 'data-ob': 'reach' } });
  }
}
/* O-B05's download (L-onboard-1): the boopis bot at work beside a real bar and its size; drawn once, then moved in place (followSetup) */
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
/** Later was pressed in this chat just now: its redraw is not a first open after Later (O-X04), and shows the one line after it */
let laterHere = false;
/** the step whose exchange has arrived: the chat opened again shows it as it stands, never arriving a second time */
let drawn: BotsStep | null = null;
/** draw the bot's part into `box` (its chat's log), and answer what the person picks; `redraw` draws it again */
export function mountBotsPart(box: HTMLElement, o: { draft(text: string): void; redraw(): void }): void {
  const src = data().onboarding;
  if (!src) return;
  /* O-X04: after Later, or opened before the hand-off, the chat starts from the oo mark at its head, never from words nobody watched arrive */
  S.back = (ledger().bots === 'later' || !metBoopis()) && S.step === 'greet' && !laterHere;
  S.later = laterHere && S.step === 'greet';
  laterHere = false;
  let gone = false, seq = 0, opened = false;
  const draw = async (): Promise<void> => {
    const n = ++seq;
    if (!S.resume && resumable()) S.resume = 'asked';
    const html = await exchange(src, () => { void draw(); });
    if (gone || !box.isConnected || n !== seq) return;
    /* where each free bot waits in the goals' head before a pick moves it (O-M7) */
    const waiting = new Map([...box.querySelectorAll<HTMLElement>('[data-ob="goals"] .k7-tiles__free [data-bot]')].map((e) => [e.dataset['bot'] ?? '', e.getBoundingClientRect()] as const));
    if (S.step !== 'built') clearRoom(box.parentElement);   /* the room the newborns were made leaves with the step (motion.ts makeRoom) */
    const had = new Set([...box.children].map(signature));
    if (drawn !== S.step) box.replaceChildren();   /* a new exchange is drawn fresh: patched over the last, it kept the old card's styles */
    morph(box, html);   /* patched in place: an orb on show is never drawn again (the team's rows follow its build) */
    kit.wire(box); keepHeld(box);
    const again = !opened && drawn === S.step; opened = true;   /* opened again on a step that has arrived: it stands as it is */
    const arrived = enter(box, drawn, waiting, again ? new Set([...box.children].map(signature)) : had);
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
    /* once the receipts have arrived the bot goes on by itself: how to keep up without the window (O-B09) */
    if (S.step === 'built' && !S.building && !botsClock.hold) void arrived.then(() => { window.setTimeout(() => { if (S.step === 'built' && !S.building && !gone) next('reach', ''); }, tokenMs('--dur-hold', 1000)); });
  };
  const next = (step: BotsStep, said: string): void => { S.step = step; S.you = said; S.error = ''; saveStep(step, { you: said, goals: S.goals, name: S.name, plan: S.plan }); void draw(); };
  const onTeam = (): void => { if (S.step === 'team' || (S.step === 'built' && S.building)) void draw(); };
  /* O-M4: the team is made once the rules are kept (the hold took the plan); a failure is the plan's card with the host's report, nothing goes on */
  let born: string[] = [];
  const build = (hash: string, retry: boolean): void => {
    const plans = data().teamPlans;
    if (!plans || (retry && !plans.retry)) return;
    S.error = ''; S.building = true; S.made = []; born = []; void draw();
    (retry ? plans.retry?.(hash) : plans.apply(hash))?.then((p) => {
      if (p.hash !== hash) noteSuccessor(hash, p.hash);
      S.plan = p.hash;
      if (p.state !== 'applied') { void draw(); return; }   /* the card says what was made and what was not (the host's report) */
      saveAnswers({ planHash: p.hash });   /* the plan is chosen once it is built: O-X01's receipt names it, by what the host calls it then */
      const named = (p.result?.done ?? []).flatMap((d) => (d.kind === 'create_bot' && d.state === 'made' && d.name ? [d.name] : []));
      S.made = named.length ? named : born;
      S.built = 'Built at ' + hhmm(botsClock.now()) + ': ' + (p.result?.summary || p.report || p.title);
      void landedAll().then(() => { S.building = false; void draw(); });   /* the receipts come once the last newborn has landed, never under it */
    }, (err: unknown) => { S.error = reasonOf(err, 'hx.team.plan'); void draw(); });
  };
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
    src.proposing?.((e) => { S.proposing = e; onTeam(); }), data().bots.subscribe((ev) => { if (ev.type === 'bot-created' && S.step === 'built' && S.building) { born.push(ev.bot.name); newborn(ev.bot); } })];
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
      const a = savedAnswers(), at = stoppedAt() ?? 'greet'; Object.assign(S, { goals: a.goals ?? [], name: a.name ?? null, plan: a.plan ?? null });
      next(at === 'built' && !a.planHash && S.plan ? 'rules' : at, a.you ?? ''); return;   /* a build that never finished is asked from the rules again */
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
    if (card === 'team' && S.step === 'built') { builtAnswer(v); return; }
    if (card === 'team') {
      if (v === 'alone') { S.plan = null; next('rules', 'Just you and me'); return; }
      if (v === 'change') { o.draft('Change the team: '); return; }
      if (v === 'propose') { S.error = ''; void draw(); return; }
    }
    if (card === 'rules') {
      if (v === 'keep') { next('built', 'Keep these rules'); if (S.plan) build(S.plan, false); return; }
      if (v === 'add' || v === 'settings' || t.closest('[data-rule-edit], [data-rule-remove]')) { emit('hx:open-settings', { section: 'approvals', from: 'first-run' }); return; }
    }
    if (t.closest('[data-ob-act="undo"]') && S.plan && data().teamPlans) { void data().teamPlans?.undo(S.plan).catch(() => undefined); return; }
    if (card === 'reach') {
      if (t.closest('[data-ob-act="dock"]')) { emit('hx:state', { tab: 'session' } as never); return; }
      if (v === 'done' || v === 'skip') { finish(); o.redraw(); }
    }
  });
  /* a build that failed: Just you and me takes back what it made (the plan's own undo), Next goes on where nothing was left to make */
  const builtAnswer = (v: string): void => {
    const plans = data().teamPlans, hash = S.plan, made = (S.made.length || born.length) > 0;
    const alone = (): void => { S.plan = null; S.building = false; S.built = ''; S.made = []; S.error = ''; void draw(); };
    if (v === 'onward') { S.building = false; void draw(); return; }
    if (v !== 'alone') return;
    if (!plans || !hash || !made) { alone(); return; }
    void plans.undo(hash).then(alone, (err: unknown) => { S.error = reasonOf(err, 'hx.team.plan'); void draw(); });
  };
  /* the team is the owner's hold on the plan's primary (ui:commit), never a click: the hold takes the plan, and the rules come before it is made */
  box.addEventListener('ui:commit', (e) => {
    const card = (e.target as Element).closest<HTMLElement>('[data-ob="team"][data-plan-hash]'), hash = card?.dataset['planHash'];
    if (!hash || !data().teamPlans) return;
    const failed = card?.dataset['planState'] === 'failed';
    if (S.step === 'team' && !failed) { S.plan = hash; next('rules', 'Hold to build this team'); return; }
    if (failed) S.you = RETRY_LABEL;
    if (S.step !== 'built') { S.step = 'built'; saveStep('built', { you: S.you, goals: S.goals, name: S.name, plan: S.plan }); }
    build(hash, failed);
  });
  void draw();
}
/** O-M4: a bot the build made comes to its sidebar row (bots/index.ts has drawn it) from above the composer, looking at the boopis bot */
function newborn(b: Bot): void {
  const row = document.querySelector<HTMLElement>('#hx-list-bots [data-kit~="ListRow"][data-value="' + CSS.escape(b.id) + '"]');
  if (row) void assemble(row, (size) => kit.html.avatar({ bot: b, size }), document.querySelector('#hx-view-bots .bt-composer-zone'), document.querySelector('#hx-list-bots [data-value="boopis"] orb-avatar'), document.querySelector<HTMLElement>('#hx-view-bots .bt-scroll'));
}
/** what a step brings on screen as it comes (the clips' motion): the greeting after the hand-off; every other exchange staged (stage.ts), and
    within a step only what is new in it; the example bots waking once their card is there, a pick's flight. Resolves once it has all arrived */
function enter(box: HTMLElement, was: BotsStep | null, waiting: ReadonlyMap<string, DOMRect>, had: ReadonlySet<string>): Promise<void> {
  for (const [id, from] of waiting) {
    const to = box.querySelector<HTMLElement>('[data-ob="goals"] .k7-tiles__tile[aria-pressed="true"] [data-bot="' + CSS.escape(id) + '"]');
    if (to) flyIn(to, from);
  }
  if (S.step === 'greet' && was === null && landed(box.querySelector('.hx-ob__head .k7-avatar'), [...box.querySelectorAll<HTMLElement>('.hx-ob__head > p, :scope > .k7-time, :scope > [data-kit~="Bubble"], :scope > [data-ob="greet"]')])) return Promise.resolve();
  const parts = [...box.children].filter((c): c is HTMLElement => c instanceof HTMLElement && (was !== S.step || !had.has(signature(c))));
  const arrived = botsClock.hold ? Promise.resolve() : stage(parts), what = box.querySelector<HTMLElement>('[data-ob="what"]');
  if (S.step === 'what' && was !== 'what' && what) void arrived.then(() => { window.setTimeout(() => { if (what.isConnected) wakeTeam(what); }, tokenMs('--dur-3', 300)); });
  return arrived;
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
