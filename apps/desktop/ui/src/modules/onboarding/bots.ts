/* The first run's part (d), the boopis bot in its own chat (boards O-B01 to O-B09; O01's "(d) Bots"): Grok-style choice cards, drawn into
   the boopis bot's chat while its part is not done. A chat keeps what was said (the owner, 15 December): each exchange answered stays in
   the thread, its card collapsed to the answer given, and the next is added under it; the thread is kept in the record, so the app opened
   again shows it as it stood. Only where the host keeps these answers and the bot acts on them
   (`DataProvider.onboarding`): every provider lacks it today, so this stays hidden (REPASS rule 2). What exists elsewhere is used as it is:
   the team the bot proposes is a `teamPlans` plan, applied by the owner's hold (the kit's TeamPlan, 6e); the dock is the app's own.

   The owner's decisions win over the boards (27 November): only the owner's Approvals list asks (bots have no asks of their own), paying
   with a saved card is a built-in protection, and there is no spending cap by default. On 15 December the first run lost its rules step:
   the bots work on computers of their own, so the hold on the plan makes the team at once (Settings › Approvals keeps the rules). */
import { botState, followState, kit, oc } from '@boopis/ui';
import { data } from '../../data';
import type { Bot, TeamPlan } from '../../data';
import { emit } from '../../core/bus';
import { ledger, meetBoopis, metBoopis, saveAnswers, savedAnswers, savedStep, saveStep, writeLedger } from './ledger';
import type { Answers } from './ledger';
import { followSetup } from './setup-line';
import { openAddServer } from '../settings/computer-setup';
import { openPair } from '../settings/computer-pair-flow';
import { ready } from './place';
import { morph } from '../../core/morph';
import { clearRoom, landedAll, morphMark } from './motion';
import { tokenMs } from '../../core/dom';
import { reasonOf } from '../../core/reason';
import { followBuild, followRows, noteSuccessor, RETRY_LABEL } from '../bots/team-card';
import { exchange, pastHTML } from './exchange';
import { botsClock, hhmm, S, said, savedBeside, savedPast, savePast, since, undoable, words, type BotsStep, type Said } from './chat-state';
import { BUILD_LABEL, moveFailed, proposed } from './team-step';
import { addInChat, againInChat, checkKept, drawRowWith } from './add-step';
import { botWork } from '../bots/orbs';
import { keepHeld, signature } from './stage';
import { atEnd, enter, foldIn, intoView, liveIntoView, toEnd, whenSeen } from './thread-view';
import { arrive, heldBack, holdBack, letGo } from './newborns';

export { botsClock, type BotsStep };
export { botsAsking, firstRunPlan } from './chat-state';
/** start the bot's part over from its greeting (Settings › General's "Start", the hand-off) */
export function restartBots(step: BotsStep = 'greet'): void {
  drawn = null;
  Object.assign(S, { step, you: '', goals: [], name: null, plan: null, built: '', made: [], building: false, kind: null, error: '', asking: 0, proposing: null, later: false, resume: null, past: [], naming: false, placeId: null, waitPlace: null, seen: 0, note: '', conn: { state: 'idle', why: '' }, unfinished: [], changing: false, removing: false });
  saveStep(null, { goals: [], name: null, plan: null, planHash: null });   /* the plan and the name are asked again: the receipt keeps only the model */
  savePast();
}
/** the lab's way to put the conversation at a step with the board's answers */
export function botsAt(step: BotsStep, o: Partial<Pick<typeof S, 'you' | 'goals' | 'name' | 'plan' | 'built' | 'made' | 'building' | 'past'>> & { later?: boolean; resume?: boolean } = {}): void {
  drawn = null; Object.assign(S, { step, error: '', asking: 0, proposing: null, later: false, resume: null, made: [], building: false, built: '', past: [], naming: false, placeId: null, waitPlace: null, seen: 0, note: '', conn: { state: 'idle', why: '' }, unfinished: [], changing: false, removing: false }, o, { resume: null }); laterHere = !!o.later; resumeAsked = !o.resume;
  savePast();   /* the thread is the one given: nothing kept from before is drawn over it */
  meetBoopis();   /* the boards draw the chat after the hand-off */
}
/* O-X01 in the chat: asked once per launch, where the part stopped beyond its greeting in an earlier one (the step saved as it went) */
const STEPS: readonly BotsStep[] = ['greet', 'what', 'goals', 'place', 'name', 'team', 'built', 'reach'];
let resumeAsked = false;
/* an earlier build saved `rules` (the step the first run had between the hold and the build): it is the team again, or built where the
   plan was built (its hash is kept only then) */
const stepOf = (st: string | null, a: Answers): string | null => (st === 'rules' ? (a.planHash ? 'built' : 'team') : st);
const stoppedAt = (): BotsStep | null => { const st = stepOf(savedStep(), savedAnswers()) as BotsStep | null; return st && st !== 'greet' && STEPS.includes(st) ? st : null; };
const resumable = (): boolean => !resumeAsked && S.step === 'greet' && !S.back && !S.later && ledger().bots === 'todo' && !!stoppedAt() && !savedPast().length;

/** the boopis bot is not met yet (O-X04): its chat waits for the morph, and nothing typed there is sent */
export function boopisAwaited(b: Pick<Bot, 'id'>): boolean { return botsPartShown(b) && !metBoopis(); }
/** whether the bot's chat is the first run's now: the part exists and is not done */
export function botsPartShown(b: Pick<Bot, 'id'>): boolean {
  return b.id === 'boopis' && !!data().onboarding && ledger().bots !== 'done';
}
/** the part is over and its thread is kept: the boopis bot's chat still begins with it (a chat keeps what was said) */
export function botsThreadKept(b: Pick<Bot, 'id'>): boolean {
  return b.id === 'boopis' && !!data().onboarding && ledger().bots === 'done' && savedPast().length > 0;
}
/** the boopis bot as its chat's head draws it, at `size` (asleep for the hand-off's morph, which wakes it): what the morph grows (session/new.ts) */
export const boopisOrb = (size: number, state = 'idle'): string => kit.html.avatar({ bot: { id: 'boopis', name: 'boopis', state, attention: null } as never, size, ink: true });
/** Later was pressed in this chat just now: its redraw is not a first open after Later (O-X04), and shows the one line after it */
let laterHere = false;
/** the exchange that has arrived (its place in the thread and its step): the chat opened again shows it as it stands, never arriving again */
let drawn: string | null = null;
const keyNow = (): string => String(S.past.length) + ':' + S.step;
/** the thread kept in the record, where this launch has none yet: the chat opened again goes on where it stood, nothing played again */
function restore(): boolean {
  if (S.past.length || S.resume || S.back) return false;
  const kept = savedPast();
  if (!kept.length) return false;
  const k = savedBeside(); S.past = kept; S.placeId = k.placeId; S.waitPlace = k.waitPlace; S.seen = k.seen; S.conn = k.conn;
  if (ledger().bots === 'done') return true;
  const a = savedAnswers(), at = stoppedAt() ?? 'greet';
  Object.assign(S, { goals: a.goals ?? [], name: a.name ?? null, plan: a.plan ?? null, you: a.you ?? '' });
  /* where it stood: a build that failed is its card again (the host's report and the hold to try again), one still running its line */
  S.step = at; if (at === 'built' && a.planHash) S.plan = a.planHash;
  resumeAsked = true;
  return true;
}
/** draw the bot's part into `box` (its chat's log) and answer what the person picks; `redraw` draws the chat again; `place` puts an
    exchange added later at the thread's end (after anything said in the chat meanwhile), else it goes into `box` */
export function mountBotsPart(box: HTMLElement, o: { ask(): void; redraw(): void; place?(n: HTMLElement, seen?: number): void; count?(): number }): void {
  const src = data().onboarding;
  if (!src) return;
  /* O-X04: after Later, or opened before the hand-off, the chat starts from the oo mark at its head, never from words nobody watched arrive */
  S.back = (ledger().bots === 'later' || !metBoopis()) && S.step === 'greet' && !laterHere && !S.past.length && !savedPast().length;
  S.later = laterHere && S.step === 'greet';
  laterHere = false;
  if (restore()) drawn = keyNow();   /* the thread as it stood: shown at once */
  const keptAt = S.past.length;
  const done = (): boolean => ledger().bots === 'done';
  let gone = false, seq = 0, opened = false, cur: Said = said();
  /* one container per exchange, in the thread's order: `box` holds the first, each later one is put at the thread's end */
  const xs: HTMLElement[] = [box];
  const container = (i: number): { el: HTMLElement; fresh: boolean } => {
    const was = xs[i];
    if (was) return { el: was, fresh: !was.childElementCount };
    const el = document.createElement('div');
    el.className = 'hx-ob'; el.setAttribute('data-ob-x', String(i));
    /* the thread drawn again: its exchanges together under the first; an exchange added now goes at the thread's end */
    if (o.place) o.place(el, i > keptAt ? undefined : (S.past[i]?.seen ?? S.seen)); else box.append(el);
    xs[i] = el;
    return { el, fresh: true };
  };
  const draw = async (): Promise<void> => {
    const n = ++seq;
    if (!S.resume && resumable()) S.resume = 'asked';
    const c = said(), over = done();
    const html = over ? '' : await exchange(src, c, () => { void draw(); }) + (S.note ? kit.html.systemLine({ icon: 'check', text: (c.note = S.note) }) : '');
    if (gone || !box.isConnected || n !== seq) return;
    cur = c;
    /* where each free bot waits in the goals' head before a pick moves it (O-M7) */
    const waiting = new Map([...box.parentElement?.querySelectorAll<HTMLElement>('[data-ob="goals"] .k7-tiles__free [data-bot]') ?? []].map((e) => [e.dataset['bot'] ?? '', e.getBoundingClientRect()] as const));
    if (S.step !== 'built') clearRoom(box.parentElement);   /* the room the newborns were made leaves with the step (motion.ts makeRoom) */
    /* what was answered stays where it is: an exchange answered just now takes its answered form in place; one never drawn here (the
       thread opened again) is drawn at once, nothing arriving */
    const folding: Array<[HTMLElement, number]> = [];
    const fold = (el: HTMLElement, i: number): void => { const p = S.past[i]; if (!p) return; morph(el, pastHTML(p, i)); kit.wire(el); keepHeld(el); };
    S.past.forEach((_p, i) => {
      const x = container(i);
      const was = x.el.dataset['past'];
      if (was === '1') return;
      x.el.dataset['past'] = '1';
      if (was === 'redraw' || x.fresh || botsClock.hold || typeof x.el.animate !== 'function') fold(x.el, i); else folding.push([x.el, i]);   /* answered just now: it folds below; drawn again in place: not */
    });
    for (const extra of xs.splice(S.past.length + 1)) if (extra !== box) extra.remove();   /* started over */
    if (over) { if (xs[S.past.length] && xs[S.past.length] !== box) xs.pop()?.remove(); work(); if (!opened) { opened = true; toEnd(box); } return; }
    const x = container(S.past.length);
    delete x.el.dataset['past'];
    const key = keyNow(), had = new Set([...x.el.children].map(signature)), follow = atEnd(x.el);
    const again = !opened && drawn === key; opened = true;   /* opened again on an exchange that has arrived: it stands as it is */
    const patch = (): void => { morph(x.el, html); };   /* patched in place: an orb on show is never drawn again (the team's rows follow its build) */
    const lead = !x.fresh && drawn === key && !again ? foldIn(box, [x.el], patch) : (patch(), 0);   /* a part that goes fades where it stood, the rest glides */
    kit.wire(x.el); keepHeld(x.el);
    /* the card answered just now folds to its row, and the thread glides to where it now stands (the kit's flip: translate only) */
    if (folding.length) foldIn(box, folding.map(([el]) => el), () => { for (const [el, i] of folding) fold(el, i); });   /* its row comes once the card has gone */   /* before the next exchange is drawn */
    const arrived = enter(x.el, drawn === key || again ? 'same' : x.fresh || drawn === null ? 'new' : 'same', waiting, again ? new Set([...x.el.children].map(signature)) : had, lead);
    if (folding.length) void arrived.then(() => { liveIntoView(x.el); });   /* what the person still has to use, in view */
    const first = drawn !== key;
    drawn = key;
    if ((first && !again) || follow) intoView(x.el); else if (again) toEnd(x.el);   /* opened again: at its end, where what needs you is */   /* the newest exchange, and what grows in it while you read at the end, come into view */
    work();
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
        S.back = false; S.later = false; drawn = null; meetBoopis(); writeLedger({ bots: 'todo' }); box.replaceChildren(); void draw();
      });
    });
    followRows(x.el);
    const p = x.el.querySelector('[data-ob-propose] orb-avatar'), at = S.proposing?.state;
    if (p) followState(p, botState(at === 'tool' ? 'working' : 'thinking').reaction);
    /* once the receipts have arrived the bot goes on by itself: how to keep up without the window (O-B09) */
    if (S.step === 'built' && !S.building && !S.error && !botsClock.hold && !builtFailed(x.el)) void arrived.then(() => { window.setTimeout(() => { if (S.step === 'built' && !S.building && !gone && key === keyNow()) { if (S.plan) next('reach', ''); else { settle(''); finish(); o.redraw(); } } }, tokenMs('--dur-hold', 1000)); });
  };
  /** the boopis bot visibly at work while it waits on the engine: every orb of it thinks (putting the team together) or works (setting up
      the computer, building the team), as a bot's chat shows a run; at rest otherwise */
  const work = (): void => {
    const setup = S.step === 'name' && !!src.setup.get();
    const kind = done() ? null : S.step === 'team' && !S.plan && !!S.asking ? 'thinking' as const : S.building || setup ? 'compute' as const : null;
    botWork('boopis', kind);
  };
  /** the bots that waited for their computer have gone there (its waiting list emptied, as the host says once it moved them): one quiet
      line under the exchange answered last */
  const moved = (): boolean => {
    const p = S.waitPlace ? data().places?.list.get().find((x) => x.id === S.waitPlace) : undefined, last = S.past[S.past.length - 1];
    if (p && last && S.note === '' && !last.note) void moveFailed(p, S.made).then((line) => { if (line && !gone && S.waitPlace) say(line); });   /* once, why they stay */
    if (!p || !last || p.state === 'install_failed' || (p.waiting ? p.waiting.length > 0 : !ready(p))) return false;
    const who = S.made.length ? words(S.made) : 'Your bots', one = S.made.length === 1;
    say(who + ' moved to ' + (p.kind === 'container' ? (one ? 'its' : 'their') + ' container' : p.label) + '.'); S.waitPlace = null; savePast();
    return true;
  };
  /** one quiet line in the thread: under what is asked now, or under the last exchange once the part is over */
  const say = (line: string): void => { const last = S.past[S.past.length - 1]; if (done() && last) { last.note = line; const x = xs[S.past.length - 1]; if (x) x.dataset['past'] = 'redraw'; } else S.note = line; savePast(); void draw(); };
  /** the exchange now answered goes into the thread as it was answered (`receipt`: the answer given), and the next is asked under it */
  const settle = (receipt: string): void => {
    S.past = [...S.past, { step: S.step, you: S.you, lines: cur.lines, ...(cur.ask ? { ask: cur.ask, receipt } : {}), ...(cur.plan ? { plan: true } : {}), ...(cur.hash ? { hash: cur.hash } : {}), ...(cur.sys ? { sys: cur.sys } : {}),
      ...(cur.connector ? { connector: cur.connector } : {}), ...(S.step === 'greet' && !S.past.length ? { t: hhmm(botsClock.now()) } : {}), ...(cur.note ? { note: cur.note } : {}), seen: S.seen }];
    if (cur.note) S.note = '';
    cur = said();
    savePast();
  };
  const next = (step: BotsStep, label: string, receipt = label): void => {
    settle(receipt);
    S.step = step; S.you = label; S.error = ''; S.naming = false; S.changing = false; o.ask(); S.seen = o.count?.() ?? 0; savePast(); saveStep(step, { you: label, goals: S.goals, name: S.name, plan: S.plan }); void draw();
  };
  const onTeam = (): void => { if (S.step === 'team' || (S.step === 'built' && (S.building || !S.built))) void draw(); };
  /* O-M4: the team is made on the hold; a failure is the plan's card with the host's report, nothing goes on */
  let born: string[] = []; const build = (hash: string, retry: boolean): void => {
    const plans = data().teamPlans;
    if (!plans) return;
    const go = retry ? plans.retry?.bind(plans) : plans.apply.bind(plans);
    if (!go) { S.error = 'This plan cannot be tried again here.'; void draw(); return; }
    S.error = ''; S.building = true; S.built = ''; S.made = []; born = []; S.buildAt = Date.now(); void draw();
    void plans.list().then((l) => { const p = l.find((x) => x.hash === hash); if (p && S.building) holdBack(p.actions.filter((a) => a.kind === 'create_bot' || (!a.kind && a.mark === '+')).map((a) => a.name ?? a.target.replace(/^bot\s+/i, ''))); }, () => undefined);
    const clock = window.setInterval(() => { const c = document.querySelector('[data-ob-build] .k7-status__count');   /* its time goes on in place */
      if (!S.building || gone) { window.clearInterval(clock); S.buildAt = 0; } else if (c) c.textContent = (c.textContent ?? '').replace(/(^|· )\d+:\d\d$/, '$1' + since(S.buildAt)); }, 1000);
    let call: Promise<TeamPlan>;
    try { call = go(hash); } catch (err: unknown) { call = Promise.reject(err); }
    call.then((p) => {
      if (p.hash !== hash) noteSuccessor(hash, p.hash);
      S.plan = p.hash;
      for (const d of p.result?.done ?? []) if (d.kind === 'create_bot' && d.state === 'made' && d.name) arrive(d.name);   /* made, though its event was missed */
      letGo();
      if (p.state !== 'applied') { S.building = false; unfinished((p.result?.done ?? []).flatMap((d) => (d.kind === 'create_bot' && d.state === 'failed' && d.name ? [d.name] : []))); void draw(); return; }   /* the card says what was made and what was not (the host's report) */
      unfinished([]); saveAnswers({ planHash: p.hash });   /* the plan is chosen once it is built: O-X01's receipt names it, by what the host calls it then */
      const named = (p.result?.done ?? []).flatMap((d) => (d.kind === 'create_bot' && d.state === 'made' && d.name ? [d.name] : []));
      S.made = named.length ? named : born;
      S.built = 'Built at ' + hhmm(botsClock.now()) + ': ' + (p.result?.summary || p.report || p.title);
      void Promise.all([landedAll(), data().places?.refresh().catch(() => undefined)]).then(() => { S.building = false; void draw(); });   /* after the last newborn landed, with where they work as the host says now */
    }, (err: unknown) => { letGo(); S.building = false; S.error = reasonOf(err, 'hx.team.plan'); void draw(); });
  };
  let seen = new Set<string>(), pairing: ReturnType<typeof openPair> | null = null; const stopPair = (): void => { pairing?.(); pairing = null; };
  /* the place is kept before the conversation goes on; a refusal is said and the card stays */
  const answerPlace = (id: string, label: string): void => {
    void Promise.resolve(src.answer('place', id)).then(() => { S.placeId = id; next('name', label); }, (err: unknown) => { emit('hx:notify', { text: err instanceof Error ? err.message : 'That did not work' }); void draw(); });
  };
  /* the containers came up while their setup was open: that is the answer; any other change redraws the setup's state */
  const onPlaces = (): void => {
    if (moved()) return;
    if (S.step === 'team') { void draw(); return; }   /* the computer picked failed, or came up again */
    if (S.step !== 'place' || !S.kind) return;
    const list = data().places?.list.get() ?? [];
    const c = list.find((p) => p.kind === 'container');
    if (S.kind === 'here') { if (c && ready(c)) { S.kind = null; answerPlace(c.id, c.label); } else void draw(); return; }
    /* a server or a computer of yours that came while its setup was open, and answers, is the answer */
    const fresh = list.find((p) => p.kind === 'server' && !seen.has(p.id) && p.state === 'ok' && (S.kind === 'yours') === !!p.yours);
    if (fresh) { S.kind = null; stopPair(); answerPlace(fresh.id, fresh.label); }
  };
  const offs = [src.setup.subscribe((p) => { if ((S.step === 'name' || S.step === 'team') && !followSetup(xs[S.past.length] ?? box, p)) void draw(); else work(); }), followBuild(data().teamPlans, onTeam), data().teamPlans?.subscribe(onTeam), data().places?.list.subscribe(onPlaces),
    src.proposing?.((e) => { S.proposing = e; proposed(e); onTeam(); }), data().bots.subscribe((ev) => { if (ev.type === 'bot-created' && S.step === 'built' && S.building) { born.push(ev.bot.name); holdBack([ev.bot.name]); } }),
    data().teamPlans?.progress?.((e) => { if (S.building && e.state === 'made') arrive(e.name ?? e.target.replace(/^bot\s+/i, '')); })];   /* each flies as it is made */
  new MutationObserver(() => { if (!box.isConnected) { gone = true; offRow(); for (const f of offs) f?.(); botWork('boopis', null); unhook(); } }).observe(box.parentElement ?? box, { childList: true });
  /* "Something else" for the name: what the person sends from the composer next is the name (room.ts asks `botsTyped` first) */
  const unhook = typedHook((text) => {
    if (!gone && S.step === 'team' && S.changing && S.plan && text.trim()) { change(S.plan, text.trim()); return true; }
    if (gone || S.step !== 'name' || (!S.naming && /\?\s*$/.test(text))) return false;   /* a question goes to the bot; the card stays */
    const name = text.trim(); if (!name) return false;
    S.name = name; void src.answer('name', name); next('team', name, name);
    return true;
  });
  /* O-M7: the free bots look where the pointer is over the goals, and back when it leaves them */
  const root = (): HTMLElement => (o.place ? box.parentElement ?? box : box);
  root().addEventListener('pointerover', (e) => {
    if (!(e.target as Element).closest('[data-ob="goals"] .k7-tiles__tile')) return;
    for (const g of root().querySelectorAll('[data-ob="goals"] .k7-tiles__free orb-avatar')) oc(g, 'lookAt', e.clientX, e.clientY);
  });
  root().addEventListener('pointerout', (e) => {
    const to = e.relatedTarget as Element | null;
    if (!(e.target as Element).closest('[data-ob="goals"] .k7-tiles__tile') || to?.closest('[data-ob="goals"] .k7-tiles__tile')) return;
    for (const g of root().querySelectorAll('[data-ob="goals"] .k7-tiles__free orb-avatar')) oc(g, 'lookAt');
  });
  const mine = (t: EventTarget | null): boolean => t instanceof Node && !gone && xs.some((x) => x.contains(t));
  root().addEventListener('ui:change', (e) => {
    const t = e.target as HTMLElement;
    if (!mine(t)) return;
    if (t.closest('[data-ob="goals"]')) { const v = (e as CustomEvent<{ value: string }>).detail.value as string; S.goals = S.goals.includes(v) ? S.goals.filter((g) => g !== v) : [...S.goals, v]; void draw(); }   /* its bot leaves the head for its tile (O-M7) */
  });
  root().addEventListener('click', (e) => {
    const t = e.target as Element;
    if (!mine(t)) return;
    const ch = t.closest<HTMLElement>('.k7-ask__choice');
    const card = t.closest<HTMLElement>('[data-ob]')?.dataset['ob'];
    const label = ch?.querySelector('.k7-ask__label')?.textContent ?? '';
    const v = ch?.dataset['value'] ?? t.closest<HTMLElement>('[data-value]')?.dataset['value'] ?? '';
    if (card === 'resume' && ch) {
      resumeAsked = true; S.resume = v === 'later' ? 'later' : null;
      if (v === 'later') { laterHere = true; writeLedger({ bots: 'later' }); void draw(); o.redraw(); return; }
      if (v === 'again') { restartBots(); void draw(); return; }
      const a = savedAnswers(), at = stoppedAt() ?? 'greet'; Object.assign(S, { goals: a.goals ?? [], name: a.name ?? null, plan: a.plan ?? null });
      /* a build that never finished is asked from the team again, after the name as the team step follows it */
      const again = (at === 'team' && savedStep() === 'rules') || (at === 'built' && !a.planHash && !!S.plan);
      S.step = again ? 'team' : at; S.you = again ? S.name ?? '' : a.you ?? ''; saveStep(S.step, { you: S.you }); void draw(); return;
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
      else if (v === 'check') { const pl = data().places; if (pl) openAddServer(pl, undefined, root().querySelector<HTMLInputElement>('[data-ob-host]')?.value ?? ''); }
      else if (t.closest('[data-pair-other]')) pairing?.other();
      return;
    }
    if (card === 'name' && ch) {
      if (v === 'else') { S.naming = true; void draw(); o.ask(); return; }
      S.name = v === 'full' ? S.names.full : v === 'login' ? S.names.login : null;
      void src.answer('name', S.name ?? ''); next('team', S.name ?? label, label); return;
    }
    const rowAct = card === 'connector' ? t.closest<HTMLElement>('[data-ob-act="connector"], [data-ob-act="retest"], [data-ob-act="signin"]') : null;
    if (rowAct) { addOffered(rowAct); return; }
    if (card === 'team' && S.step === 'built') { builtAnswer(v); return; }
    if (card === 'team') {
      if (v === 'alone') { S.plan = null; next('built', 'Just you and me'); return; }
      if (v === 'change') { S.changing = true; void draw(); o.ask(); return; }
      if (v === 'propose') { S.error = ''; void draw(); return; }
      if (v === 'setup-again') { void data().places?.installRuntime().then(() => draw(), (err: unknown) => { emit('hx:notify', { text: err instanceof Error ? err.message : 'That did not work' }); }); return; }
    }
    const undo = t.closest<HTMLElement>('[data-ob-act="undo"]')?.dataset['plan']; if (undo && data().teamPlans) { void data().teamPlans?.undo(undo).then(() => { undoable.delete(undo); emit('hx:notify', { text: 'Its way back is under this chat, to hold.' }); redrawRow(true); }, (err: unknown) => { emit('hx:notify', { text: reasonOf(err, 'hx.team.plan') }); }); return; }
    if (card === 'reach') {
      if (t.closest('[data-ob-act="dock"]')) { emit('hx:state', { tab: 'session' } as never); return; }
      if (v === 'done' || v === 'skip') { settle(v === 'done' ? 'Done with this' : 'Skip'); finish(); void draw(); o.redraw(); void checkKept(src).then((c) => { if (c && !gone) redrawRow(true); }); }   /* the receipt's Undo from the part's end */
    }
  });
  /* Change it: the person's own words say no to the plan (the host keeps them for the boopis bot to read) and it proposes again; nothing is
     written into the composer, which asks through its placeholder */
  const change = (hash: string, words: string): void => {
    const plans = data().teamPlans;
    const again = (): void => { S.plan = null; S.asking = 0; next('team', words, 'Change it'); };
    if (!plans) { again(); return; }
    void plans.reject(hash, words).then(again, (err: unknown) => { S.changing = false; o.ask(); S.error = reasonOf(err, 'hx.team.plan'); void draw(); });
  };
  /* the store row's Add: the add Settings › Connectors runs, its cards under the row's exchange, never the Settings sheet; the row waits
     (busy, or for its bots), then says it is added and whether it connects, or why not */
  const addOffered = (b: HTMLElement): void => {
    const o = S.past.find((p) => p.connector)?.connector ?? cur.connector, at = xs.find((x) => x.contains(b)), act = b.dataset['obAct'];
    if (o && o.id === b.dataset['value']) { if (act !== 'connector') againInChat(src, o, act === 'signin' ? 'signin' : 'test'); else if (src.addConnector && at) addInChat(src.addConnector, o, at); }
  };
  /** the store row drawn again where it stands, in the exchange asked now or in the thread above (`all`: the whole kept thread, once checked against the host) */
  const redrawRow = (all = false): void => { for (const x of xs) if ((all || x.querySelector('[data-ob="connector"]')) && x.dataset['past'] === '1') x.dataset['past'] = 'redraw'; void draw(); };
  const offRow = drawRowWith(() => { redrawRow(); });
  /* a build that failed: Just you and me takes back what it made (the plan's own undo), Next goes on where nothing was left to make; each
     is an answer, so the failed card stays in the thread answered and the bot answers under it */
  const builtAnswer = (v: string): void => {
    const ours = new Set([...S.made, ...born, ...S.unfinished]);   /* what the failed build made or half-made */
    const alone = (): void => { S.removing = false; S.plan = null; S.building = false; S.built = ''; S.made = []; unfinished([]); next('built', 'Just you and me'); };
    if (v === 'onward') { S.building = false; next('built', 'Next'); return; }
    if (v !== 'alone') return;
    const fail = (err: unknown): void => { S.removing = false; S.error = reasonOf(err, 'hx.team.plan'); void draw(); };
    S.removing = true; S.error = ''; void draw();   /* the press shows at once: the card waits, the bot says it takes them back */
    /* what it made or half-made goes the way the Bots tab removes a bot (the plugin's remove, its id the confirmation), then the line; never
       the plan's undo, which is a new proposal to hold and would wait in the held strip about bots already gone */
    const admin = data().bots.admin, gone = data().bots.snapshot().bots.filter((b) => b.unfinished || ours.has(b.name));
    void (!gone.length ? Promise.resolve() : admin ? Promise.all(gone.map((b) => admin.remove(b.id, b.id))) : Promise.reject(new Error('Those bots cannot be removed from here.'))).then(alone, fail);
  };
  /* the team is the owner's hold on the plan's primary (ui:commit), never a click: the hold takes the plan and makes it; held on a build that
     failed, it tries again: the failed card stays answered and the build starts again under it */
  root().addEventListener('ui:commit', (e) => {
    if (!mine(e.target)) return;
    const card = (e.target as Element).closest<HTMLElement>('[data-ob="team"][data-plan-hash]'), hash = card?.dataset['planHash'];
    if (!hash || !data().teamPlans) return;
    const failed = card?.dataset['planState'] === 'failed';
    S.plan = hash; next('built', failed ? RETRY_LABEL : BUILD_LABEL);
    build(hash, failed);
  });
  if (!moved()) void draw();
  void checkKept(src).then((changed) => { if (changed && !gone) redrawRow(true); });   /* what the thread kept, against what is there now */
}
/** whether the exchange shows a build that failed (its card waits for an answer) or one still running */
const builtFailed = (x: HTMLElement): boolean => !!x.querySelector('[data-ob="team"][data-plan-state="failed"], [data-ob-build]');
/* what the person sends from the composer while the part waits for a typed answer ("Something else" for the name) */
let typed: ((text: string) => boolean) | null = null;
function typedHook(fn: (text: string) => boolean): () => void { typed = fn; return () => { if (typed === fn) typed = null; }; }
/** a bot the failed build half-made is not in the sidebar while the failed plan is on screen (bots/list.ts) */
export const botHidden = (b: Pick<Bot, 'id' | 'name' | 'unfinished'>): boolean => boopisAwaited(b) || !!b.unfinished || S.unfinished.includes(b.name) || heldBack(b.name);
function unfinished(names: string[]): void { if (names.join() === S.unfinished.join()) return; S.unfinished = names; emit('hx:onboarding', ledger()); }
/** the boopis bot's chat sends `text`: true when the first run took it as its answer (room.ts sends nothing then) */
export function botsTyped(id: string, text: string): boolean { return id === 'boopis' && !!typed && typed(text); }
/** the bot's part is over: the chat is the bot's own from here */
function finish(): void { writeLedger({ bots: 'done' }); saveStep(null); }
/** the hand-off and Settings › General's "Start": the Bots tab opens on the boopis bot, whose chat starts the part */
export function startBotsPart(): void {
  if (!data().onboarding) return;
  if (ledger().bots === 'done' || ledger().bots === 'later') writeLedger({ bots: 'todo' });
  restartBots();
  emit('hx:bot-select', { id: 'boopis', from: 'first-run' });
}
