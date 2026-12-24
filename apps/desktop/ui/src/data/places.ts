import type { Watch } from './provider';

export interface Place {
  id: string;
  kind: 'here' | 'container' | 'server';
  label: string;
  hint: string;
  state: string;
  recommended?: boolean;
  reason: string | null;
  bots: readonly string[];
  waiting?: readonly string[];
  moveFailed?: readonly string[];
  host?: string; port?: number; user?: string; folder?: string;
  isDefault?: boolean;
  hidden?: boolean;
  runtime?: string;
  installs?: string;
  page?: string;
  setUp?: boolean;
  engine?: boolean;
  needs?: string;
  yours?: boolean;
  unfinished?: boolean;
  awake?: boolean; canWake?: boolean; power?: 'awake' | 'asleep' | 'off';
  pairedAt?: string;
}

export interface Found { name: string; address: string }

export interface LendState { on: boolean; open: boolean; code: string | null; peer: string | null; ended: number; paired: string | null; port: number | null; ssh: string;
  offers: { wake: boolean; docker: boolean } }

export interface PairState { step: 'idle' | 'connecting' | 'code'; code: string | null }

export type PairAction = 'state' | 'yes' | 'no' | 'cancel';

export type LendAction = 'open' | 'state' | 'yes' | 'no' | 'close' | 'off';

export interface SetupState { state: 'idle' | 'running' | 'failed' | 'done'; stage: string | null; done: number; total: number; reason: string | null }

export interface BotPlace { default: string; runtime: string | null; place: string; usesDefault: boolean; project: string | null; moveFailed?: string }

export interface PlacesSource {
  list: Watch<readonly Place[]>;
  refresh(): Promise<void>;
  connect(address: string, opts?: { password?: string; keyFile?: string }): Promise<{ id: string; step: 'password' | 'working' | 'ready' }>;
  setupState(id: string): Promise<SetupState>;
  cancelSetup(id: string): Promise<void>;
  serverRoster(id: string): Promise<{ profiles: readonly unknown[]; bots: readonly unknown[] }>;
  serverBots(id: string): Promise<string[]>;
  installPlugin(id: string): Promise<void>;
  test(id: string): Promise<Place>;
  remove(id: string, moveBots: boolean): Promise<boolean>;
  setBotPlace(name: string, place: string): Promise<void>;
  setDefault(id: string): Promise<void>;
  botsOn(place: string): Promise<readonly string[]>;
  moveBots(from: string, to: string): Promise<void>;
  installRuntime(): Promise<void>;
  checkRuntime(): Promise<void>;
  discover(): Promise<readonly Found[]>;
  pair(address: string | null, name: string | null): Promise<Place>;
  pairing(action: PairAction): Promise<PairState>;
  lend(action: LendAction, code?: string, docker?: boolean): Promise<LendState>;
  wake(id: string): Promise<Place>;
  tailnet(): Promise<readonly Found[]>;
  botState(name: string): Promise<BotPlace>;
  useDefault(name: string): Promise<BotPlace>;
  setProject(name: string, folder: string | null): Promise<BotPlace>;
}

export type ScreenShows = 'live' | 'connecting' | 'asleep' | 'off';

export interface ScreenSession {
  shows: Watch<ScreenShows>;
  snapshot(): string | null;
  mount(into: HTMLElement): void;
  unmount(): void;
  control: Watch<boolean>;
  takeOver(): Promise<void>;
  handBack(): Promise<void>;
  release(): void;
}

export interface ScreenSource {
  open(bot: string): ScreenSession;
}

export type AddConnector = (id: string, steps: ConnectorSteps) => Promise<ConnectorEnd>;
export type ConnectorEnd = { state: 'added' | 'cancelled'; signin?: boolean; broken?: string; unsure?: boolean };
export type ConnectorInstalled = (id: string, to: readonly string[], again?: 'test' | 'signin') => Promise<Omit<ConnectorEnd, 'state'> | null>;
export interface ConnectorSteps { show(...kids: Node[]): void; choose(ways: ReadonlyArray<{ label: string; value: string; desc: string }>): Promise<string | null>; start?(): void;
  names(): readonly string[];
  ready(): Promise<readonly string[]> }
