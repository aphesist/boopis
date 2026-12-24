import { commands } from './bindings';
import type {
  ConnectorCatalogEntry, ConnectorInfo_Deserialize, ConnectorInstall, ConnectorLogin, ConnectorRemoval, ConnectorRequest, ConnectorReview_Deserialize,
  ConnectorRestart, ConnectorSignIn, ConnectorSource, ConnectorTest, Form_Deserialize
} from './bindings';
import { asHostError } from './bridge';
import { switchConnector } from './connectors-notice';

export type { ConnectorRestart, ConnectorCatalogEntry, ConnectorInstall, ConnectorLogin, ConnectorRemoval, ConnectorRequest, ConnectorSignIn, ConnectorSource, ConnectorTest };
export type ConnectorInfo = ConnectorInfo_Deserialize;
export type ConnectorReview = ConnectorReview_Deserialize;
export type ConnectorForm = Form_Deserialize;

export interface ConnectorsBridge {
  catalog(): Promise<ConnectorCatalogEntry[]>;
  inputs(source: ConnectorSource, connector?: string, variant?: string): Promise<ConnectorForm>;
  review(request: ConnectorRequest): Promise<ConnectorReview>;
  install(request: ConnectorRequest, planHash: string, secrets: Readonly<Record<string, string>>, restart?: ConnectorRestart): Promise<ConnectorInstall>;
  list(): Promise<ConnectorInfo[]>;
  test(name: string): Promise<ConnectorTest>;
  setEnabled(name: string, enabled: boolean): Promise<ConnectorTest | null>;
  remove(name: string, deleteCredentials: boolean): Promise<ConnectorRemoval>;
  signin(name: string): Promise<ConnectorSignIn>;
  cancelSignin(name: string): Promise<void>;
  login(provider: string, connector?: string): Promise<ConnectorLogin>;
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}
let probing: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = probing.then(run, run);
  probing = next.catch(() => undefined);
  return next;
}
const testing = new Map<string, Promise<ConnectorTest>>();
function joined(key: string, run: () => Promise<ConnectorTest>): Promise<ConnectorTest> {
  const had = testing.get(key);
  if (had) return had;
  const p = run().finally(() => { if (testing.get(key) === p) testing.delete(key); });
  testing.set(key, p);
  return p;
}

export function tauriConnectorsBridge(profile: string | null = null): ConnectorsBridge {
  return {
    catalog: () => call(commands.connectorCatalog()),
    inputs: async (source, connector, variant) => (await call(commands.connectorInputs(source, connector ?? null, variant ?? null))) as ConnectorForm,
    review: async (request) => (await call(commands.connectorReview(profile, request))) as ConnectorReview,
    install: (request, planHash, secrets, restart) => inTurn(() => call(commands.connectorInstall(profile, request, planHash, { ...secrets }, restart ?? null))),
    list: async () => (await call(commands.connectorList(profile))) as ConnectorInfo[],
    test: (name) => joined(`${profile ?? ''}\n${name}`, () => inTurn(() => call(commands.connectorTest(profile, name)))),
    setEnabled: (name, enabled) => inTurn(() => call(commands.connectorSetEnabled(profile, name, enabled))),
    remove: (name, deleteCredentials) => call(commands.connectorRemove(profile, name, deleteCredentials)),
    signin: (name) => call(commands.connectorSignin(profile, name)),
    cancelSignin: async (name) => { await call(commands.connectorSigninCancel(profile, name)); },
    login: (provider, connector) => call(commands.connectorLogin(provider, connector ?? null))
  };
}

export function tauriConnectorActions(): { setEnabled(name: string, enabled: boolean): Promise<void>; signin(name: string): Promise<unknown> } {
  const bridge = tauriConnectorsBridge();
  return { setEnabled: (name, enabled) => switchConnector(bridge, name, enabled), signin: (name) => bridge.signin(name) };
}
