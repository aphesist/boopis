/* Where bots work (ADR-0067, spec docs/specs/bots-computer.md): the places the desktop host lists, and the owner's changes to them. */
import type { Watch } from './provider';

/** One place bots may work, in the host's words. A server's `state` is `untested`, `ok` or
    `failed` (with `reason`); this computer and the container are `ready`, or `download`/`downloading` for a container's image. */
export interface Place {
  id: string;
  kind: 'here' | 'container' | 'server';
  label: string;
  hint: string;
  state: string;
  recommended?: boolean;
  /** one short line when it failed its test */
  reason: string | null;
  /** the bots that work there, by name */
  bots: readonly string[];
  /** the bots made for it before it was ready: they work on this computer meanwhile and move there once it is (the host's `waiting`) */
  waiting?: readonly string[];
  /** of those, the ones whose move there failed (the host retries when it is ready again); they keep working on this computer */
  moveFailed?: readonly string[];
  /** a server's address, port, user and the folder bots work in there */
  host?: string; port?: number; user?: string; folder?: string;
  /** where new bots work */
  isDefault?: boolean;
  /** working straight on this computer: kept under the details of This computer, never a tile */
  hidden?: boolean;
  /** This computer's container program, named in its details only (`Docker`, `Podman`) */
  runtime?: string;
  /** what boopis installs when no container program is there */
  installs?: string;
  /** a page that says how to install it, when boopis cannot */
  page?: string;
  /** boopis set the server up: the engine, its plugin and Docker */
  setUp?: boolean;
  /** a server that already runs the engine (reached by an access key, always on) */
  engine?: boolean;
  /** what boopis's plugin on that server needs: `current`, `install` or `update` */
  needs?: string;
  /** a computer of yours, paired by a code: it takes the bots' tools only (the engine stays here) */
  yours?: boolean;
  /** a server added and not set up or joined yet (its first connection stopped): never offered, listed so it can be removed */
  unfinished?: boolean;
  /** a computer of yours: its SSH port answers now; whether this computer can wake it from here (itself, or through an awake computer paired with it); `awake`, `asleep` (can be woken from here) or `off` */
  awake?: boolean; canWake?: boolean; power?: 'awake' | 'asleep' | 'off';
  /** when it was paired (RFC 3339) */
  pairedAt?: string;
}

/** a lent computer found on the local network */
export interface Found { name: string; address: string }

/** this computer's lend screen: `open` while its window waits, `code` (six digits) once a computer asked and both revealed, `peer` the computer that asked,
    `ended` attempts that ended without a pair, `paired` the name of the computer just paired, `ssh` how turning SSH on went */
export interface LendState { on: boolean; open: boolean; code: string | null; peer: string | null; ended: number; paired: string | null; port: number | null; ssh: string;
  /** what this computer can offer when lent: turning waking over the network on, and putting Docker on it */
  offers: { wake: boolean; docker: boolean } }

/** this computer's side of the pairing that runs: `code` (six digits) once both revealed */
export interface PairState { step: 'idle' | 'connecting' | 'code'; code: string | null }

/** what this computer's side is told: the codes match (yes) or not (no), or stop */
export type PairAction = 'state' | 'yes' | 'no' | 'cancel';

/** what the lend screen is told: the person said yes (opens it), the codes match (yes) or not (no, with the code that was on show: an answer to another is not taken), close the window, or turn lending off (every key out) */
export type LendAction = 'open' | 'state' | 'yes' | 'no' | 'close' | 'off';

/** a server's setup: `stage` is the row under way (`engine`, `boopis`, `docker`), `done` of `total` rows finished */
export interface SetupState { state: 'idle' | 'running' | 'failed' | 'done'; stage: string | null; done: number; total: number; reason: string | null }

/** where one bot works: the place, whether it follows the default, the folder of this computer its container sees */
export interface BotPlace { default: string; runtime: string | null; place: string; usesDefault: boolean; project: string | null; /** why its move to the place it waits for failed: a catalog code */ moveFailed?: string }

/** What Settings and a bot's "Works on" row use: the places, and the owner's changes to them. */
export interface PlacesSource {
  list: Watch<readonly Place[]>;
  refresh(): Promise<void>;
  /** one flow for every server: `host`, `user@host` or `host:port` (user root unless given). `step` says what is next: `password` (once, the person's own keys were not taken), `working` (set up under way, read it with `setupState`) or `ready`. A wrong password rejects with the host's words */
  connect(address: string, opts?: { password?: string; keyFile?: string }): Promise<{ id: string; step: 'password' | 'working' | 'ready' }>;
  /** where that run is; `reason` is `wrong_password` when the password was the cause, and nothing the person reads otherwise */
  setupState(id: string): Promise<SetupState>;
  /** stop it (Cancel) */
  cancelSetup(id: string): Promise<void>;
  /** the roster of a server that runs the engine, as its engine and its plugin report it */
  serverRoster(id: string): Promise<{ profiles: readonly unknown[]; bots: readonly unknown[] }>;
  /** the names of the bots working on that server (6h's card), as its roster lists them; none when it cannot be read */
  serverBots(id: string): Promise<string[]>;
  /** put boopis on that server, or update it; rejects while the host cannot */
  installPlugin(id: string): Promise<void>;
  /** test a server: OK, or one short reason */
  test(id: string): Promise<Place>;
  /** remove a server (boopis undoes its changes there first); while bots work there it is refused unless `moveBots`, the person's yes. Resolves with whether the server could be reached to undo them */
  remove(id: string, moveBots: boolean): Promise<boolean>;
  /** where the bot `name` works, from its next new conversation */
  setBotPlace(name: string, place: string): Promise<void>;
  /** where new bots work; no bot is moved by it (`moveBots` does that, when the person says so) */
  setDefault(id: string): Promise<void>;
  /** the names of the bots working on a place now; a bot with no record works on this computer */
  botsOn(place: string): Promise<readonly string[]>;
  /** move the bots working on `from` to `to`, each from its next conversation; a bot that cannot move stays where it is */
  moveBots(from: string, to: string): Promise<void>;
  /** install a container program: the system asks for the password in its own dialog */
  installRuntime(): Promise<void>;
  /** look again for a container program, after the person installed or started one */
  checkRuntime(): Promise<void>;
  /** the lent computers on this network now (the host listens a few seconds) */
  discover(): Promise<readonly Found[]>;
  /** pair with a lent computer at `address` or the one found; `name` is what the person calls it. Resolves with its place once both people said the codes match */
  pair(address: string | null, name: string | null): Promise<Place>;
  /** this side of that pairing: the code once there is one, and the person's answer to it */
  pairing(action: PairAction): Promise<PairState>;
  /** this computer's lend screen (7b, 7d) */
  lend(action: LendAction, code?: string, docker?: boolean): Promise<LendState>;
  /** wake a computer of yours and wait for it (up to 90 s); resolves with its place once it answers, rejects when it cannot or did not wake */
  wake(id: string): Promise<Place>;
  /** the computers on the person's tailnet that are on now, read through Tailscale's own command where it is on the path; none when it is not */
  tailnet(): Promise<readonly Found[]>;
  /** where the bot works and what it keeps */
  botState(name: string): Promise<BotPlace>;
  /** the bot works where new bots work, from its next new conversation */
  useDefault(name: string): Promise<BotPlace>;
  /** one folder of this computer inside the bot's container, or none */
  setProject(name: string, folder: string | null): Promise<BotPlace>;
}

/** What a bot's screen shows: the kit's Screen `shows`. A container with no display yet reads as `connecting`: the screen starts by itself. */
export type ScreenShows = 'live' | 'connecting' | 'asleep' | 'off';

/** One bot's screen, watched: nothing reaches it until the person takes control (`takeOver`), and only while they hold it. Sessions are
    shared: the card, the details thumb and the full view of a bot hold one between them, and the host's watch ends when the last lets go. */
export interface ScreenSession {
  shows: Watch<ScreenShows>;
  /** the picture as a JPEG data URL, or null while there is none */
  snapshot(): string | null;
  /** the picture's own element (noVNC's canvas, scaled into `into`): shown there until `unmount` */
  mount(into: HTMLElement): void;
  unmount(): void;
  /** whether the person has the screen now: the bot is paused, and the keys and the pointer reach it. Set by the host's word, never by asking */
  control: Watch<boolean>;
  /** take control: the host pauses the bot and takes the engine's control of the display first; rejects with the reason in words */
  takeOver(): Promise<void>;
  /** "I'm done": the bot goes on */
  handBack(): Promise<void>;
  /** let go; the last one to let go ends the host's watch (and gives back a screen still in control) */
  release(): void;
}

/** A bot's screen, for a bot whose place is the container; the desktop host's. Elsewhere there is none and nothing is drawn. */
export interface ScreenSource {
  open(bot: string): ScreenSession;
}

/** the first run's store row adding its connector in the chat, the one add Settings › Connectors runs (its inputs, its review, the install,
    a sign-in it needs) for each bot `ready` gives (a bot uses only its own profile's connectors); `choose` asks which way. Absent: not offered */
export type AddConnector = (id: string, steps: ConnectorSteps) => Promise<ConnectorEnd>;
/** how that add ended: cancelled, or installed and tested (`signin`: its sign-in put off; `broken`: it did not connect, why in a sentence;
    `unsure`: the test named no cause the host could tell, so `broken` only says it did not connect) */
export type ConnectorEnd = { state: 'added' | 'cancelled'; signin?: boolean; broken?: string; unsure?: boolean };
/** the collection's connector `id` as the bots of `to` have it, by the test Settings › Connectors runs; null while one of them lacks it.
    `again`: tested anew (the row's Test again), or signed in first where it is owed (its Sign in) */
export type ConnectorInstalled = (id: string, to: readonly string[], again?: 'test' | 'signin') => Promise<Omit<ConnectorEnd, 'state'> | null>;
/** where that add shows its cards, and how it asks which way to run */
export interface ConnectorSteps { show(...kids: Node[]): void; choose(ways: ReadonlyArray<{ label: string; value: string; desc: string }>): Promise<string | null>; /** a way is chosen and the add runs */ start?(): void;
  /** the bots it is for, as the row names them */ names(): readonly string[];
  /** the bots it goes to, by id, once they are made (at once when they are); rejects with a sentence when they will not be */ ready(): Promise<readonly string[]> }
