import { mountSigninCard, providerSigninBridge } from './signin-card';
import type { SigninBridge, SigninCopy, SigninEnd, SigninOptions, SigninPage } from './signin-card';

export type { SigninBridge, SigninEnd, SigninOptions, SigninPage };

export const XAI_WAY = 'xai.signin';

export const XAI_COPY: SigninCopy = {
  provider: 'xai',
  brand: 'xai',
  button: 'Sign in with SuperGrok',
  starting: 'Getting a code…',
  site: 'accounts.x.ai',
  done: 'Signed in with SuperGrok.',
  gave: 'xAI gave no code.'
};

export const tauriXaiBridge = (): SigninBridge => providerSigninBridge(XAI_WAY);

export const mountXaiSignin = (host: HTMLElement, bridge: SigninBridge, opts: SigninOptions = {}): { destroy: () => void } =>
  mountSigninCard(host, bridge, XAI_COPY, opts);
