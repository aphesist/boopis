/* The first run's part (a), setup (boards O-P01 to O-P04, O01's "(a) Setup"): the whole window before the app, on the kit's SetupPage.
   Hello while the host gets the engine ready, the settings boopis needs, a model to think with, then (with `drafts`) Try it; the app
   opens after it, where the Sessions part carries on (ledger.ts, modules/session). It is driven by the host's setup (`SetupBridge`:
   the steps, the open form, the progress) and the providers' states (`ProvidersBridge`); it knows no setup logic of its own. A secret
   goes from its Field to the host and no further.

   Replaces the v6 first-run view (`host/first-run.ts`: a checklist, the hub of every provider, a summary with the ladder, optional
   Connectors and Store steps): round 3 draws one model question, and the rest lives in Settings › Models and Connectors. */
import { card as hostCard, copyText, kit, labMark, markHTML, modelMark } from '@boopis/ui';
import type { SetupAction, SetupPageOpts } from '@boopis/ui';
import '../cards';
import { useFormsHost } from '../cards/forms-host';
import { focusForm } from '../cards/form';
import type { FormsSource } from '../../data/provider';
import type { LaterFeature } from '../../data/types';
import { way as catalogueWay } from '../../data/providers';
import { fromConnectorForm } from '../../host/forms';
import type { Answer, ConnectorLogin, Form_Deserialize } from '../../host/bindings';
import { mountChatgptSignin, tauriChatgptBridge } from '../../host/chatgpt-signin';
import { mountXaiSignin, tauriXaiBridge } from '../../host/xai-signin';
import type { SigninBridge } from '../../host/xai-signin';
import type { ChatgptBridge } from '../../host/chatgpt-signin';
import { CHATGPT_COPY } from '../../host/chatgpt-signin';
import { COPILOT_COPY } from '../../host/copilot-signin';
import { XAI_COPY } from '../../host/xai-signin';
import { offSite, openOnSite } from '../../host/signin-card';

/** the browser did not open (no launcher on this computer): the plain line, never the launcher's own text or the page's address */
const NOT_OPENED = 'The browser did not open.';
async function openPage(copy: Parameters<typeof openOnSite>[0], url: string, open: Parameters<typeof openOnSite>[2]): Promise<'opened' | 'refused' | 'closed'> {
  try { return (await openOnSite(copy, url, open)) ? 'opened' : 'refused'; } catch { return 'closed'; }
}
import type { SigninCopy } from '../../host/signin-card';
import type { SetupBridge, SetupProgress, SetupStatus } from '../../host/setup-bridge';
import { tauriProvidersBridge } from '../../host/providers-bridge';
import type { ProviderState, ProvidersBridge } from '../../host/providers-bridge';
import { useLocalRuntime } from '../../host/local-runtime';
import { inTauri, asHostError } from '../../host/bridge';
import { loginFor } from '../../host/logins';
import { windowControls as hostWindowControls } from '../../host/window-controls';
import type { WindowControls } from '../../host/window-controls';
import { reduced } from '../../core/dom';
import { openApp, seatSpeaker, speakerOf, warmFaces } from './motion';
import { logger } from '../../core/log';
import { asV7 } from '../session/s0';
import { allRows, choiceFor, foundRows, keyMeaning, keyTiles, nameOf, planTiles, primaryOf, unavailableHere } from './model';
import type { LabTile, ModelRow } from './model';
import { ledger, markSetup, refuseWay, refusedWays, saveAnswers, savedAnswers, setupMark, stampRecord, startParts } from './ledger';
import { refreshPlanTitle, resumePage, returningPage, type Returning } from './ledger-pages';
import { askInPlace, keepReading, noteInPlace, recordedRead, tryPage, wayOn, type TryReader, type TryRead } from './try-it';
import { liveTry, readerWithin, startLive, type LiveTry } from './try-live';
import { applyPage, faceOf, movedInPlace, readyStatus, roomOf, stagesOnApply } from './waits';

const log = logger('first-run');

/** What a setup form may offer beside its fields: a provider's sign-in from the host's own table (Claude Code's `claude auth login`),
    boopis's own ChatGPT sign-in, and pages to open */
export interface SetupSignins {
  chatgpt: ChatgptBridge;
  /** boopis's own SuperGrok sign-in (ADR-0039); a form that offers it needs it */
  xai?: SigninBridge;
  /** the host's sign-in for a provider id in its table; it never runs a command a form names */
  login: (provider: string) => Promise<ConnectorLogin>;
  open: (url: string) => Promise<void>;
}
/** the lab's real host for each sign-in way the host runs itself: the first-run screen opens a sign-in page only on it (the card's check) */
const SIGNIN_COPY: Record<string, Pick<SigninCopy, 'site'>> = { 'openai.signin': CHATGPT_COPY, 'xai.signin': XAI_COPY, 'github-copilot.signin': COPILOT_COPY };
export function tauriSignins(): SetupSignins {
  const chatgpt = tauriChatgptBridge();
  return { chatgpt, xai: tauriXaiBridge(), login: async (provider) => (await import('../../host/connectors-bridge')).tauriConnectorsBridge().login(provider), open: (url) => chatgpt.open(url) };
}

/** The sign-in and the pages a setup form offers, drawn under its card. `next` runs setup again once a sign-in finished (the host then
    finds it in place). Returns the element and what takes it away. */
export function formExtras(form: Form_Deserialize, deps: () => SetupSignins, next: () => void): { node: HTMLElement; destroy: () => void } | null {
  const links = form.links ?? [];
  if (!form.signin && links.length === 0) return null;
  const node = document.createElement('div');
  node.className = 'hx-fr__extras';
  node.dataset['formExtras'] = form.form_id;
  let destroy = (): void => undefined;
  const btn = (label: string, variant: 'primary' | 'ghost', on: () => void, extra: Record<string, string> = {}): HTMLButtonElement => {
    const b = kit.button({ label, variant, size: 32, attrs: extra }) as HTMLButtonElement;
    b.addEventListener('click', (e) => { e.preventDefault(); on(); });
    return b;
  };
  for (const [label, url] of links) node.append(btn(label, 'ghost', () => { void deps().open(url); }));
  const signin = form.signin;
  if (signin?.provider === 'chatgpt') destroy = mountChatgptSignin(node, deps().chatgpt, { label: signin.label, onSignedIn: next }).destroy;
  else if (signin?.provider === 'xai' && deps().xai) destroy = mountXaiSignin(node, deps().xai as SigninBridge, { label: signin.label, onSignedIn: next }).destroy;
  else if (signin) {
    const say = document.createElement('p'); say.setAttribute('role', 'status'); say.className = 'k7-type-s hx-fr__say';
    const out = document.createElement('pre'); out.className = 'k7-mono hx-fr__out'; out.hidden = true;
    const go = btn(signin.label, 'primary', () => {
      go.disabled = true; out.hidden = true;
      say.setAttribute('role', 'status');
      say.textContent = 'Finish signing in in your browser.';
      deps().login(signin.provider).then((r) => {
        if (r.ok) { say.textContent = 'Signed in.'; next(); return; }
        go.disabled = false;
        say.setAttribute('role', 'alert');
        say.textContent = r.timed_out ? 'The sign-in took too long.' : 'The sign-in did not finish.';
        if (r.output.length) { out.textContent = r.output.slice(-4).join('\n'); out.hidden = false; }
      }, (e: unknown) => { go.disabled = false; say.setAttribute('role', 'alert'); say.textContent = e instanceof Error ? e.message : 'The sign-in did not start.'; });
    }, { 'data-signin': signin.provider });
    node.append(go, say, out);
  }
  return { node, destroy };
}

export interface FirstRunOptions {
  /** start the steps at once with no hello, and stop after the model question (Settings › Models' "Change models") */
  autostart?: boolean;
  /** the model question's heading in place of "A model to think with" (Change models) */
  title?: string;
  /** the sign-ins a step may run; the host's own when absent */
  signins?: SetupSignins;
  /** the provider commands (the host's own in the app; without them the model question is the host's own form) */
  providers?: ProvidersBridge;
  /** the window's controls for the page's glyphs; the page's own controller when absent */
  windowControls?: WindowControls;
  /** what exists yet (REPASS rule 2): `drafts` shows Try it, recorded (the lab's fixture); the live app passes `reader` (its provider comes after setup) */
  later?: ReadonlySet<LaterFeature>;
  /** the boopis bot's own part of the first run follows the setup (a provider with `DataProvider.onboarding`): only then does the hello
      lede promise sessions and the bots after it (owner test 1, R-copy-8: no claim of what is not there). No provider has it yet */
  guided?: boolean;
  /** whether the computer is online (the page says so over the model question); the browser's own when absent */
  online?: () => boolean;
  /** an upgrade that already has sign-ins, bots or sessions (O-X03): one page with what was found and the one new thing, no first run */
  returning?: Returning;
  /** Try it, live (feedforward 13): the reader once the app has connected after setup (main.ts), null where the plugin has none (no Try it) */
  reader?: () => Promise<TryReader | null>;
}

/** the three ways a step's model question stands: what this computer has (rows), or, with nothing found (`offer`, the first run's page) and
    after "Add another" (`all`), the plans and the keys as tiles */
type ModelMode = 'found' | 'offer' | 'all';
type Screen =
  | { k: 'hello' }
  | { k: 'working'; progress: SetupProgress | null }
  | { k: 'status'; error: string }
  | { k: 'model'; mode: ModelMode; chosen: string | null; error: string; busy: boolean }
  | { k: 'signin'; way: string; phase: 'waiting' | 'failed'; message: string } | { k: 'apply'; way: string | null; name: string }   /* apply: the model put in place (waits.ts) */
  | { k: 'try'; phase: 'open' | 'ask'; read?: TryRead } | { k: 'resume' } | { k: 'returning' };


/** Shows the first run's setup if the host says it is needed, and resolves when the person is through it (or it was not needed). */
export async function runFirstRun(bridge: SetupBridge, mount: HTMLElement = document.body, opts: FirstRunOptions = {}): Promise<void> {
  const check = await bridge.check(), tryLeft = !opts.autostart && setupMark() === 'started' && (!!opts.later?.has('drafts') || !!opts.reader) && !!savedAnswers().model;
  if (!check.needed && !tryLeft && !opts.returning) return;   /* the host is through, unless Try it was left (O-X01) or this is O-X03 */
  if (!opts.autostart && !opts.returning && setupMark() === 'skipped') return;   /* skipped: the app opens; Settings › General › Getting started runs it again */
  if (opts.returning) stampRecord();   /* O-X03 shows once: from the moment it opens, whatever answers it, the ledger is no longer an older one */
  const root = asV7(document.createElement('div'));
  root.className = 'hx-first-run';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'k7-setup-title');
  root.setAttribute('data-layer-host', '');
  mount.append(root);
  const controls = opts.windowControls ?? hostWindowControls();
  const providers: ProvidersBridge | null = opts.providers ?? (inTauri() ? tauriProvidersBridge() : null);
  const has = (f: LaterFeature): boolean => opts.later?.has(f) ?? false;
  const online = opts.online ?? ((): boolean => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  let signins: SetupSignins | null = opts.signins ?? null;
  const deps = (): SetupSignins => (signins ??= tauriSignins());

  return new Promise<void>((resolve) => {
    /* a relaunch after Let's start asks to pick up (O-X01), then goes on at the step the host is on, never the welcome again (QA G5) */
    const resume = !opts.autostart && setupMark() === 'started';
    let screen: Screen = opts.returning ? { k: 'returning' } : opts.autostart ? { k: 'working', progress: null } : resume ? { k: 'resume' } : { k: 'hello' };
    /* the ways the engine refused on this computer are not offered again (QA, G1); the last way used, to remember a refusal by */
    const refused = new Set(refusedWays());
    let lastWay: string | null = null, refusalNote = '';
    const takeNote = (): string => { const n = refusalNote; refusalNote = ''; return n; };
    let status: SetupStatus | null = null;
    let states: ReadonlyMap<string, ProviderState> = new Map();
    let skipping = false, putOff = false, busy = false, typedKey = '';   /* putOff: Finish later, so the next launch asks again (O-X01) */
    /* "Add another" comes in once, staggered, when it is opened; a key's field once, when its tile opens (redraws stand still) */
    let entering = false, openedKey: string | null = null, fadeOut = false;   /* fadeOut: the next draw replaces the step's body in place (Add another, Back): the old one fades out */
    let detach = (): void => undefined, stopSignin = (): void => undefined, detachExtras = (): void => undefined;

    const leave = (): void => {
      stopSignin(); detach(); useFormsHost(null); live?.stop(); live = null; left = true;
      if (!opts.autostart && !opts.returning) { markSetup(putOff ? 'started' : skipping ? 'skipped' : 'none'); startParts(putOff); }   /* Skip setup skips the pages left, never the Sessions part (owner, 15 Dec) */   /* O-X03 changes neither: what setup and the parts said stands */
      openApp(root, ledger().sessions === 'careful' || ledger().sessions === 'ready' ? { markWait: 6000 } : {});   /* every exit goes on to the Sessions part: the speaker waits for mark A (O01 (b)) */
      resolve();
    };
    /* ───────── drawing: one SetupPage per screen, its glyphs wired to the window ───────── */
    /* the entrance (owner test 1): the hello screen builds up the first time it is drawn in this run (once per launch); a later step
       rises in when the step changes (its heading); a redraw of the same step (a busy button) stands still */
    let shown: string | null = null;
    const page = (o: Omit<SetupPageOpts, 'windowParts'>): void => {
      const keep = (document.activeElement as HTMLElement | null)?.dataset['setup'] ?? null;
      detach(); detachExtras(); detachExtras = () => undefined;
      const step = o.title + '|' + (o.mark ?? 'top');
      const enter: SetupPageOpts['enter'] = o.enter ?? (shown === null ? (screen.k === 'hello' ? 'hello' : 'step') : shown !== step ? 'step' : undefined);
      /* a later step: the step it leaves stays one beat as a ghost and fades out over the new one, so nothing is cut (QA G8) */
      const was = shown;
      const old = (enter === 'step' || fadeOut) && was !== null ? root.querySelector<HTMLElement>('.k7-setup') : null;
      const ghost = old && typeof old.animate === 'function' && !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) ? old.cloneNode(true) as HTMLElement : null;
      /* one speaker (O-M6a): the next page wears the same eyes, and a new step's travel brings them from where they stood */
      const from = speakerOf(root), travel = !!from && enter === 'step' && was !== null && o.mark !== 'none';
      if (shown === null) warmFaces();   /* the first page is at rest soon: the faces the next ones wear are worked out then, not as Start is pressed */
      shown = step; fadeOut = false;
      const stage = document.createElement('div');   /* built where nothing is connected, so no logo measures as it comes: one insertion, one layout */
      stage.innerHTML = kit.html.setupPage({ ...o, ...(enter ? { enter } : {}), ...(travel ? { travel } : {}), windowParts: { group: { 'data-win-group': '' }, min: { 'data-win': 'min' }, max: { 'data-win': 'max' }, close: { 'data-win': 'close' } } }) +
        /* the window is undecorated: a strip along its top moves it (and a double press there maximises it), under the glyphs */
        '<div class="hx-fr__bar" data-tauri-drag-region="deep"></div>';
      const sec = stage.querySelector<HTMLElement>('.k7-setup'), seated = from && sec ? seatSpeaker(from, sec, travel) : null;
      kit.wire(stage);
      if (ghost) {   /* after the wiring: the leaving step is a picture, never wired */
        ghost.classList.add('k7-setup--out'); ghost.removeAttribute('data-enter'); ghost.setAttribute('aria-hidden', 'true'); ghost.setAttribute('inert', '');
        ghost.querySelector<HTMLElement>('[data-kit-part~="SetupMark"]')?.style.setProperty('visibility', 'hidden'); stage.append(ghost);
        ghost.addEventListener('animationend', () => ghost.remove(), { once: true }); window.setTimeout(() => ghost.remove(), 600);
      }
      root.replaceChildren(...stage.childNodes); seated?.();
      const group = root.querySelector<HTMLElement>('[data-win-group]'); detach = group ? controls.attach(group) : (): void => undefined;
      const again = keep ? root.querySelector<HTMLElement>('[data-setup="' + CSS.escape(keep) + '"]') : null;
      if (screen.k !== 'try') (again ?? root.querySelector<HTMLElement>('.k7-setup__acts [data-kit~="Button"]:not([disabled]), .k7-setup__body [aria-checked="true"]'))?.focus({ preventScroll: true });   /* not on Try it: its example plays with nothing focused (a ring is the keyboard's); Tab reaches its actions */
      /* where the actions follow the card (a short window) the error is under them: it is brought into view, nothing else moves */
      root.querySelector<HTMLElement>('.k7-setup__alert')?.scrollIntoView?.({ block: 'nearest' });
    };
    const skip = (label = 'Skip setup'): SetupPageOpts['skip'] => (opts.autostart ? undefined : { label, value: 'skip' });
    const draw = (): void => {
      const s = screen;
      if (s.k === 'hello') return page(helloPage(null));
      if (s.k === 'working') return page(helloPage(s.progress));
      if (s.k === 'model') return drawModel(s);
      if (s.k === 'signin') return drawSignin(s);
      if (s.k === 'apply') return page({ ...applyPage(opts.title ?? 'A model to think with', s.name, s.way ? faceOf(s.way, states) : null), skip: skip() });   /* it moves on by itself */
      if (s.k === 'try') return drawTry(s);
      if (s.k === 'resume') { void refreshPlanTitle(savedAnswers()).then((changed) => { if (changed && screen === s) draw(); }); return page(resumePage({ answers: savedAnswers(), tryNext: has('drafts') || !!opts.reader, guided: !!opts.guided })); }   /* the plan's title is the host's now: drawn again if it differs */
      if (s.k === 'returning') return page(returningPage(opts.returning ?? { models: [], bots: 0, sessions: 0 }));
      drawStatus(s.error);
    };
    const helloPage = (p: SetupProgress | null): Omit<SetupPageOpts, 'windowParts'> => ({
      title: opts.title ?? 'Hi, I’m boopis', lede: opts.autostart ? '' : opts.guided ? 'A minute of setup here, then sessions, then your bots. I’ll walk you through it.' : 'A minute of setup, then you can start.', mark: 'hero',
      ...(screen.k === 'working' ? { status: readyStatus(p) } : { actions: [{ label: 'Let’s start', primary: true, value: 'start' }] }),
      skip: skip()
    });

    /* what the host's status asks for now: the model question, another form, a stop, or the end (the engine settings are a step of the
       host's with no question: owner test 1, ADR-0014 amended) */
    const drawStatus = (error: string): void => {
      const st = status;
      if (!st) return page({ ...helloPage(null), error });
      const form = st.form ?? null;
      if (form?.form_id === 'setup.ladder') { screen = { k: 'model', mode: 'found', chosen: null, error: error || takeNote(), busy: false }; void readProviders(true); return; }
      if (form) return drawForm(form, error);
      /* a step stopped: what failed in boopis's words, and the way out (no engine: the documented install command) */
      const stopped = st.steps.find((x) => x.state === 'blocked');
      /* the engine refused the model chosen (QA, G1: "This engine does not include the Claude subscription" with Try again alone, which
         failed the same way on every launch): the choice is dropped, that way is not offered again here, and the model question comes
         back with the reason in one sentence */
      if (stopped && stopped.id === 'models' && bridge.reopen) {
        if (lastWay) { refuseWay(lastWay); refused.add(lastWay); }
        refusalNote = (stopped.detail || stopped.title).split(/(?<=\.)\s/)[0] ?? '';
        void bridge.reopen().then(() => run(null), (e: unknown) => { const said = takeNote(); log.warn('the model question did not reopen', asHostError(e).code); screen = { k: 'status', error: said }; page({ title: 'A model to think with', lede: said || stopped.title, mark: 'top', markState: 'sleeping', actions: [{ label: 'Try again', primary: true, value: 'retry' }], skip: skip() }); });
        return;
      }
      if (stopped) {
        /* the command has a Copy beside it (QA G3: a block to type out by hand) */
        page({
          title: 'Getting boopis ready', lede: stopped.detail || stopped.title, ...roomOf(stopped), mark: 'top', markState: 'sleeping',
          ...(st.install_command ? { bodyHTML: kit.html.well({ kind: 'terminal', text: st.install_command }) + kit.html.button({ label: 'Copy', variant: 'ghost', size: 28, icon: 'copy', attrs: { 'data-copy-install': '' } }) } : {}),
          actions: [{ label: st.install_command ? 'Check again' : 'Try again', primary: true, value: 'retry' }], skip: skip()
        });
        root.querySelector('[data-copy-install]')?.addEventListener('click', () => { if (st.install_command) void copyText(st.install_command); });
        return;
      }
      if (st.done) return finish();
      void run(null);
    };
    /* any other question the host asks (a key it needs): the kit's form card on the page, answered through `setup_advance` */
    const drawForm = (form: NonNullable<SetupStatus['form']>, error: string): void => {
      useFormsHost(hostForms());
      const model = fromConnectorForm(form);
      page({ title: form.title, mark: 'top', bodyHTML: '<div data-fr-form></div>', ...(error ? { error } : {}), skip: skip() });
      const slot = root.querySelector<HTMLElement>('[data-fr-form]');
      const c = hostCard('form', model.spec as unknown as Record<string, unknown>, { size: 'inline' });
      slot?.append(c);
      const more = formExtras(form, deps, () => { void run({ form_id: form.form_id, cancelled: false, values: {}, secrets: {} }); });
      if (more) { slot?.append(more.node); const prev = detachExtras; detachExtras = () => { prev(); more.destroy(); }; }
      queueMicrotask(() => { focusForm(c); });
    };
    const hostForms = (): FormsSource => ({
      submit: (id, outcome) => ask({ form_id: id, cancelled: false, values: outcome.values as Answer['values'], secrets: outcome.secrets as Answer['secrets'] }),
      cancel: (id) => ask({ form_id: id, cancelled: true, values: {}, secrets: {} }),
      signin: () => Promise.reject(new Error('Signing in is not part of this step.')),
      can: { signin: false, upload: false, folder: false }, pickerItems: () => [], pickFolder: () => Promise.resolve(null)
    });

    /* ───────── O-P03: a model to think with ───────── */
    const offered = (): string[] => {
      const p = ((status?.form?.schema as { properties?: Record<string, { enum?: unknown[] }> } | null)?.properties ?? {})['choice'];
      return (p?.enum ?? []).map(String);
    };
    const usable = (rows: ModelRow[]): ModelRow[] => rows.filter((r) => !refused.has(r.way) && !unavailableHere(states.get(r.way)));
    const rowsFor = (mode: ModelMode): ModelRow[] => usable(mode === 'found' ? foundRows(states) : allRows(states)).slice(0, mode === 'found' ? 3 : Infinity);
    const readProviders = async (probe: boolean): Promise<void> => {
      if (!providers) { if (status?.form) drawForm(status.form, ''); return; }
      const [list, local] = await Promise.allSettled([providers.list(), probe ? providers.probe() : Promise.resolve([] as ProviderState[])]);
      const next = new Map<string, ProviderState>();
      if (list.status === 'fulfilled') for (const s of list.value) next.set(s.way, s);
      if (local.status === 'fulfilled') for (const s of local.value) next.set(s.way, s);
      states = next;
      if (screen.k !== 'model') return;
      const mode: ModelMode = screen.mode === 'all' ? 'all' : usable(foundRows(states)).length ? 'found' : 'offer';
      const rows = rowsFor(mode);
      const was = (screen as { chosen: string | null }).chosen;
      /* tiles: only a key's tile is ever open, so nothing is chosen until one is pressed */
      const chosen = mode === 'found' ? rows.find((r) => r.way === was)?.way ?? rows[0]?.way ?? null : keyTileOf(keyTiles(states), was) ? was : null;
      screen = { ...screen, mode, chosen, error: list.status === 'rejected' ? asHostError(list.reason).message : screen.error };
      if (skipping) { void answerLadder(offered().includes('later') ? 'later' : 'free'); return; }
      draw();
    };
    /* each row leads with its lab's real mark, in one colour as the board draws them (2c: SuperGrok had Grok's glyph, GitHub Copilot a
       terminal); a lab with none keeps its model's mark, else the terminal glyph */
    const leadOf = (r: ModelRow): { leadHTML: string } | { icon: string } => {
      const m = labMark(catalogueWay(r.way)?.entry.id ?? '', { size: 16, mono: true });
      return m ? { leadHTML: m } : r.model ? { leadHTML: markHTML(r.model, { size: 16, label: false }) } : { icon: 'terminal' };
    };
    const drawModel = (s: Extract<Screen, { k: 'model' }>): void => {
      if (s.mode !== 'found') return drawTiles(s);
      const rows = rowsFor('found');
      const row = rows.find((r) => r.way === s.chosen) ?? null;
      const list = rows.map((r) => kit.html.optionRow({ variant: 'question', label: r.name, meaning: r.meaning, chosen: r.way === s.chosen, value: r.way, ...leadOf(r), attrs: { role: 'radio' } })).join('');
      const offline = !online();
      const actions: SetupAction[] = [{ label: row ? primaryOf(row) : 'Continue', primary: true, value: 'use', busy: s.busy, disabled: !row }, { label: 'Add another', value: 'more', disabled: s.busy }];
      page({
        title: opts.title ?? 'A model to think with', lede: 'I found these on this computer, so you only need to confirm.',
        ...(offline ? { noticeHTML: kit.html.notice({ icon: 'clock', title: 'No internet right now.', text: ' Your answers are saved.', actions: [{ label: 'Try again', ghost: true, value: 'online' }] }) }
          : {}),
        ...(s.error && !offline ? { error: s.error } : {}),
        bodyHTML: kit.html.block({ body: '<div class="hx-fr__rows" role="radiogroup" aria-label="Models">' + list + '</div>', attrs: { 'data-fr-models': s.mode } }),
        actions, skip: skip()
      });
    };
    /* The tile page (2c, derived; the lead's design), the first run's offer when nothing is found and "Add another": the page holds it, no box
       of its own. "Use a plan you have": a tile per plan, a press signs in (or uses one signed in); "Or add a key": a tile per lab, a press
       opens its key in place under the tiles. The offer has a lede, the free models and no way back; Add another has Back */
    const keyTileOf = (tiles: readonly LabTile[], way: string | null): LabTile | undefined => (way ? tiles.find((t) => t.way === way || t.regions?.some((r) => r.way === way)) : undefined);
    const drawTiles = (s: Extract<Screen, { k: 'model' }>): void => {
      const plans = planTiles(states).filter((t) => !unavailableHere(states.get(t.way)) && !refused.has(t.way)), keys = keyTiles(states).filter((t) => !refused.has(t.way));
      const open = keyTileOf(keys, s.chosen);
      const opening = !!open && open.entry !== openedKey;
      openedKey = open?.entry ?? null;
      const enter = entering;
      entering = false;
      const word = (t: LabTile): { word?: { text: string; tone: 'ok' | 'neutral' } } => (t.word ? { word: { text: t.word, tone: t.word === 'Signing in' ? 'neutral' : 'ok' } } : {});
      const at = (i: number): string => ' style="--i:' + String(i) + '"';
      const cat = open ? catalogueWay(s.chosen ?? '') : undefined;
      const panel = open && cat ? '<div class="hx-fr__keyin" data-fr-key' + (opening ? ' data-enter' : '') + '>' +
        (open.regions ? kit.html.segmented({ label: 'Where your account is', value: s.chosen ?? open.way, items: open.regions.map((r) => ({ value: r.way, label: r.label })), attrs: { 'data-fr-region': '' } }) : '') +
        kit.html.field({ id: 'hx-fr-key', secret: true, ariaLabel: open.name + ' API key', placeholder: keyMeaning(cat.way), value: typedKey }) + '</div>' : '';
      const offline = !online();
      page({
        title: opts.title ?? 'A model to think with', flow: true,
        ...(s.mode === 'offer' ? { lede: 'Use a plan you already pay for, or a key. Nothing is signed in on this computer yet.' } : {}),
        ...(offline ? { noticeHTML: kit.html.notice({ icon: 'clock', title: 'No internet right now.', text: ' Your answers are saved.', actions: [{ label: 'Try again', ghost: true, value: 'online' }] }) }
          : {}),
        ...(s.error && !offline ? { error: s.error } : {}),
        bodyHTML: '<div class="hx-fr__add" data-fr-models="' + s.mode + '"' + (enter ? ' data-enter' : '') + '>' +
          (plans.length ? '<div class="hx-fr__part"' + at(0) + '>' + kit.html.sectionHead({ title: 'Use a plan you have', level: 2 }) + '</div>' +
            kit.html.tiles({ variant: 'labs', label: 'Use a plan you have', tiles: plans.map((t) => ({ label: t.name, value: t.way, leadHTML: labMark(t.entry, { size: 24 }), ...word(t) })), ...(enter ? { enter: 1 } : {}), attrs: { 'data-fr-plans': '' } }) : '') +
          (keys.length ? '<div class="hx-fr__part"' + at(plans.length + 1) + '>' + kit.html.sectionHead({ title: 'Or add a key', level: 2 }) + '</div>' +
            kit.html.tiles({ variant: 'labs', compact: true, label: 'Or add a key', tiles: keys.map((t) => ({ label: t.name, value: t.way, leadHTML: labMark(t.entry, { size: 20 }), opens: t.kind === 'key', chosen: t === open, ...word(t) })), ...(enter ? { enter: plans.length + 2 } : {}), attrs: { 'data-fr-keys': '' } }) : '') +
          panel + '</div>',
        actions: [
          ...(open && open.kind === 'key' ? [{ label: 'Use ' + open.name, primary: true, value: 'use', busy: s.busy, disabled: !typedKey }] : []),
          ...(s.mode === 'offer' ? [{ label: 'Use the free models', value: 'free', disabled: s.busy }] : [{ label: 'Back', value: 'back', disabled: s.busy }])
        ],
        skip: skip()
      });
      if (enter) root.querySelector('.k7-setup__acts')?.setAttribute('style', '--i:' + String(plans.length + Math.ceil(keys.length / 3) + 2));
      if (opening) { root.querySelector<HTMLElement>('#hx-fr-key')?.focus({ preventScroll: true }); root.querySelector<HTMLElement>('.hx-fr__keyin')?.scrollIntoView?.({ block: 'nearest' }); }
    };
    const pressTile = (way: string): void => {
      if (screen.k !== 'model' || screen.mode === 'found' || screen.busy) return;
      const plan = planTiles(states).find((t) => t.way === way);
      const key = plan ? undefined : keyTileOf(keyTiles(states), way);
      const t = plan ?? key;
      if (!t) return;
      if (t.kind === 'key') {
        const shut = keyTileOf(keyTiles(states), screen.chosen)?.entry === t.entry;
        typedKey = '';
        screen = { ...screen, chosen: shut ? null : t.way, error: '' };
        draw();
        if (shut) root.querySelector<HTMLElement>('[data-fr-keys] [data-value="' + CSS.escape(t.way) + '"]')?.focus({ preventScroll: true });
        return;
      }
      void useRow({ way: t.way, kind: t.kind, name: t.name, meaning: '', model: null });
    };
    const answerLadder = async (choice: string): Promise<void> => ask({ form_id: 'setup.ladder', cancelled: false, values: { choice }, secrets: {} });
    /* the chosen row: use what is there, take a key, or sign in */
    const useRow = async (r: ModelRow): Promise<void> => {
      if (screen.k !== 'model') return;
      lastWay = r.way; if (r.kind === 'signin') return startSignin(r.way);
      const mode = screen.mode; screen = { ...screen, busy: true, error: '' }; draw();   /* a key is checked on its own page, its button busy; then the wait */
      const cat = catalogueWay(r.way);
      try {
        if (r.kind === 'local' && cat && providers) {
          applying(r.way, r.name);
          await useLocalRuntime(providers, cat.way, states.get(r.way)?.base_url ?? cat.way.base_url?.default ?? '');
          /* a runtime on this computer is never a governed tier: the ladder question stays unanswered (the host keeps the model set) */
          return await ask({ form_id: 'setup.ladder', cancelled: true, values: {}, secrets: {} });
        }
        if (r.kind === 'key' && providers) {
          const st = await providers.setKey(r.way, typedKey);
          typedKey = '';
          /* a key the provider refused is not kept: it would come back as "found" on the next start (QA wave 2) */
          if (st.status !== 'connected' && st.code === 'hx.provider.key_rejected') await providers.remove(r.way).catch(() => undefined);
          if (st.status !== 'connected') throw new Error(st.detail ?? 'The key did not work.');
          states = new Map(states).set(r.way, st);
        }
        const c = cat ? choiceFor(cat.way, offered()) : null;
        applying(r.way, r.name);
        await answerLadder(c ?? (offered().includes('connected') ? 'connected' : 'free'));
      } catch (e) {
        screen = { k: 'model', mode, chosen: r.way, busy: false, error: e instanceof Error ? e.message : asHostError(e).message };
        draw();
      }
    };
    const applying = (way: string | null, name: string): void => { screen = { k: 'apply', way, name }; draw(); };   /* the wait once a model is chosen */

    /* ───────── O-P03c, O-P03d: signing in, and a sign-in that did not finish ───────── */
    const startSignin = (wayId: string): void => {
      stopSignin();
      screen = { k: 'signin', way: wayId, phase: 'waiting', message: '' }; draw();
      const cat = catalogueWay(wayId);
      const failed = (message: string): void => { if (screen.k === 'signin' && screen.way === wayId) { screen = { ...screen, phase: 'failed', message }; draw(); } };
      const signedIn = (): void => { stopSignin(); screen = { k: 'model', mode: 'found', chosen: wayId, error: '', busy: false }; void readProviders(false); };
      if (cat?.way.signin?.flow === 'cli') {
        let gone = false; stopSignin = () => { gone = true; };
        deps().login(cat.way.signin.login ?? 'claude-code').then((r) => { if (!gone) { if (r.ok) signedIn(); else failed(r.timed_out ? 'The sign-in took too long and was stopped.' : ''); } }, (e: unknown) => { if (!gone) failed(asHostError(e).message); });
        return;
      }
      if (wayId === 'openai.signin') {
        const c = deps().chatgpt;
        let off: (() => void) | null = null, gone = false;
        stopSignin = () => { gone = true; off?.(); };
        void c.onEnd((e) => { if (gone) return; if (e.outcome === 'signed_in') signedIn(); else failed(e.message); }).then((f) => { if (gone) f(); else off = f; });
        c.start().then(async (code) => {
          const opened = await openPage(CHATGPT_COPY, code.verification_url, (u) => c.open(u));
          if (opened !== 'opened') { stopSignin(); void c.cancel().catch(() => undefined); failed(opened === 'refused' ? offSite(CHATGPT_COPY) : NOT_OPENED); }
        }).catch((e: unknown) => { failed(asHostError(e).message); });
        return;
      }
      if (providers) {
        let off: (() => void) | null = null, gone = false;
        stopSignin = () => { gone = true; off?.(); };
        void providers.onSigninEnd((e) => { if (gone || e.way !== wayId) return; if (e.outcome === 'signed_in') signedIn(); else failed(e.message); }).then((f) => { if (gone) f(); else off = f; });
        const copy = SIGNIN_COPY[wayId], pr = providers;
        pr.signinStart(wayId).then(async (code) => {
          const opened = copy ? await openPage(copy, code.verification_url, deps().open) : 'refused';
          if (opened !== 'opened') {
            stopSignin(); void pr.signinCancel(wayId).catch(() => undefined);
            failed(!copy ? 'This sign-in has no known page to open.' : opened === 'refused' ? offSite(copy) : NOT_OPENED);
          }
        }).catch((e: unknown) => { failed(asHostError(e).message); });
      }
    };
    const drawSignin = (s: Extract<Screen, { k: 'signin' }>): void => {
      const cat = catalogueWay(s.way);
      const { name, face } = faceOf(s.way, states);
      const login = cat?.way.signin?.flow === 'cli' ? loginFor(cat.way.signin.login ?? undefined) : null;
      const st = states.get(s.way);
      if (s.phase === 'waiting') {
        return page({
          title: opts.title ?? 'A model to think with', lede: 'Finish signing in in your browser. This page moves on by itself when it’s done.', markState: 'thinking',
          bodyHTML: kit.html.askCard({ variant: 'form', state: 'asked', ask: 'The sign-in page is open in your browser.', who: 'Signing in with ' + name, ...face, word: { text: 'waiting' } }),
          actions: [{ label: 'Open the page again', primary: true, value: 'reopen' }, { label: 'Cancel', value: 'cancel' }], skip: skip()
        });
      }
      /* a program of the person's own that is not signed in, or not installed: the line to run in a terminal (the host's own table) */
      const missing = st?.status === 'needs_install';
      const line = missing ? st?.install?.command ?? '' : login?.line ?? '';
      const lede = login ? (missing ? `Install ${login.name} in a terminal, then check again.` : `I found ${login.name} here, but it isn’t signed in. Sign in once in a terminal, then check again.`)
        : s.message || 'The sign-in didn’t finish.';
      page({
        title: opts.title ?? 'A model to think with', lede, markState: 'skeptic',
        bodyHTML: kit.html.askCard({ variant: 'form', state: 'asked', ask: '', who: name, ...face, word: { text: missing ? 'not installed' : 'not signed in', tone: 'red' }, ...(line ? { command: line } : {}) }),
        actions: [{ label: login ? 'Check again' : 'Try again', primary: true, value: login ? 'recheck' : 'reopen' }, { label: 'Use something else', value: 'cancel' }], skip: skip()
      });
    };

    /* ───────── O-P04: Try it (with `drafts`): the plugin's reader on the pre-typed draft, or the recording, said to be one (try-it.ts) ───────── */
    const drawTry = (s: Extract<Screen, { k: 'try' }>): void => { page({ ...tryPage(s.phase === 'ask', s.read, s.read?.state === 'live' ? readBy : ''), skip: skip(), ...(s.phase === 'ask' ? {} : { markState: 'listening' }) });   /* the speaker listens to the draft (O-P04a, b, d), at rest at the question (O-P04c) */ if (live) root.querySelector('[data-fr-live-slot]')?.replaceWith(live.node); };
    let live: LiveTry | null = null, left = false, readBy = '', goOn: (() => void) | null = null;   /* Try it's composer, live or recorded; goOn: Continue */
    const asked = (me: LiveTry, read: TryRead) => (): void => { if (live === me && screen.k === 'try' && screen.phase === 'open') { screen = { k: 'try', phase: 'ask', read }; const o = tryPage(true, read, read.state === 'live' ? readBy : ''); askInPlace(root, { ...o, skip: skip() }, reduced()); shown = o.title + '|top'; } };
    /* the recording replayed with the same typing and composer, its own readings; its text cannot be edited (section 13's fallback) */
    const recorded = (why: 'none' | 'failed'): void => {
      live?.stop(); const read: TryRead = { state: 'recorded', why };
      const me: LiveTry = live = liveTry({ recording: true, reduced: reduced(), read: (req) => Promise.resolve(recordedRead(req)), first: () => undefined, picked: () => { asked(me, read)(); }, touched: () => { goOn = asked(me, read); wayOn(root); } });
      screen = { k: 'try', phase: 'open', read }; draw();
    };
    const startTry = (reader: () => Promise<TryReader | null>): void => {   /* the step exists once the reader says it does (bounded; the model's wait shows meanwhile) */
      root.setAttribute('aria-busy', 'true'); void readerWithin(reader).then((r) => { root.removeAttribute('aria-busy'); if (left || screen.k === 'try') return; if (r === null) { leave(); return; }
        if (r === 'late' || !r.model) { recorded(r === 'late' ? 'failed' : 'none'); return; }
        let read: TryRead = { state: 'live' }; const say = (next: TryRead): void => { read = next; if (live !== me || screen.k !== 'try') return; screen = { ...screen, read: next }; if (screen.phase === 'open') noteInPlace(root, next, reduced()); };   /* said in place under the composer */
        const me: LiveTry = live = startLive(r, reduced(), { decided: (how) => { if (how === 'recorded') say({ state: 'recorded', why: 'failed' }); }, failed: () => { say({ state: 'recorded', why: 'failed' }); },
          picked: () => { asked(me, read)(); }, touched: () => { goOn = () => { asked(me, read)(); }; wayOn(root); }, route: (x) => { readBy = modelMark.called(x.model); }, lost: () => { if (read.state === 'live') say({ state: 'live', lost: true }); } });
        screen = { k: 'try', phase: 'open', read }; draw(); });
    };
    const openTry = (): void => { if (opts.reader) startTry(opts.reader); else recorded('none'); };

    /* ───────── running the host's steps ───────── */
    const ask = async (answer: Answer): Promise<void> => {
      let next: SetupStatus; const hear = await stagesOnApply(bridge, root, () => (screen.k === 'apply' ? screen.name : null));   /* the host's stages, said in place */
      try { next = await bridge.advance(answer); } catch (e) { const err = asHostError(e); log.warn('setup step failed', err.code); throw new Error(err.message); } finally { hear(); }
      status = next;
      screen = { k: 'status', error: '' }; drawStatus('');   /* at once: no fixed beat after the host's answer */
    };
    const run = async (answer: Answer | null): Promise<void> => {
      if (busy) return;
      busy = true;
      root.setAttribute('aria-busy', 'true');
      let stop: () => void = () => undefined;
      try {
        if (screen.k === 'hello' || screen.k === 'working') { screen = { k: 'working', progress: null }; draw(); }
        stop = await bridge.onProgress((p) => {   /* the bar is drawn once per pass and moved in place (R7); a reporting wait has entered */
          if (screen.k !== 'working') return; screen = { k: 'working', progress: p }; if (!movedInPlace(root, p)) page(helloPage(p)); }).catch(() => () => undefined);   /* another pass, or one through: its line */
        status = await bridge.advance(answer);
        busy = false;
        screen = { k: 'status', error: '' };
        drawStatus('');
      } catch (e) {
        const err = asHostError(e);
        log.warn('setup step failed', err.code);
        busy = false;
        screen = { k: 'status', error: err.message };
        drawStatus(err.message);
      } finally {
        stop();
        busy = false;
        root.removeAttribute('aria-busy');
      }
    };
    /* the host is through: Try it where it exists (not on Change models, not when skipped), then the app */
    const finish = (): void => {
      const used = lastWay ? catalogueWay(lastWay) : null; if (used) saveAnswers({ model: nameOf(used.entry, used.way) });   /* O-X01's receipt */
      if (!opts.autostart && !skipping && (opts.reader || has('drafts'))) { openTry(); return; }
      leave();
    };

    /* ───────── what the person does ───────── */
    root.addEventListener('click', (e) => {
      const t = e.target as Element;
      const tile = t.closest<HTMLElement>('[data-fr-models] .k7-tiles__lab');
      if (tile) { pressTile(tile.dataset['value'] ?? ''); return; }
      const orow = t.closest<HTMLElement>('[data-fr-models] [data-kit~="OptionRow"]');
      if (orow && screen.k === 'model' && !screen.busy) { screen = { ...screen, chosen: orow.dataset['value'] ?? null, error: '' }; draw(); return; }
      if (t.closest('[data-kit~="Notice"] [data-value="online"]')) { void readProviders(true); return; }
      const b = t.closest<HTMLElement>('[data-setup]');
      /* a busy button is the Button's spinner: it keeps its focus and is not natively disabled, so a second press is ignored here */
      if (!b || (b as HTMLButtonElement).disabled || b.getAttribute('aria-disabled') === 'true') return;
      const v = b.dataset['setup'];
      if (v === 'start') { markSetup('started'); void run(null); return; }
      /* Skip always lands in the app, whatever the host answers (QA, G1 and G2: it did nothing on a refused model or with no engine).
         Where the model question is open the free models (or "later") are asked for on the way, and the app opens without waiting */
      if (v === 'skip' && screen.k === 'try') { leave(); return; }   /* setup is through: Skip setup lands in Sessions with what is answered, nothing reruns */
      if (v === 'skip') {
        skipping = true;
        void (async () => {
          try {
            const st = status?.form?.form_id === 'setup.ladder' ? status : await bridge.advance(null);
            if (st.form?.form_id !== 'setup.ladder') return;
            const offers = ((((st.form.schema as { properties?: Record<string, { enum?: unknown[] }> } | null)?.properties ?? {})['choice'])?.enum ?? []).map(String);
            await bridge.advance({ form_id: 'setup.ladder', cancelled: false, values: { choice: offers.includes('later') ? 'later' : 'free' }, secrets: {} });
          } catch (err) { log.warn('skip: the free models were not set', asHostError(err).code); }
        })();
        leave();
        return;
      }
      if (v === 'retry') { void run(null); return; }
      if (v === 'pickup') { screen = { k: 'working', progress: null }; if (check.needed) void run(null); else { draw(); finish(); } return; }
      if (v === 'again') { screen = { k: 'hello' }; draw(); return; }
      if (v === 'later') { putOff = true; leave(); return; }
      /* O-X03: Show me is Try it; Keep it on and Turn it off write the setting */
      if (screen.k === 'returning') { if (v === 'show') openTry(); else { if (v === 'keep' || v === 'off') keepReading(v === 'keep'); leave(); } return; }
      if (screen.k === 'model') {
        const sc = screen;
        if (v === 'more') { entering = true; fadeOut = true; openedKey = null; typedKey = ''; screen = { ...sc, mode: 'all', chosen: null }; draw(); return; }
        if (v === 'back') { fadeOut = true; screen = { ...sc, mode: foundRows(states).length ? 'found' : 'offer', chosen: null }; void readProviders(false); return; }
        if (v === 'free') { applying(null, 'the free models'); void answerLadder('free').catch((err: unknown) => { screen = { ...sc, busy: false, error: err instanceof Error ? err.message : String(err) }; draw(); }); return; }
        if (v === 'use') { const r = rowsFor(sc.mode).find((x) => x.way === sc.chosen); if (r) void useRow(r); return; }
      }
      if (screen.k === 'signin') {
        if (v === 'reopen') { startSignin(screen.way); return; }
        if (v === 'recheck') { const w = screen.way; stopSignin(); screen = { k: 'model', mode: 'found', chosen: w, error: '', busy: false }; void readProviders(false); return; }
        if (v === 'cancel') { const w = screen.way; stopSignin(); if (w === 'openai.signin') void deps().chatgpt.cancel().catch(() => undefined); else if (providers && catalogueWay(w)?.way.signin?.flow !== 'cli') void providers.signinCancel(w).catch(() => undefined); screen = { k: 'model', mode: foundRows(states).length ? 'found' : 'offer', chosen: null, error: '', busy: false }; void readProviders(false); return; }
      }
      if (screen.k === 'try') {
        if (v === 'continue') { goOn?.(); return; } if (v === 'skip-try' || v === 'off' || v === 'keep') { if (v !== 'skip-try') keepReading(v === 'keep'); leave(); return; }
      }
    });
    /* a key's region (Moonshot, MiniMax): the same lab's other platform; what was typed stays */
    root.addEventListener('ui:change', (e) => {
      const seg = (e.target as Element).closest('[data-fr-region]');
      if (!seg || screen.k !== 'model') return;
      e.preventDefault();
      screen = { ...screen, chosen: (e as CustomEvent<{ value: string }>).detail.value || screen.chosen };
      draw();
      root.querySelector<HTMLElement>('[data-fr-region] [aria-checked="true"]')?.focus({ preventScroll: true });
    });
    root.addEventListener('input', (e) => {
      const i = e.target as HTMLInputElement;
      if (i.id !== 'hx-fr-key' && !i.closest('#hx-fr-key')) return;
      const had = !!typedKey;
      typedKey = i.value;
      if (had !== !!typedKey) { const btn = root.querySelector<HTMLButtonElement>('[data-setup="use"]'); if (btn) btn.disabled = !typedKey; }
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const rows = [...root.querySelectorAll<HTMLElement>('[data-fr-models] [data-kit~="OptionRow"]')];
      const i = rows.indexOf(document.activeElement as HTMLElement);
      if (i < 0 || screen.k !== 'model') return;
      e.preventDefault();
      const next = rows[(i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length];
      screen = { ...screen, chosen: next?.dataset['value'] ?? null }; draw();
      root.querySelector<HTMLElement>('[data-fr-models] [aria-checked="true"]')?.focus();
    });
    window.addEventListener('online', () => { if (screen.k === 'model' && root.isConnected) void readProviders(true); });
    window.addEventListener('offline', () => { if (screen.k === 'model' && root.isConnected) draw(); });

    if (opts.autostart) void run(null); else draw();
  });
}
