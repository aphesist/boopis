import { commands } from './bindings';
import { asHostError } from './bridge';

export interface SecretsBridge {
  set(service: string, account: string, value: string): Promise<void>;
}

export function tauriSecrets(): SecretsBridge {
  return {
    async set(service, account, value) {
      try { await commands.secretSet(service, account, value); } catch (e) { throw asHostError(e); }
    }
  };
}
