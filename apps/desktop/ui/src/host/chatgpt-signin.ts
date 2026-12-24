import { commands, events } from './bindings';
import type { ChatgptCode, ChatgptSignedOut, ChatgptSigninEvent, ChatgptStatus_Serialize } from './bindings';
import { asHostError } from './bridge';
import { mountSigninCard, pageOf, pageText } from './signin-card';
import type { SigninBridge, SigninCopy, SigninOptions } from './signin-card';

export type ChatgptStatus = ChatgptStatus_Serialize;
export type { ChatgptCode, ChatgptSigninEvent };
export { pageText };
export type { SigninOptions };

export interface ChatgptBridge {
  status(): Promise<ChatgptStatus>;
  start(): Promise<ChatgptCode>;
  cancel(): Promise<void>;
  signOut(): Promise<ChatgptSignedOut>;
  onEnd(cb: (e: ChatgptSigninEvent) => void): Promise<() => void>;
  open(url: string): Promise<void>;
  copy(text: string): Promise<void>;
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}

export function tauriChatgptBridge(): ChatgptBridge {
  return {
    status: async () => (await call(commands.chatgptStatus())) as ChatgptStatus,
    start: () => call(commands.chatgptSigninStart()),
    cancel: () => call(commands.chatgptSigninCancel()),
    signOut: () => call(commands.chatgptSignOut()),
    onEnd: (cb) => events.chatgptSigninEvent.listen((e) => { cb(e.payload); }),
    open: async (url) => { await call(commands.openExternal(url)); },
    copy: (text) => navigator.clipboard.writeText(text)
  };
}

export const CHATGPT_COPY: SigninCopy = {
  provider: 'chatgpt',
  brand: 'chatgpt',
  button: 'Sign in with ChatGPT',
  starting: 'Opening OpenAI…',
  hostOpens: true,
  site: 'auth.openai.com',
  done: 'Signed in with ChatGPT.',
  gave: 'OpenAI’s sign-in did not start.'
};

const asBridge = (b: ChatgptBridge): SigninBridge => ({
  waiting: async () => {
    const s = await b.status();
    return s.state === 'signing_in' && s.code ? pageOf(s.code) : null;
  },
  start: async () => pageOf(await b.start()),
  cancel: () => b.cancel(),
  onEnd: (cb) => b.onEnd(cb),
  open: (url) => b.open(url),
  copy: (text) => b.copy(text)
});

export function mountChatgptSignin(host: HTMLElement, bridge: ChatgptBridge, opts: SigninOptions = {}): { destroy: () => void } {
  return mountSigninCard(host, asBridge(bridge), CHATGPT_COPY, opts);
}
