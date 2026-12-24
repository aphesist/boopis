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
import { botsClock, firstAt, hhmm, moveDown, S, said, savedBeside, savedPast, savePast, since, undoable, words, type BotsStep, type Said } from './chat-state';
import { BUILD_LABEL, moveFailed, proposed } from './team-step';
import { addInChat, againInChat, checkKept, drawRowWith } from './add-step';
import { botWork } from '../bots/orbs';
import { keepHeld, signature } from './stage';
import { atEnd, enter, foldIn, intoView, liveIntoView, toEnd, whenSeen } from './thread-view';
import { arrive, heldBack, holdBack, letGo } from './newborns';

export { botsClock, type BotsStep };
export { botsAsking, firstRunPlan } from './chat-state';
export function restartBots(step: BotsStep = 'greet'): void {
  drawn = null; restored = false;
  Object.assign(S, { step, you: '', goals: [], name: null, plan: null, built: '', made: [], building: false, kind: null, error: '', asking: 0, proposing: null, later: false, resume: null, past: [], naming: false, placeId: null, waitPlace: null, seen: 0, note: '', conn: { state: 'idle', why: '' }, unfinished: [], changing: false, removing: false });
  saveStep(null, { goals: [], name: null, plan: null, planHash: null });
  savePast();
}
export function botsAt(step: BotsStep, o: Partial<Pick<typeof S, 'you' | 'goals' | 'name' | 'plan' | 'built' | 'made' | 'building' | 'past'>> & { later?: boolean; resume?: boolean } = {}): void {
  drawn = null; Object.assign(S, { step, error: '', asking: 0, proposing: null, later: false, resume: null, made: [], building: false, built: '', past: [], naming: false, placeId: null, waitPlace: null, seen: 0, note: '', conn: { state: 'idle', why: '' }, unfinished: [], changing: false, removing: false }, o, { resume: null }); laterHere = !!o.later; resumeAsked = !o.resume;
  savePast();
  meetBoopis();
}
const STEPS: readonly BotsStep[] = ['greet', 'what', 'goals', 'place', 'name', 'team', 'built', 'reach'];
let resumeAsked = false;
const stepOf = (st: string | null, a: Answers): string | null => (st === 'rules' ? (a.planHash ? 'built' : 'team') : st);
const stoppedAt = (): BotsStep | null => { const st = stepOf(savedStep(), savedAnswers()) as BotsStep | null; return st && st !== 'greet' && STEPS.includes(st) ? st : null; };
const resumable = (): boolean => !resumeAsked && S.step === 'greet' && !S.back && !S.later && ledger().bots !== 'done' && !!stoppedAt() && !savedPast().length;

export function boopisAwaited(b: Pick<Bot, 'id'>): boolean { return botsPartShown(b) && !metBoopis(); }
export function botsPartShown(b: Pick<Bot, 'id'>): boolean {
  return b.id === 'boopis' && !!data().onboarding && ledger().bots !== 'done';
}
export function botsThreadKept(b: Pick<Bot, 'id'>): boolean {
  return b.id === 'boopis' && !!data().onboarding && ledger().bots === 'done' && savedPast().length > 0;
}
export const boopisOrb = (size: number, state = 'idle'): string => kit.html.avatar({ bot: { id: 'boopis', name: 'boopis', state, attention: null } as never, size, ink: true });
const takeUp = (): void => { if (ledger().bots === 'later') writeLedger({ bots: 'todo' }); };
let laterHere = false, greeted = false;
let drawn: string | null = null, restored = false;
const keyNow = (): string => String(S.past.length) + ':' + S.step;
function restore(): boolean {
  if (S.past.length || S.resume || S.back) return false;
  const kept = savedPast();
  if (!kept.length) return false;
  restored = true;
  const k = savedBeside(); S.past = kept; S.placeId = k.placeId; S.waitPlace = k.waitPlace; S.seen = k.seen; S.conn = k.conn;
  if (ledger().bots === 'done') return true;
  const a = savedAnswers(), at = stoppedAt() ?? 'greet';
  Object.assign(S, { goals: a.goals ?? [], name: a.name ?? null, plan: a.plan ?? null, you: a.you ?? '' });
  S.step = at; if (at === 'built' && a.planHash) S.plan = a.planHash;
  resumeAsked = true;
  return true;
}
export const botsPartAt = (said: number): number => firstAt(said, drawn === null); export const botsPartAfter = (read: number): void => { if (!restored && drawn !== null) moveDown(read); };
export function mountBotsPart(box: HTMLElement, o: { ask(): void; redraw(): void; place?(n: HTMLElement, seen?: number): void; count?(): number }): void {
  const src = data().onboarding;
  if (!src) return;
  S.back = ((ledger().bots === 'later' && !greeted) || !metBoopis()) && S.step === 'greet' && !laterHere && !S.past.length && !savedPast().length;
  S.later = laterHere && S.step === 'greet';
  laterHere = false;
  if (restore()) { drawn = keyNow(); void halfMade(); }
  const keptAt = S.past.length;
  const done = (): boolean => ledger().bots === 'done';
  let gone = false, seq = 0, opened = false, cur: Said = said();
  const xs: HTMLElement[] = [box];
  const container = (i: number): { el: HTMLElement; fresh: boolean } => {
    const was = xs[i];
    if (was) return { el: was, fresh: !was.childElementCount };
    const el = document.createElement('div');
    el.className = 'hx-ob'; el.setAttribute('data-ob-x', String(i));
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
    const waiting = new Map([...box.parentElement?.querySelectorAll<HTMLElement>('[data-ob="goals"] .k7-tiles__free [data-bot]') ?? []].map((e) => [e.dataset['bot'] ?? '', e.getBoundingClientRect()] as const));
    if (S.step !== 'built') clearRoom(box.parentElement);
    const folding: Array<[HTMLElement, number]> = [];
    const fold = (el: HTMLElement, i: number): void => { const p = S.past[i]; if (!p) return; morph(el, pastHTML(p, i)); kit.wire(el); keepHeld(el); };
    S.past.forEach((_p, i) => {
      const x = container(i);
      const was = x.el.dataset['past'];
      if (was === '1') return;
      x.el.dataset['past'] = '1';
      if (was === 'redraw' || x.fresh || botsClock.hold || typeof x.el.animate !== 'function') fold(x.el, i); else folding.push([x.el, i]);
    });
    for (const extra of xs.splice(S.past.length + 1)) if (extra !== box) extra.remove();
    if (over) { if (xs[S.past.length] && xs[S.past.length] !== box) xs.pop()?.remove(); work(); if (!opened) { opened = true; toEnd(box); } return; }
    const x = container(S.past.length);
    delete x.el.dataset['past'];
    const key = keyNow(), had = new Set([...x.el.children].map(signature)), follow = atEnd(x.el);
    const again = !opened && drawn === key; opened = true;
    const patch = (): void => { morph(x.el, html); };
    const lead = !x.fresh && drawn === key && !again ? foldIn(box, [x.el], patch) : (patch(), 0);
    kit.wire(x.el); keepHeld(x.el);
    if (folding.length) foldIn(box, folding.map(([el]) => el), () => { for (const [el, i] of folding) fold(el, i); });
    const arrived = enter(x.el, drawn === key || again ? 'same' : x.fresh || drawn === null ? 'new' : 'same', waiting, again ? new Set([...x.el.children].map(signature)) : had, lead);
    if (folding.length) void arrived.then(() => { liveIntoView(x.el); });
    const first = drawn !== key;
    drawn = key;
    if ((first && !again) || follow) intoView(x.el); else if (again) toEnd(x.el);
    work();
    const mark = S.back ? box.querySelector<HTMLElement>('.hx-ob__head .k7-logomark') : null;
    if (mark && !botsClock.hold) whenSeen(mark, () => gone || !mark.isConnected, () => {
      void morphMark(mark, boopisOrb).then(() => {
        if (gone) return;
        const keep = document.createElement('div');
        keep.setAttribute('aria-hidden', 'true'); keep.style.width = String(mark.offsetWidth) + 'px'; keep.style.height = String(mark.offsetHeight) + 'px';
        mark.replaceWith(keep);
        S.back = false; S.later = false; drawn = null; greeted = true; meetBoopis(); writeLedger({ bots: 'later' }); box.replaceChildren(); void draw();
      });
    });
    followRows(x.el);
    const p = x.el.querySelector('[data-ob-propose] orb-avatar'), at = S.proposing?.state;
    if (p) followState(p, botState(at === 'tool' ? 'working' : 'thinking').reaction);
    if (S.step === 'built' && !S.building && !S.error && !botsClock.hold && !builtFailed(x.el)) void arrived.then(() => { window.setTimeout(() => { if (S.step === 'built' && !S.building && !gone && key === keyNow()) { if (S.plan) next('reach', ''); else { settle(''); finish(); o.redraw(); } } }, tokenMs('--dur-hold', 1000)); });
  };
  const work = (): void => {
    const setup = S.step === 'name' && !!src.setup.get();
    const kind = done() ? null : S.step === 'team' && !S.plan && !!S.asking ? 'thinking' as const : S.building || setup ? 'compute' as const : null;
    botWork('boopis', kind);
  };
  const moved = (): boolean => {
    const p = S.waitPlace ? data().places?.list.get().find((x) => x.id === S.waitPlace) : undefined, last = S.past[S.past.length - 1];
    if (p && last && S.note === '' && !last.note) void moveFailed(p, S.made).then((line) => { if (line && !gone && S.waitPlace) say(line); });
    if (!p || !last || p.state === 'install_failed' || (p.waiting ? p.waiting.length > 0 : !ready(p))) return false;
    const who = S.made.length ? words(S.made) : 'Your bots', one = S.made.length === 1;
    say(who + ' moved to ' + (p.kind === 'container' ? (one ? 'its' : 'their') + ' container' : p.label) + '.'); S.waitPlace = null; savePast();
    return true;
  };
  const say = (line: string): void => { const last = S.past[S.past.length - 1]; if (done() && last) { last.note = line; const x = xs[S.past.length - 1]; if (x) x.dataset['past'] = 'redraw'; } else S.note = line; savePast(); void draw(); };
  const settle = (receipt: string): void => {
    S.past = [...S.past, { step: S.step, you: S.you, lines: cur.lines, ...(cur.ask ? { ask: cur.ask, receipt } : {}), ...(cur.plan ? { plan: true } : {}), ...(cur.hash ? { hash: cur.hash } : {}), ...(cur.sys ? { sys: cur.sys } : {}),
      ...(cur.connector ? { connector: cur.connector } : {}), ...(S.step === 'greet' && !S.past.length ? { t: hhmm(botsClock.now()) } : {}), ...(cur.note ? { note: cur.note } : {}), seen: S.seen }];
    if (cur.note) S.note = '';
    cur = said();
    savePast();
  };
  const next = (step: BotsStep, label: string, receipt = label): void => {
    takeUp(); settle(receipt);
    S.step = step; S.you = label; S.error = ''; S.naming = false; S.changing = false; o.ask(); S.seen = o.count?.() ?? 0; savePast(); saveStep(step, { you: label, goals: S.goals, name: S.name, plan: S.plan }); void draw();
  };
  const onTeam = (): void => { if (S.step === 'team' || (S.step === 'built' && (S.building || !S.built))) void draw(); };
  let born: string[] = []; const build = (hash: string, retry: boolean): void => {
    const plans = data().teamPlans;
    if (!plans) return;
    const go = retry ? plans.retry?.bind(plans) : plans.apply.bind(plans);
    if (!go) { S.error = 'This plan cannot be tried again here.'; void draw(); return; }
    S.error = ''; S.building = true; S.built = ''; S.made = []; born = []; S.buildAt = Date.now(); void draw();
    void plans.list().then((l) => { const p = l.find((x) => x.hash === hash); if (p && S.building) holdBack(p.actions.filter((a) => a.kind === 'create_bot' || (!a.kind && a.mark === '+')).map((a) => a.name ?? a.target.replace(/^bot\s+/i, ''))); }, () => undefined);
    const clock = window.setInterval(() => { const c = document.querySelector('[data-ob-build] .k7-status__count');
      if (!S.building || gone) { window.clearInterval(clock); S.buildAt = 0; } else if (c) c.textContent = (c.textContent ?? '').replace(/(^|· )\d+:\d\d$/, '$1' + since(S.buildAt)); }, 1000);
    let call: Promise<TeamPlan>;
    try { call = go(hash); } catch (err: unknown) { call = Promise.reject(err); }
    call.then((p) => {
      if (p.hash !== hash) noteSuccessor(hash, p.hash);
      S.plan = p.hash;
      for (const d of p.result?.done ?? []) if (d.kind === 'create_bot' && d.state === 'made' && d.name) arrive(d.name);
      letGo();
      if (p.state !== 'applied') { S.building = false; unfinished(notMade(p)); void draw(); return; }
      unfinished([]); saveAnswers({ planHash: p.hash });
      const named = (p.result?.done ?? []).flatMap((d) => (d.kind === 'create_bot' && d.state === 'made' && d.name ? [d.name] : []));
      S.made = named.length ? named : born;
      S.built = 'Built at ' + hhmm(botsClock.now()) + ': ' + (p.result?.summary || p.report || p.title);
      void Promise.all([landedAll(), data().places?.refresh().catch(() => undefined)]).then(() => { S.building = false; void draw(); });
    }, (err: unknown) => { letGo(); S.building = false; S.error = reasonOf(err, 'hx.team.plan'); void draw(); });
  };
  let seen = new Set<string>(), pairing: ReturnType<typeof openPair> | null = null; const stopPair = (): void => { pairing?.(); pairing = null; };
  const answerPlace = (id: string, label: string): void => {
    void Promise.resolve(src.answer('place', id)).then(() => { S.placeId = id; next('name', label); }, (err: unknown) => { emit('hx:notify', { text: err instanceof Error ? err.message : 'That did not work' }); void draw(); });
  };
  const onPlaces = (): void => {
    if (moved()) return;
    if (S.step === 'team') { void draw(); return; }
    if (S.step !== 'place' || !S.kind) return;
    const list = data().places?.list.get() ?? [];
    const c = list.find((p) => p.kind === 'container');
    if (S.kind === 'here') { if (c && ready(c)) { S.kind = null; answerPlace(c.id, c.label); } else void draw(); return; }
    const fresh = list.find((p) => p.kind === 'server' && !seen.has(p.id) && p.state === 'ok' && (S.kind === 'yours') === !!p.yours);
    if (fresh) { S.kind = null; stopPair(); answerPlace(fresh.id, fresh.label); }
  };
  const offs = [src.setup.subscribe((p) => { if ((S.step === 'name' || S.step === 'team') && !followSetup(xs[S.past.length] ?? box, p)) void draw(); else work(); }), followBuild(data().teamPlans, onTeam), data().teamPlans?.subscribe(onTeam), data().places?.list.subscribe(onPlaces),
    src.proposing?.((e) => { S.proposing = e; proposed(e); onTeam(); }), data().bots.subscribe((ev) => { if (ev.type === 'bot-created' && S.step === 'built' && S.building && !S.built) { born.push(ev.bot.name); holdBack([ev.bot.name]); } }),
    data().teamPlans?.progress?.((e) => { if (S.building && e.state === 'made') arrive(e.name ?? e.target.replace(/^bot\s+/i, '')); })];
  new MutationObserver(() => { if (!box.isConnected) { gone = true; offRow(); for (const f of offs) f?.(); botWork('boopis', null); unhook(); } }).observe(box.parentElement ?? box, { childList: true });
  const unhook = typedHook((text) => {
    if (!gone && S.step === 'team' && S.changing && S.plan && text.trim()) { change(S.plan, text.trim()); return true; }
    if (gone || S.step !== 'name' || (!S.naming && /\?\s*$/.test(text))) return false;
    const name = text.trim(); if (!name) return false;
    S.name = name; void src.answer('name', name); next('team', name, name);
    return true;
  });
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
    if (t.closest('[data-ob="goals"]')) { const v = (e as CustomEvent<{ value: string }>).detail.value as string; S.goals = S.goals.includes(v) ? S.goals.filter((g) => g !== v) : [...S.goals, v]; void draw(); }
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
      if (v === 'later') { laterHere = true; greeted = false; writeLedger({ bots: 'later' }); void draw(); o.redraw(); return; }
      takeUp();
      if (v === 'again') { restartBots(); void draw(); return; }
      const a = savedAnswers(), at = stoppedAt() ?? 'greet'; Object.assign(S, { goals: a.goals ?? [], name: a.name ?? null, plan: a.plan ?? null });
      const again = (at === 'team' && savedStep() === 'rules') || (at === 'built' && !a.planHash && !!S.plan);
      S.step = again ? 'team' : at; S.you = again ? S.name ?? '' : a.you ?? ''; saveStep(S.step, { you: S.you }); void draw(); return;
    }
    if (card === 'greet' && ch) { if (v === 'later') { laterHere = true; greeted = false; S.later = true; writeLedger({ bots: 'later' }); void draw(); o.redraw(); return; } next(v === 'what' ? 'what' : 'goals', label); return; }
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
      if (v === 'done' || v === 'skip') { settle(v === 'done' ? 'Done with this' : 'Skip'); finish(); void draw(); o.redraw(); void checkKept(src); }
    }
  });
  const change = (hash: string, words: string): void => {
    const plans = data().teamPlans;
    const again = (): void => { S.plan = null; S.asking = 0; next('team', words, 'Change it'); };
    if (!plans) { again(); return; }
    void plans.reject(hash, words).then(again, (err: unknown) => { S.changing = false; o.ask(); S.error = reasonOf(err, 'hx.team.plan'); void draw(); });
  };
  const addOffered = (b: HTMLElement): void => {
    const o = S.past.find((p) => p.connector)?.connector ?? cur.connector, at = xs.find((x) => x.contains(b)), act = b.dataset['obAct'];
    if (o && o.id === b.dataset['value']) { if (act !== 'connector') againInChat(src, o, act === 'signin' ? 'signin' : 'test'); else if (src.addConnector && at) addInChat(src.addConnector, o, at); }
  };
  const redrawRow = (all = false): void => { for (const x of xs) if ((all || x.querySelector('[data-ob="connector"]')) && x.dataset['past'] === '1') x.dataset['past'] = 'redraw'; void draw(); };
  const offRow = drawRowWith((all) => { redrawRow(all); });
  const builtAnswer = (v: string): void => {
    const ours = new Set([...S.made, ...born, ...S.unfinished]);
    const alone = (): void => { S.removing = false; S.plan = null; S.building = false; S.built = ''; S.made = []; unfinished([]); next('built', 'Just you and me'); };
    if (v === 'onward') { S.building = false; next('built', 'Next'); return; }
    if (v !== 'alone') return;
    const fail = (err: unknown): void => { S.removing = false; S.error = reasonOf(err, 'hx.team.plan'); void draw(); };
    S.removing = true; S.error = ''; void draw();
    const admin = data().bots.admin, gone = data().bots.snapshot().bots.filter((b) => b.unfinished || ours.has(b.name));
    void (!gone.length ? Promise.resolve() : admin ? Promise.all(gone.map((b) => admin.remove(b.id, b.id))) : Promise.reject(new Error('Those bots cannot be removed from here.'))).then(alone, fail);
  };
  root().addEventListener('ui:commit', (e) => {
    if (!mine(e.target)) return;
    const card = (e.target as Element).closest<HTMLElement>('[data-ob="team"][data-plan-hash]'), hash = card?.dataset['planHash'];
    if (!hash || !data().teamPlans) return;
    const failed = card?.dataset['planState'] === 'failed';
    S.plan = hash; next('built', failed ? RETRY_LABEL : BUILD_LABEL);
    build(hash, failed);
  });
  if (!moved()) void draw();
  void checkKept(src);
}
const builtFailed = (x: HTMLElement): boolean => !!x.querySelector('[data-ob="team"][data-plan-state="failed"], [data-ob-build]');
let typed: ((text: string) => boolean) | null = null;
function typedHook(fn: (text: string) => boolean): () => void { typed = fn; return () => { if (typed === fn) typed = null; }; }
export const botHidden = (b: Pick<Bot, 'id' | 'name' | 'unfinished'>): boolean => boopisAwaited(b) || !!b.unfinished || S.unfinished.includes(b.name) || heldBack(b.name);
const notMade = (p: TeamPlan): string[] => (p.result?.done ?? []).flatMap((d) => (d.kind === 'create_bot' && d.state === 'failed' && d.name ? [d.name] : []));
async function halfMade(): Promise<void> {
  const hash = S.step === 'built' ? S.plan : null, list = hash ? await data().teamPlans?.list().catch(() => []) : [];
  const p = list?.find((x) => x.hash === hash);
  if (p?.state === 'failed' && S.plan === hash && !S.building) unfinished(notMade(p));
}
function unfinished(names: string[]): void { if (names.join() === S.unfinished.join()) return; S.unfinished = names; emit('hx:onboarding', ledger()); }
export function botsTyped(id: string, text: string): boolean { return id === 'boopis' && !!typed && typed(text); }
function finish(): void { writeLedger({ bots: 'done' }); saveStep(null); }
export function startBotsPart(from: 'person' | 'handoff' = 'person'): void {
  if (!data().onboarding) return;
  greeted = from === 'handoff';
  restartBots();
  if (from === 'person' && ledger().bots !== 'todo') writeLedger({ bots: 'todo' });
  emit('hx:bot-select', { id: 'boopis', from: 'first-run' });
}
