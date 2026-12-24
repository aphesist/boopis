import { commands, events } from './bindings';
import type { EndpointRequest_Deserialize, EndpointTestResult_Serialize, ProviderSigninEvent, ProviderState_Serialize, SigninCode } from './bindings';
import { asHostError } from './bridge';

export type ProviderState = ProviderState_Serialize;
export type EndpointRequest = EndpointRequest_Deserialize;
export type EndpointTest = EndpointTestResult_Serialize;
export type { ProviderSigninEvent, SigninCode };

export interface ProvidersBridge {
  list(): Promise<ProviderState[]>;
  probe(): Promise<ProviderState[]>;
  setKey(way: string, key: string): Promise<ProviderState>;
  checkKey(way: string): Promise<ProviderState>;
  remove(way: string): Promise<ProviderState>;
  signOut(way: string): Promise<ProviderState>;
  signinStart(way: string): Promise<SigninCode>;
  signinCancel(way: string): Promise<void>;
  onSigninEnd(cb: (e: ProviderSigninEvent) => void): Promise<() => void>;
  testEndpoint(request: { base_url: string; api_mode: EndpointRequest['api_mode']; key?: string | null }): Promise<EndpointTest>;
  addEndpoint(request: EndpointRequest): Promise<ProviderState>;
  useLocal(way: string, model: string | null): Promise<ProviderState>;
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}

export function tauriProvidersBridge(): ProvidersBridge {
  return {
    list: () => call(commands.providerList(null)),
    probe: () => call(commands.providerProbeLocal(null)),
    setKey: (way, key) => call(commands.providerSetKey(way, key, null)),
    checkKey: (way) => call(commands.providerCheckKey(way, null)),
    remove: (way) => call(commands.providerRemove(way, null)),
    signOut: (way) => call(commands.providerSignOut(way, null)),
    signinStart: (way) => call(commands.providerSigninStart(way, null)),
    signinCancel: async (way) => { await call(commands.providerSigninCancel(way)); },
    onSigninEnd: (cb) => events.providerSigninEvent.listen((e) => { cb(e.payload); }),
    testEndpoint: (r) => call(commands.providerTestEndpoint({ base_url: r.base_url, api_mode: r.api_mode, key: r.key ?? null })),
    addEndpoint: (r) => call(commands.providerAddEndpoint(r)),
    useLocal: (way, model) => call(commands.providerUseLocal(way, model, null))
  };
}
