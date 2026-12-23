import { commands } from './bindings';

export type KeyStore = 'keychain' | 'file';
export const KEY_STORE_WORDS: Readonly<Record<KeyStore, string>> = { keychain: 'Keys are stored in your keychain.', file: 'Keys are stored in an encrypted file.' };

let known: KeyStore | null = null;
export const setKeyStore = (kind: KeyStore | null): void => { known = kind; };
export const keyStoreLine = (): string => (known ? KEY_STORE_WORDS[known] : '');
export async function readKeyStore(): Promise<KeyStore | null> {
  const kind = await commands.secretStoreKind().catch(() => null);
  setKeyStore(kind === 'keychain' || kind === 'file' ? kind : null);
  return known;
}
