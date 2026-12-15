/* The new session's screen, as board S17 draws it (docs/design/v7/boards: sessionnew.js newSess, sessiontab.js shell): the canvas
   (s0.ts launchCanvas) between the chrome and the composer, and at the foot, centred on the work and 96 over the window's foot where
   the dock sits (24 where it does not): a usage limit that is close as a Notice, then the kit's one-row Composer with its two hints.
   It is the session view's while the open session has not started; the first message starts it. */
import { triggerHint, wireTriggers } from './triggers';
import { el, reduced, tokenMs } from '../../core/dom';
import { kit } from '@boopis/ui';
import { data } from '../../data';
import type { LaunchActions, LaunchView } from './s0';
import type { CarefulStep } from '../../data/session-s0';
import { FIRST_ASKS, launchCanvas } from './s0';
import { composeTools, later, micUnavailable, voiceNeedsSetup } from '../chat/compose';
import { emit, on } from '../../core/bus';
import { ledger, meetBoopis, metBoopis, partsStartedNow, saveBeat, savedAnswers, savedBeat, writeLedger } from '../onboarding/ledger';
import { refreshPlanTitle, resumeLines } from '../onboarding/ledger-pages';
import { isStep, setDefaultCareful } from '../settings/sessions';
import { gladThen, lookAtThen, morphMark, onMarkLanded, stepCanvas } from '../onboarding/motion';
import { installLock, lockHold, showSwitch, syncLock } from '../onboarding/lock';
import { readyBots, switchToBots } from '../onboarding/handoff';
import { BEATS, beatMs, carefulCount, showDraft, showRows, writeIn } from '../onboarding/tour';
import { CAREFUL, DEFAULT_CAREFUL } from '../../data/session-s0';
import { boopisOrb } from '../onboarding/bots';

export interface NewScreen {
  /** draw it (again) for these launch settings and show it */
  show(v: LaunchView): void;
  hide(): void;
  readonly shown: boolean;
  focus(): void;
  /** the composer's text field, for what watches typing */
  input(): HTMLElement | null;
}
const HINT = 'Enter starts the session', HINT_END = 'ctrl Enter starts it in the background';

/** the first run's step on this canvas, from the ledger: a folder (O-S01), how careful (O-S03), Ready (O-S04), then the hand-off (O-H01)
    once Ready has stood its while, where the boopis bot's part exists. Sessions stay `ready` until the switch or a session starts */
export function firstRunStep(_v: Pick<LaunchView, 'folder' | 'model'>, handoff: { count: number | null } | null): NonNullable<LaunchView['firstRun']> | null {
  const l = ledger();
  if (l.sessions !== 'careful' && l.sessions !== 'ready') return null;
  if (canvasResume.later) return null;
  /* "Next:" names what Pick up goes on to: the walk where it stopped (its saved beat), how careful, the bots */
  const walk = tour.done ? '' : (tour.beat > 0 ? 'the rest of the walk through Sessions' : 'the walk through Sessions') + ', then ';
  const bots = l.bots !== 'done' && !!data().onboarding, what = l.sessions === 'careful' ? walk + 'how careful sessions should be' : '';
  if (!canvasResume.asked && !partsStartedNow() && (what || bots)) {
    const lines = resumeLines(savedAnswers());
    return { step: 'resume', lede: 'Next: ' + [what, bots ? 'your bots' : ''].filter(Boolean).join(', then ') + '.', ...(lines.length ? { lines } : {}) };
  }
  /* the first run asks for no folder (owner, 15 Dec: an onboarding, not a project): how careful, Ready, the hand-off */
  /* after Sessions the first run always goes on to the bot's part while it is not finished: met or not, put off before or not (owner, 15 Dec) */
  if (l.sessions === 'ready' && handoffClock.due && l.bots !== 'done' && handoff && data().onboarding) return { step: 'handoff', count: handoff.count };
  if (l.sessions === 'careful' && !tour.done) return { step: 'tour', beat: tour.beat };   /* the mark walks the person through Sessions first */
  return { step: l.sessions };
}
/** Ready stands a beat (three holds, --dur-hold), then the hand-off; how careful waits for the person; a menu open pauses it */
const STEP_SECONDS = 3;
const WALK: readonly string[] = ['careful', 'ready'];
/** the walk through Sessions (onboarding/tour.ts): its beat, and whether it is over (how careful follows it) */
export const tour = ((at: number) => ({ beat: Math.min(at, BEATS.length - 1), done: at >= BEATS.length }))(ledger().sessions === 'careful' ? savedBeat() : 0);   /* a relaunch: where it stopped */
/** how careful keeps the recommended level after this many seconds untouched; touched, it waits for Use */
const CAREFUL_SECONDS = 6;
/** the hand-off counts down from this many seconds, then opens Bots by itself (O-H01: "Opening Bots in 3 s"), Later there the whole time.
    `hold` stops both clocks (the lab's stills); `due`: Ready has stood its while */
export const HANDOFF_SECONDS = 3;
export const handoffClock = { hold: false, due: false };
/** O-X01 on the canvas: a Sessions part left open in an earlier launch asks first; `asked` once answered (the lab's stills set it),
    `later`: Finish later, so the canvas stays plain until the next launch */
export const canvasResume = { asked: false, later: false };

export function mountNew(root: HTMLElement, o: { actions: LaunchActions; /** false: not sent, the text stays in the composer */ send(text: string, background: boolean): boolean | void; /** draw it again (the launch settings changed) */ redraw?(): void }): NewScreen {
  installLock();
  const host = el('div', { class: 'ss-new', hidden: true });
  const canvasSlot = el('div', { class: 'ss-new__slot' });
  const zone = el('div', { class: 'ss-new__zone' });
  const noticeSlot = el('div', { class: 'ss-new__notice' });
  const composerSlot = el('div', { class: 'ss-new__composer' });
  zone.append(noticeSlot, composerSlot);
  host.append(canvasSlot, zone);
  root.append(host);
  let dismissed: string | null = null, sig = '';
  /* the hand-off's countdown: the seconds left while it runs, null once it waits for a press (reduced motion, or the person moved) */
  let count: number | null = HANDOFF_SECONDS, tick = 0, last: LaunchView | null = null, picked: CarefulStep | null = null;
  const actions: LaunchActions = {
    ...o.actions,
    firstRun(what, value) {
      /* the step holds what the person picked (the live launch reads its setting once): the row, the button's words and Use follow it */
      if (what === 'pick') { if (isStep(value)) { touched = true; stopWalk(); picked = value; setDefaultCareful(value);   /* the launch is set once, with Use: never a race of picks */ o.redraw?.(); } return; }
      if (what === 'careful') { const st = picked ?? value; if (isStep(st)) { setDefaultCareful(st); void data().sessionControls?.setCareful(st).catch(() => null); } picked = null; touched = false; stopWalk();
        if (ledger().bots !== 'done' && data().onboarding) handoffClock.due = true;   /* straight on to the hand-off: the walk was the Sessions part */
        writeLedger({ sessions: 'ready' }); o.redraw?.(); if (!handoffClock.due) goOn('ready'); return; }
      if (what === 'suggest') { const t = text(); if (t) { t.textContent = value; t.dispatchEvent(new Event('input', { bubbles: true })); t.focus(); } return; }
      if (what === 'pickup' || what === 'again' || what === 'finish') {
        canvasResume.asked = true; canvasResume.later = what === 'finish'; if (what === 'finish') { lockHold.off = true; syncLock(); }
        /* Pick up goes on where its "Next:" says (how careful, or the bots); Start again plays the Sessions part from its walk */
        if (what === 'pickup') handoffClock.due = ledger().sessions === 'ready' && ledger().bots !== 'done' && !!data().onboarding;
        if (what === 'again') { tour.beat = 0; tour.done = false; saveBeat(0); writeLedger({ sessions: 'careful' }); }
        o.redraw?.(); return;
      }
      window.clearInterval(tick);
      if (what === 'later') { if (switching) return; handoffClock.due = false; writeLedger({ sessions: 'done', bots: 'later' }); o.redraw?.(); return; }   /* the one way to stop: Sessions ends, the bot waits in Bots (O-X04) */
      if (what === 'bots') toBots();
    }
  };
  /* the switch (O-H01, clip O-M8): the oo mark becomes the boopis bot where it stands, then the Bots tab opens on its chat (motion.ts) */
  let switching = false, leaving = false;
  const toBots = (): void => {
    if (switching) return;
    switching = true; window.clearInterval(tick); tick = 0;
    const mark = canvasSlot.querySelector<HTMLElement>('.k7-logomark'), met = metBoopis();
    if (ledger().bots === 'later') writeLedger({ bots: 'todo' });
    /* met already (an earlier launch): no second birth; the mark dips out and Bots opens on the chat where it stands */
    const go = met ? new Promise<void>((done) => { const e = tokenMs('--dur-dip-edge', 90); mark?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: e, fill: 'forwards' }); window.setTimeout(done, e); }) : mark ? morphMark(mark, boopisOrb) : Promise.resolve();
    void go.then(() => {
      switching = false; handoffClock.due = false; count = null; meetBoopis();
      /* the canvas stays as it is while the tab switches: a plain new-session canvas drawn now would show a second mark under the bot */
      leaving = true; window.setTimeout(() => { leaving = false; }, tokenMs('--dur-hold', 1000) * 2);
      writeLedger({ sessions: 'done' });
      switchToBots(() => { if (met) emit('hx:bot-select', { id: 'boopis', from: 'first-run' }); else emit('hx:onboarding-bots', { from: 'handoff' }); });
    });
  };
  /* the walk (owner, 15 Dec): each step counts down in its quiet line and goes on by itself; its own controls stay optional */
  let walkTick = 0, walkCount = STEP_SECONDS, walkFor: string | null = null, touched = false;
  let stirAt = 0, px = NaN, py = NaN;
  const stopWalk = (): void => { window.clearInterval(walkTick); walkTick = 0; walkFor = null; stirAt = 0; };
  /* a pause comes only from what the person does once the step is on screen (a move over its card, a key, keyboard focus, a menu), never
     from a pointer resting where the card was drawn; it ends as the pointer leaves or after a quiet while, the count again from its full length */
  const fullCount = (): number => (walkFor === 'careful' ? CAREFUL_SECONDS : STEP_SECONDS);
  const countLine = (): void => {   /* a paused count is not shown: the button alone says what Use does */
    const said = canvasSlot.querySelector<HTMLElement>('[data-first-count]'), line = said?.closest<HTMLElement>('.ss-new__auto');
    if (said && !stirAt && walkFor === 'careful') said.textContent = carefulCount(CAREFUL[last?.careful ?? DEFAULT_CAREFUL].name, walkCount);
    line?.toggleAttribute('data-paused', !!stirAt); if (stirAt) line?.setAttribute('aria-hidden', 'true'); else line?.removeAttribute('aria-hidden');
  };
  const stir = (): void => { if (!walkTick) return; stirAt = Date.now(); countLine(); };
  const settle = (): void => { if (!stirAt) return; stirAt = 0; walkCount = fullCount(); countLine(); };
  const ON_CARD = '.k7-block, .ss-new__launch, [data-launch], [data-first], [data-first-careful]';
  document.addEventListener('pointermove', (e) => {   /* a move, not the engine's own check of a pointer that stood still while the card came */
    const moved = !!(e.movementX || e.movementY) || (!Number.isNaN(px) && (e.clientX !== px || e.clientY !== py)), t = e.target as Element | null;
    px = e.clientX; py = e.clientY;
    if (moved && t?.closest?.(ON_CARD) && canvasSlot.contains(t)) stir(); else if (moved) settle();
  }, { capture: true, passive: true });
  canvasSlot.addEventListener('pointerleave', settle);
  canvasSlot.addEventListener('keydown', stir);
  canvasSlot.addEventListener('focusin', (e) => { try { if ((e.target as Element).matches(':focus-visible')) stir(); } catch { /* no :focus-visible here */ } });
  const goOn = (step: string): void => {
    if (step === 'careful') { actions.firstRun?.('careful', last?.careful ?? ''); return; }
    if (ledger().bots === 'done') { writeLedger({ sessions: 'done' }); o.redraw?.(); return; }
    /* the live provider may say late whether the engine has the bot's part: it is waited for a bounded while, then only a "no" ends here */
    let tries = 0;
    const handOver = (): void => {
      if (data().onboarding) { handoffClock.due = true; o.redraw?.(); return; }
      if (++tries < 10) { window.setTimeout(handOver, tokenMs('--dur-hold', 1000)); return; }
      writeLedger({ sessions: 'done' }); o.redraw?.();
    };
    handOver();
  };
  const startWalk = (step: string): void => {
    if (walkFor === step && walkTick) return;
    if (step === 'careful' && touched) return;
    stopWalk(); walkFor = step; walkCount = step === 'careful' ? CAREFUL_SECONDS : STEP_SECONDS;
    walkTick = window.setInterval(() => {
      if (handoffClock.hold || host.hidden) return;
      if (document.querySelector('.k7-menu[data-floating]')) stir();
      if (stirAt) { if (Date.now() - stirAt >= tokenMs('--dur-hold', 1000) * STEP_SECONDS) settle(); return; }   /* quiet for three holds: on again */
      walkCount -= 1;
      if (walkCount > 0) countLine();
      if (walkCount <= 0) { stopWalk(); goOn(step); }
    }, 1000);
  };
  /* the walk (onboarding/tour.ts): the part a beat talks about is lit, the beat stands long enough to read, a press hurries it */
  let beatTimer = 0, beatAt = -1, clearDraft: () => void = () => undefined, coming = 0, drawnView: LaunchView | null = null;
  const endBeat = (): void => { window.clearTimeout(beatTimer); beatTimer = 0; clearDraft(); clearDraft = () => undefined; };
  const nextBeat = (): void => {
    endBeat(); beatAt = -1;
    if (tour.beat + 1 >= BEATS.length) tour.done = true; else tour.beat += 1;
    saveBeat(tour.done ? BEATS.length : tour.beat);
    o.redraw?.();
  };
  const lightFor = (v: LaunchView): void => {
    const app = document.getElementById('hx-app'), b = v.firstRun?.step === 'tour' ? BEATS[v.firstRun.beat ?? 0] : null, lit = app?.getAttribute('data-tour-lit');
    /* one clock: a beat's light leaves with its words and the next comes in with the next words (stepCanvas's `words`) */
    if (coming) { if (lit) app?.setAttribute('data-tour-lit', 'canvas'); return; }
    if (b) app?.setAttribute('data-tour-lit', b.lit);
    else if (lit && lit !== 'off') { app?.setAttribute('data-tour-lit', 'off'); window.setTimeout(() => { if (app?.getAttribute('data-tour-lit') === 'off') app.removeAttribute('data-tour-lit'); }, tokenMs('--dur-2', 200)); }
    if (!b) { endBeat(); beatAt = -1; return; }
    if (beatAt === tour.beat || handoffClock.hold || host.hidden === true) return;
    beatAt = tour.beat;
    const say = canvasSlot.querySelector<HTMLElement>('.ss-new__canvas[data-tour] .ss-new__say'), mine = tour.beat;
    /* the composer's beat stands once its example has shown what a mark is for (tour.ts showDraft), the line's own time then does not count */
    const shown = (): void => { if (beatAt === mine) beatTimer = window.setTimeout(nextBeat, tokenMs('--dur-hold', 1000)); };
    if (b.id === 'composer') clearDraft = showDraft(composerSlot, reduced(), shown);
    if (b.id === 'list') clearDraft = showRows(document.getElementById('hx-list-session'), FIRST_ASKS, reduced());
    /* its line is written in as speech; the beat's time starts once it is all there */
    const stand = (): void => { if (beatAt === mine && b.id !== 'composer') beatTimer = window.setTimeout(nextBeat, beatMs(b)); };
    if (say) { const stop = writeIn(say, b.line, reduced(), stand), was = clearDraft; clearDraft = () => { stop(); was(); }; } else stand();
  };
  canvasSlot.addEventListener('click', (e) => { if (beatAt >= 0 && !(e.target as Element).closest('[data-first]')) nextBeat(); });   /* Pick up's own press is not a hurry */
  /* the mark stands right beside what it talks about, placed from that part's own rectangle: the top of the list, the composer's top */
  const placeBeat = (c: HTMLElement, was: HTMLElement | null): void => {
    const at = c.getAttribute('data-tour'), box = (was ?? host).getBoundingClientRect(), gap = parseFloat(getComputedStyle(c).getPropertyValue('--sp-4')) || 16;
    const list = at === 'list' ? document.getElementById('hx-sidebar-list')?.getBoundingClientRect() : null, comp = at === 'composer' ? composerSlot.getBoundingClientRect() : null;
    if (list?.height) c.style.paddingTop = String(Math.max(0, list.top - box.top)) + 'px';
    if (comp?.height) { const hb = host.getBoundingClientRect(); c.style.bottom = String(Math.max(0, hb.bottom - comp.top + gap * 11)) + 'px'; }   /* above the composer, clear of the readings that open over its mark */
  };
  document.addEventListener('keydown', (e) => { if (beatAt >= 0 && !host.hidden && host.isConnected && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); nextBeat(); } });
  /* O-H01: as the hand-off's line comes, the mark looks over at the Bots tab with a blink, and back at you (the speaker's turn) */
  const lookOver = (v: LaunchView): void => {
    const logo = canvasSlot.querySelector<HTMLElement & { look?: (x?: number, y?: number) => unknown; blink?: () => unknown }>('boopis-logo');
    if (v.firstRun?.step !== 'handoff') return;
    showSwitch();   /* the switch comes in as the mark looks at it: the person sees where the bots live */
    if (!logo?.look) return;
    logo.look(-1, 1); logo.blink?.();
    window.setTimeout(() => { logo.look?.(); readyBots(); }, tokenMs('--dur-hold', 1000));
  };
  /* mark A goes on speaking at each step as it arrives (clip O-M6b): it looks at what it asks for and back at you (a folder, the
     recommended row), is glad at Ready, and looks over at the Bots tab at the hand-off */
  const react = (v: LaunchView): void => {
    const step = v.firstRun?.step, logo = canvasSlot.querySelector<HTMLElement>('boopis-logo');
    if (step === 'handoff') { lookOver(v); return; }
    if (step === 'ready') { gladThen(logo); return; }
    if (step === 'tour') return;
    const target = step === 'careful' ? canvasSlot.querySelector('[data-first-careful][aria-checked="true"], [data-first-careful].is-on, [data-first-careful]') : step === 'resume' ? canvasSlot.querySelector('[data-first="pickup"]') : null;
    if (target) lookAtThen(logo, target);
  };
  onMarkLanded(() => { if (last && !host.hidden) react({ ...last, firstRun: firstRunStep(last, { count }) ?? null }); });
  let drawnStep: string | null = null;
  const text = (): HTMLElement | null => composerSlot.querySelector<HTMLElement>('.k7-composer__text');
  function drawComposer(v: LaunchView): void {
    const ph = v.firstRun ? 'What should change?' : v.folder === null ? 'Add a folder to start' : v.model === null ? 'Choose a model to start' : 'What should change?' + (triggerHint() ? ' ' + triggerHint() : '');
    const keep = v.firstRun ? '' : text()?.textContent ?? data().sessions.draft();   /* nothing of the walk's example is kept */
    const hints = { hint: HINT, hintEnd: HINT_END };
    composerSlot.replaceChildren(kit.composer({ kind: 'session', placeholder: ph, label: 'Message', ...hints, voiceSetup: voiceNeedsSetup(), micOff: micUnavailable(), ...(keep ? { text: keep } : {}) }));
    tools.drawn();
    const c = composerSlot.querySelector<HTMLElement>('[data-kit~="Composer"]');
    if (c) wireTriggers(c, { sessionId: () => null, cwd: () => data().sessionControls?.launch.get()?.folder ?? null });   /* QA B4: idle too */
    text()?.setAttribute('data-hx-focus', 'composer');
  }
  function drawNotice(): void {
    const n = data().limits?.get() ?? null;
    if (!n || n.id === dismissed) { noticeSlot.replaceChildren(); return; }
    noticeSlot.replaceChildren(kit.notice({ icon: 'clock', title: n.title, text: ', ' + n.detail, place: 'page', actions: later('usage') ? [{ label: 'Get more usage', ghost: true, value: 'more' }] : [], dismiss: true, attrs: { 'data-limit': n.id } }));
  }
  const tools = composeTools(composerSlot, { botId: () => null });
  noticeSlot.addEventListener('click', (e) => { if ((e.target as Element).closest('[data-dismiss]')) { dismissed = noticeSlot.querySelector<HTMLElement>('[data-limit]')?.dataset['limit'] ?? null; drawNotice(); } });
  /* a session started from the first run's canvas ends its Sessions part (a Later at the hand-off came back here to type) */
  const send = (e: Event, background: boolean): void => {
    if (o.send((e as CustomEvent<{ text: string }>).detail.text, background) === false) { e.preventDefault(); return; }
    if (ledger().sessions === 'ready') { stopWalk(); handoffClock.due = false; writeLedger({ sessions: 'done' }); }
  };
  composerSlot.addEventListener('ui:send', (e) => { send(e, false); });
  composerSlot.addEventListener('ui:steer', (e) => { send(e, true); });   /* ctrl Enter: in the background */
  data().limits?.subscribe(() => { drawNotice(); });
  let was = ledger().sessions;   /* a replay (onboarding/again.ts): the Sessions part from its start, locked, nothing put off */
  on('hx:onboarding', () => { const now = ledger().sessions; if (now === 'careful' && was !== 'careful') { lockHold.off = false; canvasResume.later = false; handoffClock.due = false; tour.beat = 0; tour.done = false; saveBeat(0); syncLock(); } was = now; if (!host.hidden) o.redraw?.(); });
  return {
    show(v0) {
      last = v0;
      if (leaving) return;
      const v0r = v0.firstRun !== undefined ? v0.firstRun : firstRunStep(v0, { count }) ?? null, walking = !!v0r && WALK.includes(v0r.step);
      /* how careful sets the person's default, shown as picked; the first run draws no folder (owner, 15 Dec: an onboarding, not a project) */
      const v: LaunchView = { ...v0, ...(v0r && v0r.step !== 'resume' ? { folder: null } : {}), firstRun: v0r?.step === 'careful' && !touched ? { ...v0r, count: walkFor === 'careful' ? walkCount : CAREFUL_SECONDS } : v0r, ...(v0r?.step === 'careful' && picked ? { careful: picked, fellBack: false } : {}) };
      if (v.firstRun?.step === 'resume') void refreshPlanTitle(savedAnswers()).then((changed) => { if (changed && !host.hidden) o.redraw?.(); });   /* the receipt names the plan as the host has it now */
      /* the hand-off counts down once, then opens Bots by itself (O-H01, the owner's recommended way; Later stops it) */
      if (v.firstRun?.step === 'handoff' && !tick && count !== null) {
        tick = window.setInterval(() => {
          if (count === null || handoffClock.hold) return;
          count -= 1;
          if (last && !host.hidden) this.show(last);
          if (count <= 1) toBots();   /* the morph plays through the last second (O-M8: the mark becomes the bot, then the tab switches) */
        }, 1000);
      }
      const next = JSON.stringify(walking && v.firstRun ? { ...v, firstRun: { ...v.firstRun, count: null } } : v);   /* a walk step's seconds change in place */
      /* the countdown's seconds change its words in place: the mark is never drawn again while it looks over at the Bots tab */
      const said = v.firstRun?.step === 'handoff' && v.firstRun.count != null ? canvasSlot.querySelector('[data-first-count]') : null;
      if (said && next !== sig && sig === JSON.stringify({ ...v, firstRun: { ...v.firstRun, count: Number(said.getAttribute('data-first-count')) } })) {
        said.textContent = 'Opening Bots in ' + String(v.firstRun?.count) + ' s'; said.setAttribute('data-first-count', String(v.firstRun?.count)); sig = next;
      }
      if (next !== sig || !canvasSlot.firstElementChild) {
        sig = next;
        const was = canvasSlot.firstElementChild as HTMLElement | null, step = v.firstRun ? v.firstRun.step + (v.firstRun.step === 'tour' ? String(v.firstRun.beat) : '') : null, fresh = launchCanvas(v, actions);
        placeBeat(fresh, was);
        /* the first run's step changed: the speaker travels to the next one and its words come in (never a cut on the canvas) */
        const n = ++coming, inShow = { now: true }; drawnView = v;   /* words that come at once (no motion) are lit by this show, after its composer */
        if (was && step && drawnStep && step !== drawnStep && !host.hidden) stepCanvas(was, fresh, canvasSlot, () => { react(v); }, () => { if (n !== coming) return; coming = 0; if (!inShow.now && drawnView) lightFor(drawnView); });
        else { coming = 0; canvasSlot.replaceChildren(fresh); if (step === 'handoff') lookOver(v); if (v.firstRun?.step === 'tour') react(v); }
        drawnStep = step; inShow.now = false;
        drawComposer(v);
      }
      drawNotice();
      host.hidden = false; drawnView = v; if (stirAt) countLine();
      lightFor(v);
      if (walking && v.firstRun && v0.firstRun === undefined) startWalk(v.firstRun.step); else if (!walking) stopWalk();
      root.setAttribute('data-new', ''); root.removeAttribute('data-drawn');
    },
    hide() { leaving = false; host.hidden = true; root.removeAttribute('data-new'); root.setAttribute('data-drawn', '');   /* a session is drawn, no canvas: the first run's hand-off need not wait for mark A */ stopWalk(); if (tick) { window.clearInterval(tick); tick = 0; } },   /* a redraw hides and shows again: the hand-off goes on where it was */
    get shown() { return !host.hidden; },
    focus() { text()?.focus(); },
    input: text
  };
}
