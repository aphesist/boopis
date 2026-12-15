/* The new session's screen, as board S17 draws it (docs/design/v7/boards: sessionnew.js newSess, sessiontab.js shell): the canvas
   (s0.ts launchCanvas) between the chrome and the composer, and at the foot, centred on the work and 96 over the window's foot where
   the dock sits (24 where it does not): a usage limit that is close as a Notice, then the kit's one-row Composer with its two hints.
   It is the session view's while the open session has not started; the first message starts it. */
import { triggerHint, wireTriggers } from './triggers';
import { el, tokenMs } from '../../core/dom';
import { kit } from '@boopis/ui';
import { data } from '../../data';
import type { LaunchActions, LaunchView } from './s0';
import type { CarefulStep } from '../../data/session-s0';
import { launchCanvas } from './s0';
import { composeTools, later, micUnavailable, voiceNeedsSetup } from '../chat/compose';
import { emit, on } from '../../core/bus';
import { ledger, meetBoopis, metBoopis, partsStartedNow, savedAnswers, writeLedger } from '../onboarding/ledger';
import { refreshPlanTitle, resumeLines } from '../onboarding/ledger-pages';
import { isStep, setDefaultCareful } from '../settings/sessions';
import { gladThen, lookAtThen, morphMark, onMarkLanded, stepCanvas } from '../onboarding/motion';
import { installLock, lockHold, showSwitch, syncLock } from '../onboarding/lock';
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
export function firstRunStep(v: Pick<LaunchView, 'folder' | 'model'>, handoff: { count: number | null } | null): NonNullable<LaunchView['firstRun']> | null {
  const l = ledger();
  if (l.sessions !== 'careful' && l.sessions !== 'ready') return null;
  if (canvasResume.later) return null;
  const bots = l.bots === 'todo' && !!data().onboarding, what = v.folder === null ? 'a project folder' : l.sessions === 'careful' ? 'how careful sessions should be' : '';
  if (!canvasResume.asked && !partsStartedNow() && (what || bots)) {
    const lines = resumeLines(savedAnswers());
    return { step: 'resume', lede: 'Next: ' + [what, bots ? 'your bots' : ''].filter(Boolean).join(', then ') + '.', ...(lines.length ? { lines } : {}) };
  }
  if (v.folder === null && !walk.noFolder) return { step: 'folder' };
  /* after Sessions the first run always goes on to the bot's part while it is not finished: met or not, put off before or not (owner, 15 Dec) */
  if (l.sessions === 'ready' && handoffClock.due && l.bots !== 'done' && handoff && data().onboarding) return { step: 'handoff', count: handoff.count };
  return { step: l.sessions };
}
/** how long a step stands before the mark goes on by itself (owner, 15 Dec): the folder is optional (ten holds, --dur-hold), how careful
    waits for the person, Ready is a beat; the pointer on the step's card, a menu or the folder dialog pauses it */
const WAIT: Readonly<Record<string, number>> = { folder: 10, ready: 3 };
const STEP_SECONDS = 10;
/** the walk went on past O-S01 with no folder added (the folder stays optional) */
const walk = { noFolder: false };
const WALK: readonly string[] = ['folder', 'ready'];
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
  let count: number | null = HANDOFF_SECONDS, tick = 0, last: LaunchView | null = null, picked: CarefulStep | null = null, refused: string | null = null;
  const actions: LaunchActions = {
    ...o.actions,
    firstRun(what, value) {
      if (what === 'nofolder') { stopWalk(); walk.noFolder = true; o.redraw?.(); return; }
      /* the step holds what the person picked (the live launch reads its setting once): the row, the button's words and Use follow it */
      if (what === 'pick') { if (isStep(value)) { picked = value; refused = null; setDefaultCareful(value); void data().sessionControls?.setCareful(value).then((why) => { if (picked === value) { refused = why; o.redraw?.(); } }, () => undefined); o.redraw?.(); } return; }
      if (what === 'careful') { const st = picked ?? value; if (isStep(st)) { setDefaultCareful(st); void data().sessionControls?.setCareful(st).catch(() => null); } picked = null; refused = null; writeLedger({ sessions: 'ready' }); o.redraw?.(); return; }
      if (what === 'suggest') { const t = text(); if (t) { t.textContent = value; t.dispatchEvent(new Event('input', { bubbles: true })); t.focus(); } return; }
      if (what === 'pickup' || what === 'again' || what === 'finish') {
        canvasResume.asked = true; canvasResume.later = what === 'finish'; if (what === 'finish') { lockHold.off = true; syncLock(); }
        if (what === 'again') writeLedger({ sessions: 'careful' });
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
      if (met) emit('hx:bot-select', { id: 'boopis', from: 'first-run' }); else emit('hx:onboarding-bots', { from: 'handoff' });
    });
  };
  /* the walk (owner, 15 Dec): each step counts down in its quiet line and goes on by itself; its own controls stay optional */
  let walkTick = 0, walkCount = STEP_SECONDS, walkFor: string | null = null, folderOpen = false;
  const stopWalk = (): void => { window.clearInterval(walkTick); walkTick = 0; walkFor = null; };
  const paused = (): boolean => handoffClock.hold || host.hidden === true || folderOpen || !!document.querySelector('.k7-menu[data-floating]') ||
    !!canvasSlot.querySelector('.k7-block:hover, .ss-new__launch:hover, [data-launch]:hover, [data-first]:hover, [data-first-careful]:hover');
  const goOn = (step: string): void => {
    if (step === 'folder') { walk.noFolder = true; o.redraw?.(); return; }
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
    stopWalk(); walkFor = step; walkCount = WAIT[step] ?? STEP_SECONDS; folderOpen = false;
    walkTick = window.setInterval(() => {
      if (paused()) return;
      walkCount -= 1;
      const said = canvasSlot.querySelector('[data-first-count]'); if (said && walkCount > 0) said.textContent = 'Next in ' + String(walkCount) + ' s';
      if (walkCount <= 0) { stopWalk(); goOn(step); }
    }, 1000);
  };
  window.addEventListener('focus', () => { folderOpen = false; });   /* the system's folder dialog closed */
  /* O-H01: as the hand-off's line comes, the mark looks over at the Bots tab with a blink, and back at you (the speaker's turn) */
  const lookOver = (v: LaunchView): void => {
    const logo = canvasSlot.querySelector<HTMLElement & { look?: (x?: number, y?: number) => unknown; blink?: () => unknown }>('boopis-logo');
    if (v.firstRun?.step !== 'handoff') return;
    showSwitch();   /* the switch comes in as the mark looks at it: the person sees where the bots live */
    if (!logo?.look) return;
    logo.look(-1, 1); logo.blink?.();
    window.setTimeout(() => { logo.look?.(); }, tokenMs('--dur-hold', 1000));
  };
  /* mark A goes on speaking at each step as it arrives (clip O-M6b): it looks at what it asks for and back at you (a folder, the
     recommended row), is glad at Ready, and looks over at the Bots tab at the hand-off */
  const react = (v: LaunchView): void => {
    const step = v.firstRun?.step, logo = canvasSlot.querySelector<HTMLElement>('boopis-logo');
    if (step === 'handoff') { lookOver(v); return; }
    if (step === 'ready') { gladThen(logo); return; }
    const target = step === 'folder' ? canvasSlot.querySelector('[data-launch="folder"]') : step === 'careful' ? canvasSlot.querySelector('[data-first-careful][aria-checked="true"], [data-first-careful].is-on, [data-first-careful]') : step === 'resume' ? canvasSlot.querySelector('[data-first="pickup"]') : null;
    if (target) lookAtThen(logo, target);
  };
  onMarkLanded(() => { if (last && !host.hidden) react({ ...last, firstRun: firstRunStep(last, { count }) ?? null }); });
  let drawnStep: string | null = null;
  const text = (): HTMLElement | null => composerSlot.querySelector<HTMLElement>('.k7-composer__text');
  function drawComposer(v: LaunchView): void {
    const ph = v.folder === null ? 'Add a folder to start' : v.model === null ? 'Choose a model to start' : v.firstRun?.step === 'careful' ? 'Pick how careful first' : 'What should change?' + (triggerHint() ? ' ' + triggerHint() : '');
    const keep = text()?.textContent ?? data().sessions.draft();
    const hints = v.firstRun?.step === 'folder' ? { hint: 'Sessions start in a folder' } : { hint: HINT, hintEnd: HINT_END };   /* O-S01's line under it */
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
  on('hx:onboarding', () => { const now = ledger().sessions; if (now === 'careful' && was !== 'careful') { walk.noFolder = false; lockHold.off = false; canvasResume.later = false; handoffClock.due = false; syncLock(); } was = now; if (!host.hidden) o.redraw?.(); });
  return {
    show(v0) {
      last = v0;
      if (leaving) return;
      const v0r = v0.firstRun !== undefined ? v0.firstRun : firstRunStep(v0, { count }) ?? null, walking = !!v0r && WALK.includes(v0r.step);
      /* how careful sets the person's default: the pick is shown as picked; where this folder's launch refused it, the host's reason says so */
      const why = v0r?.step === 'careful' && refused && v0.folder !== null ? refused : null;
      const v: LaunchView = { ...v0, firstRun: v0r && why ? { ...v0r, why } : v0r, ...(v0r?.step === 'careful' && picked ? { careful: picked, fellBack: false } : {}) };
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
        const was = canvasSlot.firstElementChild as HTMLElement | null, step = v.firstRun?.step ?? null, fresh = launchCanvas(v, actions);
        /* the first run's step changed: the speaker travels to the next one and its words come in (never a cut on the canvas) */
        if (was && step && drawnStep && step !== drawnStep && !host.hidden) stepCanvas(was, fresh, canvasSlot, () => { react(v); });
        else { canvasSlot.replaceChildren(fresh); if (step === 'handoff') lookOver(v); }
        drawnStep = step;
        drawComposer(v);
      }
      drawNotice();
      host.hidden = false;
      if (walking && v.firstRun && v0.firstRun === undefined) startWalk(v.firstRun.step); else if (!walking) stopWalk();
      root.setAttribute('data-new', ''); root.removeAttribute('data-drawn');
    },
    hide() { leaving = false; host.hidden = true; root.removeAttribute('data-new'); root.setAttribute('data-drawn', '');   /* a session is drawn, no canvas: the first run's hand-off need not wait for mark A */ stopWalk(); if (tick) { window.clearInterval(tick); tick = 0; } },   /* a redraw hides and shows again: the hand-off goes on where it was */
    get shown() { return !host.hidden; },
    focus() { text()?.focus(); },
    input: text
  };
}
