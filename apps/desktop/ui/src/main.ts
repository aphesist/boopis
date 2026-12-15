/* boopis desktop UI: the entry. The order is the contract: styles first (one cascade), the web component, the
   data provider, the modules (each registers into its slot as it loads), then the shell boots and mounts them. */
import './styles';
import '../vendor/boopis-logo.js';
import { card, kit, popover, scrollEdges, squircle, tooltip } from '@boopis/ui';
import { notifyWhenReady } from './modules/shell/notices';
import { startGlance } from '@boopis/ui';
import { startModality } from '@boopis/ui';
import { orbState, setupOrbs } from '@boopis/ui';
import { logger } from './core/log';
import { getDockApi } from './core/registry';
import { getLayout, setState, state } from './core/state';
import { emit, on } from './core/bus';
import { setProvider } from './data';
import type { DataProvider } from './data';
import type { TryReader } from './modules/onboarding/try-it';
import { selectProvider } from './data/select';
import { inTauri } from './host/bridge';
import { themeApi } from './styles/theme';
import './modules/cards';
import './modules/session';
import './modules/bots';
import './modules/dock';
import './modules/mods';
import { boot } from './modules/shell';
import { syncV7Theme } from './modules/shell/chrome';
import { launchWait, untilFirstView } from './modules/onboarding/launch';
import { windowControls } from './host/window-controls';

const log = logger('main');
/* the theme's v7 ground on the window from the first frame the script draws, before the first run and the shell (owner test 1) */
syncV7Theme();
/* the dock's words are measured in faces the first view may not use: they start loading now, so its first draw rarely waits */
kit.dockParts.preloadFonts();
/* where the engine can, the orbs draw in a worker (components/orb-worker); everywhere else the vendored element draws on this thread */
const orbs = setupOrbs();
/* the continuous corners: observe the document before anything is drawn (each module binds its own surfaces at import) */
squircle.start();
/* the focus ring and the focus tips are the keyboard's (QA A6) */
startModality();
scrollEdges.start();

/* the watchdog's and the engine update's notices wait for the shell (`notifyWhenReady`): a notice shown while the app is still
   booting has no work to sit over. The update's may offer an action (Set up) */
type NoticeAction = { label: string; onClick: () => void };
function noticeWhenReady(text: string, action?: NoticeAction): void { notifyWhenReady(text, { ms: 8000, action }); }

/* the app's provider, made once: by Try it at the end of the first run's setup (its reader is the app's, feedforward section 13), or after setup */
let made: Promise<DataProvider> | null = null;
/* a failed connection is not kept: the next use connects again (Try it connects right after setup, while the engine may be starting) */
/* e2e builds only: the whole first run as one journey (`?firstrun=journey`) runs on the lab's first-run host, which keeps the bot part's answers */
let patchProvider: ((p: DataProvider) => DataProvider) | null = null;
const connect = (): Promise<DataProvider> => (made ??= (async () => { const s = await selectProvider(), p = patchProvider ? patchProvider(s) : s; setProvider(p); await p.ready; return p; })().catch((e: unknown) => { made = null; throw e; }));
const tryReader = async (): Promise<TryReader | null> => (await import('./modules/onboarding/try-reader')).firstReader(await connect());

/* from the window's first frame to the app's first view there is never an empty one: past a short beat, the launch's status page stands
   (the host's first look, an engine left by an earlier run started again, the link to it), saying what the host reports */
const launch = inTauri() ? launchWait(document.body, windowControls()) : null;
/* a first-run page that handed over stays over the app until its first frame (motion.ts openApp): the launch's page goes from under it */
const covered = (): void => { if (document.querySelector('.hx-first-run:not([data-fr-launch])')) launch?.done(); };
if (launch) void import('./host/setup-bridge').then((m) => m.tauriSetupBridge().onProgress(launch.progress)).catch(() => undefined);

async function start(): Promise<void> {
  await orbs;
  /* the host's watchdog hears from the page from the start (host/heartbeat.ts); after it reloaded a dead or stuck page, the first beat brings its one notice */
  if (inTauri()) void import('./host/heartbeat').then((m) => { m.startHeartbeat(noticeWhenReady); }).catch((e: unknown) => { log.warn('the heartbeat did not start', e); });
  if (inTauri()) {
    /* first run: the host sets Hermes up for boopis (plugin, settings, a key) before anything connects; a screen of its own, thin on purpose */
    const [{ runFirstRun }, { tauriSetupBridge }] = await Promise.all([import('./modules/onboarding/setup'), import('./host/setup-bridge')]);
    /* an install set up before gets this app's engine code by itself (no screen): its one line is listened for before the
       check that starts it, and waits for the shell; a failed update offers the setup screen's Set up */
    await import('./host/engine-update-notice').then((m) => m.listenEngineUpdates(noticeWhenReady, () => { void runFirstRun(tauriSetupBridge(), document.body, { autostart: true }); })).catch((e: unknown) => { log.warn('engine update notices are not listened for', e); });
    const { knownGuided } = await import('./modules/onboarding/ledger');
    await runFirstRun(tauriSetupBridge(), document.body, { guided: knownGuided(), reader: tryReader });
    covered();
  }
  if (__HX_TEST_API__ && !inTauri()) {
    /* the smoke's first run (e2e build only): the real module over a scripted host, so Skip can be pressed at every step */
    const script = new URLSearchParams(location.search).get('firstrun');
    if (script) {
      const [{ runFirstRun }, fx] = await Promise.all([import('./modules/onboarding/setup'), import('./lab/onboarding-fixtures')]);
      const steps = { welcome: [fx.AT_MODELS, fx.DONE], model: [fx.AT_MODELS, fx.DONE], noengine: [fx.NO_ENGINE], refused: [fx.AT_MODELS, fx.REFUSED, fx.AT_MODELS, fx.DONE], journey: [fx.AT_MODELS, fx.DONE] }[script] ?? [fx.AT_MODELS];
      if (script === 'journey') patchProvider = (await import('./lab/first-run-journey')).journeyProvider;
      /* the journey's relaunch: a real host finds setup through, so its page does not show again; the parts resume where they were */
      const l = script === 'journey' ? (await import('./modules/onboarding/ledger')).ledger() : null;
      if (!l || (l.sessions === 'done' && l.bots === 'done')) await runFirstRun(new fx.ScriptedSetup([...steps]), document.body, { providers: fx.providersHost(fx.providerStates(fx.FOUND)), signins: fx.signinsFor(), ...(script === 'journey' ? { later: new Set(['drafts'] as const), guided: (await import('./modules/onboarding/ledger')).knownGuided() } : {}) });
    }
  }
  const provider = await connect();
  /* an upgrade from before the first run's ledger, with sign-ins, bots or sessions: one page for the one new thing (O-X03) */
  if (inTauri()) {
    const [{ returningOf }, { runFirstRun }, { tauriSetupBridge }, { tauriProvidersBridge }] = await Promise.all([import('./modules/onboarding/returning'), import('./modules/onboarding/setup'), import('./host/setup-bridge'), import('./host/providers-bridge')]);
    const returning = await returningOf(provider, tauriProvidersBridge()).catch(() => null);
    if (returning) { await runFirstRun(tauriSetupBridge(), document.body, { returning, guided: !!provider.onboarding, reader: tryReader, ...(provider.info.later ? { later: provider.info.later } : {}) }); covered(); }
  }
  /* the next first run's hello promises the boopis bot's part only when the provider has it (the host's onboarding-v1) */
  void import('./modules/onboarding/ledger').then((m) => { m.rememberGuided(!!provider.onboarding); }).catch(() => undefined);
  startGlance();
  tooltip.enable();
  if (launch) untilFirstView(launch.done);
  boot();
  void import('./modules/onboarding/lock').then((m) => { m.installLock(); });   /* a relaunch on any tab comes back locked mid-way */
  /* the host paints the next launch's first frame in the theme chosen here (QA G6) */
  if (inTauri()) void import('./host/window-ground').then((m) => { m.keepWindowGround(); }).catch((e: unknown) => { log.warn('the window ground is not kept', e); });
  if (inTauri()) void import('./host/links').then((m) => m.wireExternalLinks(undefined, (e) => { kit.notify(e instanceof Error ? e.message : 'The link did not open'); }));
  if (inTauri()) void import('./host/connectors-notice').then((m) => m.listenConnectorRestarts()).catch((e: unknown) => { log.warn('connector notices are not listened for', e); });
  /* the boopis bot asked for the first run again (ADR-0073, its `house_replay_onboarding`): the Sessions part, then its own */
  if (inTauri()) void Promise.all([import('./host/bindings'), import('./modules/onboarding/again')]).then(([{ events }, m]) => events.onboardingReplayEvent.listen((e) => { m.runFirstRunAgain(e.payload.from); })).catch((e: unknown) => { log.warn('the first run is not played again on ask', e); });
  if (__HX_TEST_API__) {
    /* the Playwright smoke and parity tests drive the app through this; it is compiled in only for `vite build --mode e2e` */
    (window as unknown as Record<string, unknown>)['__hx'] = { state, setState, on, emit, card, squircle, popover, tooltip, theme: themeApi, dock: getDockApi, layout: getLayout, data: () => provider, orbs: orbState, kit };
  }
}
start().catch((err: unknown) => {
  launch?.done();
  log.error('the app failed to start', err);
  void import('./host/notice').then((m) => { m.showStartupFailure(err); });
});
