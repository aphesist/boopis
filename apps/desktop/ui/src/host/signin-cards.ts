import { mountChatgptSignin, tauriChatgptBridge } from './chatgpt-signin';
import { COPILOT_WAY, mountCopilotSignin, tauriCopilotBridge } from './copilot-signin';
import { registerSigninCard } from './providers-view';
import { mountXaiSignin, tauriXaiBridge, XAI_WAY } from './xai-signin';

registerSigninCard(XAI_WAY, (host, signedIn) => mountXaiSignin(host, tauriXaiBridge(), { onSignedIn: signedIn }));
registerSigninCard(COPILOT_WAY, (host, signedIn) => mountCopilotSignin(host, tauriCopilotBridge(), { onSignedIn: signedIn }));
registerSigninCard('openai.signin', (host, signedIn) => mountChatgptSignin(host, tauriChatgptBridge(), { onSignedIn: signedIn }));
