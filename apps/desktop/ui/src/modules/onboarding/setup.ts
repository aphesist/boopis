import { card as hostCard, copyText, kit, labMark, markHTML, modelMark } from '@boopis/ui';
import type { SetupAction, SetupPageOpts } from '@boopis/ui';
import '../cards';
import { useFormsHost } from '../cards/forms-host';
import { focusForm } from '../cards/form';
import type { FormsSource } from '../../data/provider';
import type { LaterFeature } from '../../data/types';
import { way as catalogueWay } from '../../data/providers';
import { fromConnectorForm } from '../../host/forms';
import type { Answer, ConnectorLogin } from '../../host/bindings';
import { tauriChatgptBridge } from '../../host/chatgpt-signin';
import { tauriXaiBridge } from '../../host/xai-signin';
import type { SigninBridge } from '../../host/xai-signin';
import type { ChatgptBridge } from '../../host/chatgpt-signin';
import { CHATGPT_COPY } from '../../host/chatgpt-signin';
import { COPILOT_COPY } from '../../host/copilot-signin';
import { XAI_COPY } from '../../host/xai-signin';
import { offSite, openOnSite } from '../../host/signin-card';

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
import { on } from '../../core/bus';
import { reduced } from '../../core/dom';
import { formExtras } from './form-extras';
import { openApp, seatSpeaker, speakerOf, warmFaces } from './motion';
import { logger } from '../../core/log';
import { asV7 } from '../session/s0';
import { allRows, choiceFor, foundRows, keyMeaning, keyTiles, nameOf, planTiles, primaryOf, unavailableHere } from './model';
import type { LabTile, ModelRow } from './model';
import { ledger, markSetup, refuseWay, refusedWays, saveAnswers, savedAnswers, setupMark, stampRecord, startParts } from './ledger';
import { refreshPlanTitle, resumePage, returningPage, type Returning } from './ledger-pages';
import { askInPlace, keepReading, noteInPlace, recordedRead, tryPage, wayOn, type TryReader, type TryRead } from './try-it';
import { liveTry, readerWithin, startLive, type LiveTry } from './try-live';
import { applyPage, faceOf, movedInPlace, readyStatus, roomOf, stagePhrase, stagesOnApply } from './waits';

const log = logger('first-run');

export interface SetupSignins {
  chatgpt: ChatgptBridge;
  xai?: SigninBridge;
  login: (provider: string) => Promise<ConnectorLogin>;
  open: (url: string) => Promise<void>;
}
const SIGNIN_COPY: Record<string, Pick<SigninCopy, 'site'>> = { 'openai.signin': CHATGPT_COPY, 'xai.signin': XAI_COPY, 'github-copilot.signin': COPILOT_COPY };
export function tauriSignins(): SetupSignins {
  const chatgpt = tauriChatgptBridge();
  return { chatgpt, xai: tauriXaiBridge(), login: async (provider) => (await import('../../host/connectors-bridge')).tauriConnectorsBridge().login(provider), open: (url) => chatgpt.open(url) };
}

export interface FirstRunOptions {
  autostart?: boolean;
  title?: string;
  signins?: SetupSignins;
  providers?: ProvidersBridge;
  windowControls?: WindowControls;
  later?: ReadonlySet<LaterFeature>;
  guided?: boolean;
  online?: () => boolean;
  returning?: Returning;
  reader?: () => Promise<TryReader | null>;
}

type ModelMode = 'found' | 'offer' | 'all';
type Screen =
  | { k: 'hello' }
  | { k: 'working'; progress: SetupProgress | null }
  | { k: 'status'; error: string }
  | { k: 'model'; mode: ModelMode; chosen: string | null; error: string; busy: boolean }
  | { k: 'opening'; progress: SetupProgress | null }
  | { k: 'signin'; way: string; phase: 'waiting' | 'failed'; message: string } | { k: 'apply'; way: string | null; name: string }
  | { k: 'try'; phase: 'open' | 'ask'; read?: TryRead } | { k: 'resume' } | { k: 'returning' };

export async function runFirstRun(bridge: SetupBridge, mount: HTMLElement = document.body, opts: FirstRunOptions = {}): Promise<void> {
  const check = await bridge.check(), tryLeft = !opts.autostart && setupMark() === 'started' && (!!opts.later?.has('drafts') || !!opts.reader) && !!savedAnswers().model;
  if (!check.needed && !tryLeft && !opts.returning) return;
  if (!opts.autostart && !opts.returning && setupMark() === 'skipped') return;
  if (opts.returning) stampRecord();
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
    const resume = !opts.autostart && setupMark() === 'started';
    let screen: Screen = opts.returning ? { k: 'returning' } : opts.autostart ? { k: 'working', progress: null } : resume ? { k: 'resume' } : { k: 'hello' };
    const refused = new Set(refusedWays());
    let lastWay: string | null = null, refusalNote = '';
    const takeNote = (): string => { const n = refusalNote; refusalNote = ''; return n; };
    let status: SetupStatus | null = null;
    let states: ReadonlyMap<string, ProviderState> = new Map();
    let underway: Promise<unknown> = Promise.resolve();
    const doing = (work: Promise<unknown>): void => { underway = work.catch(() => undefined); };
    let skipping = false, putOff = false, busy = false, typedKey = '';
    let entering = false, openedKey: string | null = null, fadeOut = false;
    let detach = (): void => undefined, stopSignin = (): void => undefined, detachExtras = (): void => undefined;

    const leave = (): void => {
      stopSignin(); detach(); useFormsHost(null); live?.stop(); live = null; left = true;
      if (!opts.autostart && !opts.returning) { markSetup(putOff ? 'started' : skipping ? 'skipped' : 'none'); startParts(putOff); }
      openApp(root, ledger().sessions === 'careful' || ledger().sessions === 'ready' ? { markWait: 6000 } : {});
      resolve();
    };
    let shown: string | null = null;
    const page = (o: Omit<SetupPageOpts, 'windowParts'>): void => {
      const keep = (document.activeElement as HTMLElement | null)?.dataset['setup'] ?? null;
      detach(); detachExtras(); detachExtras = () => undefined;
      const step = o.title + '|' + (o.mark ?? 'top');
      const enter: SetupPageOpts['enter'] = o.enter ?? (shown === null ? (screen.k === 'hello' ? 'hello' : 'step') : shown !== step ? 'step' : undefined);
      const was = shown;
      const old = (enter === 'step' || fadeOut) && was !== null ? root.querySelector<HTMLElement>('.k7-setup') : null;
      const ghost = old && typeof old.animate === 'function' && !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) ? old.cloneNode(true) as HTMLElement : null;
      const from = speakerOf(root), travel = !!from && enter === 'step' && was !== null && o.mark !== 'none';
      if (shown === null) warmFaces();
      shown = step; fadeOut = false;
      const stage = document.createElement('div');
      stage.innerHTML = kit.html.setupPage({ ...o, ...(enter ? { enter } : {}), ...(travel ? { travel } : {}), windowParts: { group: { 'data-win-group': '' }, min: { 'data-win': 'min' }, max: { 'data-win': 'max' }, close: { 'data-win': 'close' } } }) +
        '<div class="hx-fr__bar" data-tauri-drag-region="deep"></div>';
      const sec = stage.querySelector<HTMLElement>('.k7-setup'), seated = from && sec ? seatSpeaker(from, sec, travel) : null;
      kit.wire(stage);
      if (ghost) {
        ghost.classList.add('k7-setup--out'); ghost.removeAttribute('data-enter'); ghost.setAttribute('aria-hidden', 'true'); ghost.setAttribute('inert', '');
        ghost.querySelector<HTMLElement>('[data-kit-part~="SetupMark"]')?.style.setProperty('visibility', 'hidden'); stage.append(ghost);
        ghost.addEventListener('animationend', () => ghost.remove(), { once: true }); window.setTimeout(() => ghost.remove(), 600);
      }
      root.replaceChildren(...stage.childNodes); seated?.();
      const group = root.querySelector<HTMLElement>('[data-win-group]'); detach = group ? controls.attach(group) : (): void => undefined;
      const again = keep ? root.querySelector<HTMLElement>('[data-setup="' + CSS.escape(keep) + '"]') : null;
      if (screen.k !== 'try') (again ?? root.querySelector<HTMLElement>('.k7-setup__acts [data-kit~="Button"]:not([disabled]), .k7-setup__body [aria-checked="true"]'))?.focus({ preventScroll: true });
      root.querySelector<HTMLElement>('.k7-setup__alert')?.scrollIntoView?.({ block: 'nearest' });
    };
    const skip = (label = 'Skip setup'): SetupPageOpts['skip'] => (opts.autostart ? undefined : { label, value: 'skip' });
    const draw = (): void => {
      const s = screen;
      if (s.k === 'hello') return page(helloPage(null));
      if (s.k === 'working') return page(helloPage(s.progress));
      if (s.k === 'opening') return page({ title: 'Getting boopis ready', mark: 'top', status: s.progress ? readyStatus(s.progress) : { text: 'Waiting for boopis’s engine', working: true } });
      if (s.k === 'model') return drawModel(s);
      if (s.k === 'signin') return drawSignin(s);
      if (s.k === 'apply') return page({ ...applyPage(opts.title ?? 'A model to think with', s.name, s.way ? faceOf(s.way, states) : null), skip: skip() });
      if (s.k === 'try') return drawTry(s);
      if (s.k === 'resume') { void refreshPlanTitle(savedAnswers()).then((changed) => { if (changed && screen === s) draw(); }); return page(resumePage({ answers: savedAnswers(), tryNext: has('drafts') || !!opts.reader, guided: !!opts.guided })); }
      if (s.k === 'returning') return page(returningPage(opts.returning ?? { models: [], bots: 0, sessions: 0 }));
      drawStatus(s.error);
    };
    const helloPage = (p: SetupProgress | null): Omit<SetupPageOpts, 'windowParts'> => ({
      title: opts.title ?? 'Hi, I’m boopis', lede: opts.autostart ? '' : opts.guided ? 'A minute of setup here, then sessions, then your bots. I’ll walk you through it.' : 'A minute of setup, then you can start.', mark: 'hero',
      ...(screen.k === 'working' ? { status: readyStatus(p) } : { actions: [{ label: 'Let’s start', primary: true, value: 'start' }] }),
      skip: skip()
    });

    const drawStatus = (error: string): void => {
      const st = status;
      if (!st) return page({ ...helloPage(null), error });
      const form = st.form ?? null;
      if (form?.form_id === 'setup.ladder') { screen = { k: 'model', mode: 'found', chosen: null, error: error || takeNote(), busy: false }; void readProviders(true); return; }
      if (form) return drawForm(form, error);
      const stopped = st.steps.find((x) => x.state === 'blocked');
      if (stopped && stopped.id === 'models' && bridge.reopen) {
        if (lastWay) { refuseWay(lastWay); refused.add(lastWay); }
        refusalNote = (stopped.detail || stopped.title).split(/(?<=\.)\s/)[0] ?? '';
        void bridge.reopen().then(() => run(null), (e: unknown) => { const said = takeNote(); log.warn('the model question did not reopen', asHostError(e).code); screen = { k: 'status', error: said }; page({ title: 'A model to think with', lede: said || stopped.title, mark: 'top', markState: 'sleeping', actions: [{ label: 'Try again', primary: true, value: 'retry' }], skip: skip() }); });
        return;
      }
      if (stopped) {
        page({
          title: 'Getting boopis ready', lede: stopped.detail || stopped.title, ...roomOf(stopped), mark: 'top', markState: 'sleeping',
          ...(st.install_command ? { bodyHTML: kit.html.well({ kind: 'terminal', text: st.install_command }) + kit.html.button({ label: 'Copy', variant: 'ghost', size: 28, icon: 'copy', attrs: { 'data-copy-install': '' } }) } : {}),
          actions: [{ label: st.install_command ? 'Check again' : 'Try again', primary: true, value: 'retry' }], skip: skip()
        });
        root.querySelector('[data-copy-install]')?.addEventListener('click', () => { if (st.install_command) void copyText(st.install_command); });
        return;
      }
      if (st.done) return finish();
      doing(run(null));
    };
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
      const chosen = mode === 'found' ? rows.find((r) => r.way === was)?.way ?? rows[0]?.way ?? null : keyTileOf(keyTiles(states), was) ? was : null;
      screen = { ...screen, mode, chosen, error: list.status === 'rejected' ? asHostError(list.reason).message : screen.error };
      if (skipping) return;
      draw();
    };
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
    const keyTileOf = (tiles: readonly LabTile[], way: string | null): LabTile | undefined => (way ? tiles.find((t) => t.way === way || t.regions?.some((r) => r.way === way)) : undefined);
    const drawTiles = (s: Extract<Screen, { k: 'model' }>): void => {
      const plans = planTiles(states).filter((t) => !unavailableHere(states.get(t.way)) && !refused.has(t.way)), keys = keyTiles(states).filter((t) => !refused.has(t.way));
      const open = keyTileOf(keys, s.chosen);
      const opening = !!open && open.entry !== openedKey;
      openedKey = open?.entry ?? null;
      const enter = entering;
      entering = false;
      const word = (t: LabTile): { word?: { text: string; tone: 'ok' | 'neutral' } } => (t.word ? { word: { text: t.word, tone: t.word === 'Signing in' || t.word === 'Saved' ? 'neutral' : 'ok' } } : {});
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
      doing(useRow({ way: t.way, kind: t.kind, name: t.name, meaning: '', model: null }));
    };
    const answerLadder = async (choice: string): Promise<void> => ask({ form_id: 'setup.ladder', cancelled: false, values: { choice }, secrets: {} });
    const useRow = async (r: ModelRow): Promise<void> => {
      if (screen.k !== 'model') return;
      lastWay = r.way; if (r.kind === 'signin') return startSignin(r.way);
      const mode = screen.mode; screen = { ...screen, busy: true, error: '' }; draw();
      const cat = catalogueWay(r.way);
      try {
        if (r.kind === 'local' && cat && providers) {
          applying(r.way, r.name);
          await useLocalRuntime(providers, cat.way, states.get(r.way)?.base_url ?? cat.way.base_url?.default ?? '');
          return await ask({ form_id: 'setup.ladder', cancelled: true, values: {}, secrets: {} });
        }
        if (r.kind === 'key' && providers) {
          const st = await providers.setKey(r.way, typedKey);
          typedKey = '';
          if (skipping) return;
          if (st.status === 'error') throw new Error(st.detail ?? 'The key did not work.');
          states = new Map(states).set(r.way, st);
        }
        const c = cat ? choiceFor(cat.way, offered()) : null;
        applying(r.way, r.name);
        await answerLadder(c ?? (offered().includes('connected') ? 'connected' : 'free'));
      } catch (e) {
        if (skipping) return;
        screen = { k: 'model', mode, chosen: r.way, busy: false, error: e instanceof Error ? e.message : asHostError(e).message };
        draw();
      }
    };
    const applying = (way: string | null, name: string): void => { screen = { k: 'apply', way, name }; draw(); };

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

    const drawTry = (s: Extract<Screen, { k: 'try' }>): void => { page({ ...tryPage(s.phase === 'ask', s.read, s.read?.state === 'live' ? readBy : ''), skip: skip(), ...(s.phase === 'ask' ? {} : { markState: 'listening' }) });   if (live) root.querySelector('[data-fr-live-slot]')?.replaceWith(live.node); };
    let live: LiveTry | null = null, left = false, readBy = '', goOn: (() => void) | null = null;
    const asked = (me: LiveTry, read: TryRead) => (): void => { if (live === me && screen.k === 'try' && screen.phase === 'open') { screen = { k: 'try', phase: 'ask', read }; const o = tryPage(true, read, read.state === 'live' ? readBy : ''); askInPlace(root, { ...o, skip: skip() }, reduced()); shown = o.title + '|top'; } };
    const recorded = (why: 'none' | 'failed'): void => {
      live?.stop(); const read: TryRead = { state: 'recorded', why };
      const me: LiveTry = live = liveTry({ recording: true, reduced: reduced(), read: (req) => Promise.resolve(recordedRead(req)), first: () => undefined, picked: () => { asked(me, read)(); }, touched: () => { goOn = asked(me, read); wayOn(root); } });
      screen = { k: 'try', phase: 'open', read }; draw();
    };
    const startTry = (reader: () => Promise<TryReader | null>): void => {
      root.setAttribute('aria-busy', 'true'); void readerWithin(reader).then((r) => { root.removeAttribute('aria-busy'); if (left || screen.k === 'try') return; if (r === null) { leave(); return; }
        if (r === 'late' || !r.model) { recorded(r === 'late' ? 'failed' : 'none'); return; }
        let read: TryRead = { state: 'live' }; const say = (next: TryRead): void => { read = next; if (live !== me || screen.k !== 'try') return; screen = { ...screen, read: next }; if (screen.phase === 'open') noteInPlace(root, next, reduced()); };
        const me: LiveTry = live = startLive(r, reduced(), { decided: (how) => { if (how === 'recorded') say({ state: 'recorded', why: 'failed' }); }, failed: () => { say({ state: 'recorded', why: 'failed' }); },
          picked: () => { asked(me, read)(); }, touched: () => { goOn = () => { asked(me, read)(); }; wayOn(root); }, route: (x) => { readBy = modelMark.called(x.model); }, lost: () => { if (read.state === 'live') say({ state: 'live', lost: true }); } });
        screen = { k: 'try', phase: 'open', read }; draw(); });
    };
    const openTry = (): void => { if (opts.reader) startTry(opts.reader); else recorded('none'); };

    const ask = async (answer: Answer): Promise<void> => {
      let next: SetupStatus; const hear = await stagesOnApply(bridge, root, () => (screen.k === 'apply' ? screen.name : null));
      try { next = await bridge.advance(answer); } catch (e) { const err = asHostError(e); log.warn('setup step failed', err.code); throw new Error(err.message); } finally { hear(); }
      status = next;
      if (skipping) return;
      screen = { k: 'status', error: '' }; drawStatus('');
    };
    const run = async (answer: Answer | null): Promise<void> => {
      if (busy) return;
      busy = true;
      root.setAttribute('aria-busy', 'true');
      let stop: () => void = () => undefined;
      try {
        if (screen.k === 'hello' || screen.k === 'working') { screen = { k: 'working', progress: null }; draw(); }
        stop = await bridge.onProgress((p) => {
          if (screen.k !== 'working') return; screen = { k: 'working', progress: p }; if (!movedInPlace(root, p)) page(helloPage(p)); }).catch(() => () => undefined);
        status = await bridge.advance(answer);
        busy = false;
        if (skipping) return;
        screen = { k: 'status', error: '' };
        drawStatus('');
      } catch (e) {
        const err = asHostError(e);
        log.warn('setup step failed', err.code);
        busy = false;
        if (skipping) return;
        screen = { k: 'status', error: err.message };
        drawStatus(err.message);
      } finally {
        stop();
        busy = false;
        root.removeAttribute('aria-busy');
      }
    };
    const finish = (): void => {
      const used = lastWay ? catalogueWay(lastWay) : null; if (used) saveAnswers({ model: nameOf(used.entry, used.way) });
      if (!opts.autostart && !skipping && (opts.reader || has('drafts'))) { openTry(); return; }
      leave();
    };

    const opening = async (): Promise<void> => {
      stopSignin();
      screen = { k: 'opening', progress: null }; draw();
      const stop = await bridge.onProgress((p) => { if (root.isConnected && (p.step === 'runtime' || stagePhrase(p))) { screen = { k: 'opening', progress: p }; if (!movedInPlace(root, p)) draw(); } }).catch(() => () => undefined);
      const off = on('hx:ready', () => { off(); stop(); });
    };
    const skipOut = async (): Promise<void> => {
      if (skipping) return;
      skipping = true; markSetup('skipped'); void opening();
      try {
        await underway;
        if (status?.form?.form_id !== 'setup.ladder' && !status?.done) status = await bridge.advance(null);
        if (status.form?.form_id === 'setup.ladder') void answerLadder(offered().includes('later') ? 'later' : 'free').catch(() => undefined);
      } catch (err) { log.warn('skip: setup did not go on', asHostError(err).code); }
      leave();
    };

    root.addEventListener('click', (e) => {
      const t = e.target as Element;
      const tile = t.closest<HTMLElement>('[data-fr-models] .k7-tiles__lab');
      if (tile) { pressTile(tile.dataset['value'] ?? ''); return; }
      const orow = t.closest<HTMLElement>('[data-fr-models] [data-kit~="OptionRow"]');
      if (orow && screen.k === 'model' && !screen.busy) { screen = { ...screen, chosen: orow.dataset['value'] ?? null, error: '' }; draw(); return; }
      if (t.closest('[data-kit~="Notice"] [data-value="online"]')) { void readProviders(true); return; }
      const b = t.closest<HTMLElement>('[data-setup]');
      if (!b || (b as HTMLButtonElement).disabled || b.getAttribute('aria-disabled') === 'true') return;
      const v = b.dataset['setup'];
      if (v === 'start') { markSetup('started'); doing(run(null)); return; }
      if (v === 'skip' && screen.k === 'try') { leave(); return; }
      if (v === 'skip') { void skipOut(); return; }
      if (v === 'retry') { doing(run(null)); return; }
      if (v === 'pickup') { screen = { k: 'working', progress: null }; if (check.needed) doing(run(null)); else { draw(); finish(); } return; }
      if (v === 'again') { screen = { k: 'hello' }; draw(); return; }
      if (v === 'later') { putOff = true; void opening(); leave(); return; }
      if (screen.k === 'returning') { if (v === 'show') openTry(); else { if (v === 'keep' || v === 'off') keepReading(v === 'keep'); leave(); } return; }
      if (screen.k === 'model') {
        const sc = screen;
        if (v === 'more') { entering = true; fadeOut = true; openedKey = null; typedKey = ''; screen = { ...sc, mode: 'all', chosen: null }; draw(); return; }
        if (v === 'back') { fadeOut = true; screen = { ...sc, mode: foundRows(states).length ? 'found' : 'offer', chosen: null }; void readProviders(false); return; }
        if (v === 'free') { applying(null, 'the free models'); doing(answerLadder('free').catch((err: unknown) => { screen = { ...sc, busy: false, error: err instanceof Error ? err.message : String(err) }; draw(); })); return; }
        if (v === 'use') { const r = rowsFor(sc.mode).find((x) => x.way === sc.chosen); if (r) doing(useRow(r)); return; }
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
