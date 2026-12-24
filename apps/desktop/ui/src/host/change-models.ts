import { reopenModels, tauriSetupBridge } from './setup-bridge';
import type { SetupBridge } from './setup-bridge';

export interface ChangeModelsDeps {
  reopen: () => Promise<void>;
  run: (bridge: SetupBridge, opts: { autostart: boolean; title: string }) => Promise<void>;
  bridge: () => SetupBridge;
}

export async function changeModels(deps?: Partial<ChangeModelsDeps>): Promise<{ done: Promise<void> }> {
  const reopen = deps?.reopen ?? reopenModels;
  const run = deps?.run ?? (async (bridge, opts) => { await (await import('../modules/onboarding/setup')).runFirstRun(bridge, document.body, opts); });
  const bridge = (deps?.bridge ?? tauriSetupBridge)();
  await reopen();
  return { done: run(bridge, { autostart: true, title: 'Change models' }) };
}
