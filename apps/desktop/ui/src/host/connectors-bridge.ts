/* The connector commands of the host, as a small interface so the views never touch Tauri and tests inject a fake. The host
   validates every input again (names, URLs, commands) and keeps every key: a secret goes from a field to `install` (the
   keychain) and no further; nothing here returns one (docs/CONNECTORS.md, docs/FORMS.md section 3). */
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
  /** the curated collection, as data compiled into the app */
  catalog(): Promise<ConnectorCatalogEntry[]>;
  /** the form that asks for a source's inputs (a URL, a command, or a collection entry's setup values) */
  inputs(source: ConnectorSource, connector?: string, variant?: string): Promise<ConnectorForm>;
  /** what an install would add, exactly, and the hash the install must name; changes nothing */
  review(request: ConnectorRequest): Promise<ConnectorReview>;
  /** install what the review showed; `secrets` go to the keychain and no further */
  /** `restart`: when Hermes restarts to read a key, chosen on the review when a turn may be running (the host refuses a key install that does not say) */
  install(request: ConnectorRequest, planHash: string, secrets: Readonly<Record<string, string>>, restart?: ConnectorRestart): Promise<ConnectorInstall>;
  list(): Promise<ConnectorInfo[]>;
  test(name: string): Promise<ConnectorTest>;
  setEnabled(name: string, enabled: boolean): Promise<ConnectorTest | null>;
  remove(name: string, deleteCredentials: boolean): Promise<ConnectorRemoval>;
  /** Hermes's own OAuth flow for a remote server: resolves when it ends */
  signin(name: string): Promise<ConnectorSignIn>;
  cancelSignin(name: string): Promise<void>;
  /** the host's own sign-in for a provider id in its table (`apps/shared/data/logins.json`), run as a program and an argument vector, never through a shell; the host refuses an id it does not have */
  login(provider: string, connector?: string): Promise<ConnectorLogin>;
}

async function call<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw asHostError(e); }
}
/* the engine's probes share one loop that the first to end stops under the next (build 17: Done's test and Test again at once gave
   no cause), so every install and test of a connector waits for the one before it, whichever profile and view asked */
let probing: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = probing.then(run, run);
  probing = next.catch(() => undefined);
  return next;
}
/* a test asked while the same profile's test of that connector is still queued or running gets that test's answer: it is as
   fresh as a new one, and a second probe would only make the person wait one more probe for it */
const testing = new Map<string, Promise<ConnectorTest>>();
function joined(key: string, run: () => Promise<ConnectorTest>): Promise<ConnectorTest> {
  const had = testing.get(key);
  if (had) return had;
  const p = run().finally(() => { if (testing.get(key) === p) testing.delete(key); });
  testing.set(key, p);
  return p;
}

/** `profile`: a bot's profile name; `null` is the profile boopis is set to (the main one). */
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
