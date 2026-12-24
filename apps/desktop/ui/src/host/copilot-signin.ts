import { commands } from './bindings';
import type { ProviderState } from './bindings';
import { asHostError } from './bridge';
import { mountSigninCard, providerSigninBridge } from './signin-card';
import type { SigninBridge, SigninCopy, SigninOptions } from './signin-card';

export const COPILOT_WAY = 'github-copilot.signin';

export const COPILOT_COPY: SigninCopy = {
  provider: COPILOT_WAY,
  brand: 'github',
  button: 'Sign in with GitHub',
  starting: 'Getting a code…',
  site: 'github.com',
  done: 'Signed in with GitHub.',
  gave: 'GitHub gave no code.'
};

export type CopilotBridge = SigninBridge & { signOut(): Promise<ProviderState> };
export const tauriCopilotBridge = (): CopilotBridge => providerSigninBridge(COPILOT_WAY);

export interface CopilotHandle {
  state(): Promise<ProviderState>;
  bridge: CopilotBridge;
}
export const tauriCopilot = (): CopilotHandle => ({
  state: async () => { try { return await commands.providerSigninStatus(COPILOT_WAY); } catch (e) { throw asHostError(e); } },
  bridge: tauriCopilotBridge()
});

export function mountCopilotSignin(host: HTMLElement, bridge: SigninBridge, opts: SigninOptions = {}): { destroy: () => void } {
  return mountSigninCard(host, bridge, COPILOT_COPY, opts);
}
