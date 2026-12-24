import './styles';
import '../vendor/boopis-logo.js';
import { card, kit, popover, scrollEdges, squircle, tooltip } from '@boopis/ui';
import { notifyWhenReady } from './modules/shell/notices';
import { startGlance } from '@boopis/ui';
import { startModality } from '@boopis/ui';
import { installLogoRuntime, orbState, setupOrbs } from '@boopis/ui';
import { logger } from './core/log';
import { getDockApi } from './core/registry';
import { getLayout, setState, state } from './core/state';
import { emit, on } from './core/bus';
import { setProvider } from './data';
import type { DataProvider } from './data';
import type { TryReader } from './modules/onboarding/try-it';
import { selectProvider } from './data/select';
import { inTauri } from './host/bridge';
import { reach } from './host/reach';
import { readKeyStore } from './host/key-store';
import { learnMotion } from './host/motion';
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
void learnMotion();
syncV7Theme();
kit.dockParts.preloadFonts();
installLogoRuntime();
const orbs = setupOrbs();
squircle.start();
startModality();
scrollEdges.start();

type NoticeAction = { label: string; onClick: () => void };
function noticeWhenReady(text: string, action?: NoticeAction): void { notifyWhenReady(text, { ms: 8000, action }); }

let made: Promise<DataProvider> | null = null;
let patchProvider: ((p: DataProvider) => DataProvider) | null = null;
const connect = (): Promise<DataProvider> => (made ??= (async () => { const s = await selectProvider(), p = patchProvider ? patchProvider(s) : s; setProvider(p); await p.ready; return p; })().catch((e: unknown) => { made = null; throw e; }));
const tryReader = async (): Promise<TryReader | null> => (await import('./modules/onboarding/try-reader')).firstReader(await connect());

const launch = inTauri() ? launchWait(document.body, windowControls()) : null;
if (launch) void import('./host/setup-bridge').then((m) => m.tauriSetupBridge().onProgress(launch.progress)).catch(() => undefined);

async function start(): Promise<void> {
  await orbs;
  if (inTauri()) void import('./host/heartbeat').then((m) => { m.startHeartbeat(noticeWhenReady); }).catch((e: unknown) => { log.warn('the heartbeat did not start', e); });
  if (inTauri()) {
    const [{ runFirstRun }, { tauriSetupBridge }] = await Promise.all([import('./modules/onboarding/setup'), import('./host/setup-bridge')]);
    await import('./host/engine-update-notice').then((m) => m.listenEngineUpdates(noticeWhenReady, () => { void runFirstRun(tauriSetupBridge(), document.body, { autostart: true }); })).catch((e: unknown) => { log.warn('engine update notices are not listened for', e); });
    const { knownGuided } = await import('./modules/onboarding/ledger');
    await runFirstRun(tauriSetupBridge(), document.body, { guided: knownGuided(), reader: tryReader });
  }
  if (__HX_TEST_API__ && !inTauri()) {
    const script = new URLSearchParams(location.search).get('firstrun');
    if (script) {
      const [{ runFirstRun }, fx] = await Promise.all([import('./modules/onboarding/setup'), import('./lab/onboarding-fixtures')]);
      const steps = { welcome: [fx.AT_MODELS, fx.DONE], model: [fx.AT_MODELS, fx.DONE], noengine: [fx.NO_ENGINE], refused: [fx.AT_MODELS, fx.REFUSED, fx.AT_MODELS, fx.DONE], journey: [fx.AT_MODELS, fx.DONE] }[script] ?? [fx.AT_MODELS];
      if (script === 'journey') patchProvider = (await import('./lab/first-run-journey')).journeyProvider;
      const l = script === 'journey' ? (await import('./modules/onboarding/ledger')).ledger() : null;
      if (!l || (l.sessions === 'done' && l.bots === 'done')) await runFirstRun(new fx.ScriptedSetup([...steps]), document.body, { providers: fx.providersHost(fx.providerStates(fx.FOUND)), signins: fx.signinsFor(), ...(script === 'journey' ? { later: new Set(['drafts'] as const), guided: (await import('./modules/onboarding/ledger')).knownGuided() } : {}) });
    }
  }
  const provider = await reach(connect);
  if (inTauri()) {
    const [{ returningOf }, { runFirstRun }, { tauriSetupBridge }, { tauriProvidersBridge }] = await Promise.all([import('./modules/onboarding/returning'), import('./modules/onboarding/setup'), import('./host/setup-bridge'), import('./host/providers-bridge')]);
    const returning = await returningOf(provider, tauriProvidersBridge()).catch(() => null);
    if (returning) { await runFirstRun(tauriSetupBridge(), document.body, { returning, guided: !!provider.onboarding, reader: tryReader, ...(provider.info.later ? { later: provider.info.later } : {}) }); }
  }
  void import('./modules/onboarding/ledger').then((m) => { m.rememberGuided(!!provider.onboarding); }).catch(() => undefined);
  if (inTauri()) void readKeyStore();
  startGlance();
  tooltip.enable();
  if (launch) untilFirstView(launch.done);
  boot();
  void import('./modules/onboarding/lock').then((m) => { m.installLock(); });
  if (inTauri()) void import('./host/window-ground').then((m) => { m.keepWindowGround(); }).catch((e: unknown) => { log.warn('the window ground is not kept', e); });
  if (inTauri()) void import('./host/links').then((m) => m.wireExternalLinks(undefined, (e) => { kit.notify(e instanceof Error ? e.message : 'The link did not open'); }));
  if (inTauri()) void import('./host/connectors-notice').then((m) => m.listenConnectorRestarts()).catch((e: unknown) => { log.warn('connector notices are not listened for', e); });
  if (inTauri()) void Promise.all([import('./host/bindings'), import('./modules/onboarding/again')]).then(([{ events }, m]) => events.onboardingReplayEvent.listen((e) => { m.runFirstRunAgain(e.payload.from); })).catch((e: unknown) => { log.warn('the first run is not played again on ask', e); });
  if (__HX_TEST_API__) {
    (window as unknown as Record<string, unknown>)['__hx'] = { state, setState, on, emit, card, squircle, popover, tooltip, theme: themeApi, dock: getDockApi, layout: getLayout, data: () => provider, orbs: orbState, kit };
  }
}
start().catch((err: unknown) => {
  launch?.done();
  for (const page of document.querySelectorAll('.hx-first-run')) page.remove();
  log.error('the app failed to start', err);
  void import('./host/notice').then((m) => { m.showStartupFailure(err); });
});
