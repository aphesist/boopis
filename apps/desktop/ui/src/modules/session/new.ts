/* The new session's screen, as board S17 draws it (docs/design/v7/boards: sessionnew.js newSess, sessiontab.js shell): the canvas
   (s0.ts launchCanvas) between the chrome and the composer, and at the foot, centred on the work and 96 over the window's foot where
   the dock sits (24 where it does not): a usage limit that is close as a Notice, then the kit's one-row Composer with its two hints.
   It is the session view's while the open session has not started; the first message starts it. */
import { triggerHint, wireTriggers } from './triggers';
import { el, tokenMs } from '../../core/dom';
import { kit } from '@boopis/ui';
import { data } from '../../data';
import type { LaunchActions, LaunchView } from './s0';
import { launchCanvas } from './s0';
import { composeTools, later, micUnavailable, voiceNeedsSetup } from '../chat/compose';
import { emit, on } from '../../core/bus';
import { ledger, meetBoopis, metBoopis, partsStartedNow, savedAnswers, writeLedger } from '../onboarding/ledger';
import { refreshPlanTitle, resumeLines } from '../onboarding/ledger-pages';
import { isStep, setDefaultCareful } from '../settings/sessions';
import { gladThen, lookAtThen, morphMark, onMarkLanded, stepCanvas } from '../onboarding/motion';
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
  if (v.folder === null) return { step: 'folder' };
  if (v.model === null) return null;
  /* the hand-off is the boopis bot's birth: once it has been met (the Bots tab opened first, O-X04) there is none to hand over to */
  if (l.sessions === 'ready' && handoffClock.due && l.bots === 'todo' && handoff && data().onboarding && !metBoopis()) return { step: 'handoff', count: handoff.count };
  return { step: l.sessions };
}
/** Ready stands this many seconds, then the hand-off begins by itself (O-S04: "The hand-off begins from here"); typing or a pick holds it */
export const READY_SECONDS = 3;
/** the hand-off counts down from this many seconds, then opens Bots by itself (O-H01: "Opening Bots in 3 s"), Later there the whole time.
    `hold` stops both clocks (the lab's stills); `due`: Ready has stood its while */
export const HANDOFF_SECONDS = 3;
export const handoffClock = { hold: false, due: false };
/** O-X01 on the canvas: a Sessions part left open in an earlier launch asks first; `asked` once answered (the lab's stills set it),
    `later`: Finish later, so the canvas stays plain until the next launch */
export const canvasResume = { asked: false, later: false };

export function mountNew(root: HTMLElement, o: { actions: LaunchActions; /** false: not sent, the text stays in the composer */ send(text: string, background: boolean): boolean | void; /** draw it again (the launch settings changed) */ redraw?(): void }): NewScreen {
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
  let count: number | null = HANDOFF_SECONDS, tick = 0, last: LaunchView | null = null;
  const actions: LaunchActions = {
    ...o.actions,
    firstRun(what, value) {
      if (what === 'pick') { if (isStep(value)) { setDefaultCareful(value); o.redraw?.(); } return; }
      if (what === 'careful') { if (isStep(value)) setDefaultCareful(value); writeLedger({ sessions: 'ready' }); o.redraw?.(); return; }
      if (what === 'suggest') { const t = text(); if (t) { t.textContent = value; t.dispatchEvent(new Event('input', { bubbles: true })); t.focus(); } return; }
      if (what === 'pickup' || what === 'again' || what === 'finish') {
        canvasResume.asked = true; canvasResume.later = what === 'finish';
        if (what === 'again') writeLedger({ sessions: 'careful' });
        o.redraw?.(); return;
      }
      window.clearInterval(tick);
      if (what === 'later') { if (switching) return; handoffClock.due = false; writeLedger({ bots: 'later' }); o.redraw?.(); return; }
      if (what === 'bots') toBots();
    }
  };
  /* the switch (O-H01, clip O-M8): the oo mark becomes the boopis bot where it stands, then the Bots tab opens on its chat (motion.ts) */
  let switching = false, leaving = false;
  const toBots = (): void => {
    if (switching) return;
    switching = true; window.clearInterval(tick); tick = 0;
    const mark = canvasSlot.querySelector<HTMLElement>('.k7-logomark');
    void (mark ? morphMark(mark, boopisOrb) : Promise.resolve()).then(() => {
      switching = false; handoffClock.due = false; count = null; meetBoopis();
      /* the canvas stays as it is while the tab switches: a plain new-session canvas drawn now would show a second mark under the bot */
      leaving = true; window.setTimeout(() => { leaving = false; }, tokenMs('--dur-hold', 1000) * 2);
      writeLedger({ sessions: 'done' }); emit('hx:onboarding-bots', { from: 'handoff' });
    });
  };
  /* Ready's while: it runs while Ready shows with nothing typed, and stops for good once the person types or picks a way to start */
  let dwell = 0, held = false;
  const stopDwell = (): void => { window.clearTimeout(dwell); dwell = 0; };
  const startDwell = (v: LaunchView): void => {
    if (dwell || held || handoffClock.due || v.firstRun?.step !== 'ready' || ledger().bots !== 'todo' || !data().onboarding || metBoopis()) return;
    dwell = window.setTimeout(() => { dwell = 0; if (handoffClock.hold || held || host.hidden) return; handoffClock.due = true; o.redraw?.(); }, READY_SECONDS * 1000);
  };
  /* O-H01: as the hand-off's line comes, the mark looks over at the Bots tab with a blink, and back at you (the speaker's turn) */
  const lookOver = (v: LaunchView): void => {
    const logo = canvasSlot.querySelector<HTMLElement & { look?: (x?: number, y?: number) => unknown; blink?: () => unknown }>('boopis-logo');
    if (v.firstRun?.step !== 'handoff' || !logo?.look) return;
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
  composerSlot.addEventListener('input', () => { if (dwell && text()?.textContent) { held = true; stopDwell(); } });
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
    if (ledger().sessions === 'ready') { stopDwell(); handoffClock.due = false; writeLedger({ sessions: 'done' }); }
  };
  composerSlot.addEventListener('ui:send', (e) => { send(e, false); });
  composerSlot.addEventListener('ui:steer', (e) => { send(e, true); });   /* ctrl Enter: in the background */
  data().limits?.subscribe(() => { drawNotice(); });
  on('hx:onboarding', () => { if (!host.hidden) o.redraw?.(); });
  return {
    show(v0) {
      last = v0;
      if (leaving) return;
      const v: LaunchView = { ...v0, firstRun: v0.firstRun !== undefined ? v0.firstRun : firstRunStep(v0, { count }) ?? null };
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
      const next = JSON.stringify(v);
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
      startDwell(v);
      host.hidden = false;
      root.setAttribute('data-new', ''); root.removeAttribute('data-drawn');
    },
    hide() { leaving = false; host.hidden = true; root.removeAttribute('data-new'); root.setAttribute('data-drawn', '');   /* a session is drawn, no canvas: the first run's hand-off need not wait for mark A */ stopDwell(); if (tick) { window.clearInterval(tick); count = null; } },
    get shown() { return !host.hidden; },
    focus() { text()?.focus(); },
    input: text
  };
}
