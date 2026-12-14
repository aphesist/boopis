/* Where bots work (ADR-0067, spec docs/specs/bots-computer.md): the places the desktop host lists, and the owner's changes to them. */
import type { Watch } from './provider';

/** One place bots may work, in the host's words. A server's `state` is `untrusted` (its key waits for a yes), `untested`, `ok` or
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
  /** a server's host key as OpenSSH prints it (`SHA256:...`), shown before it is trusted */
  fingerprint: string | null;
  /** the public half of a key boopis made, to copy into the server's `authorized_keys` */
  publicKey: string | null;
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

/** a bare server's setup: `stage` is the row under way (`engine`, `boopis`, `docker`), `done` of `total` rows finished */
export interface SetupState { state: 'idle' | 'running' | 'failed' | 'done'; stage: string | null; done: number; total: number }

/** where one bot works: the place, whether it follows the default, the folder of this computer its container sees */
export interface BotPlace { default: string; runtime: string | null; place: string; usesDefault: boolean; project: string | null }

/** What Settings and a bot's "Works on" row use: the places, and the owner's changes to them. */
export interface PlacesSource {
  list: Watch<readonly Place[]>;
  refresh(): Promise<void>;
  /** add a server over SSH; no `keyPath`: boopis makes a key and the answer carries its public half */
  addServer(form: { name: string; host: string; port?: number; user: string; keyPath?: string; folder?: string }): Promise<Place>;
  /** is there an engine at the address? the certificate is checked; resolves with the address as it will be kept */
  checkServer(address: string): Promise<{ address: string; engine: string }>;
  /** the host key the server at `address` shows, to confirm (stories 6a, 6b); nothing is kept */
  hostKey(address: string): Promise<{ host: string; port: number; fingerprint: string }>;
  /** make the SSH key the form shows before the server exists (6f): its public half */
  newKey(): Promise<string>;
  /** add a bare server over SSH with the host key the person confirmed; no `keyPath`: the key `newKey` made */
  addSsh(form: { name: string; host: string; port: number | null; user: string; keyPath: string | null; fingerprint: string }): Promise<Place>;
  /** set a bare server up (6k, 6g): the password is used once, for this run, over SSH, and kept by nothing */
  setUp(id: string, password: string): Promise<void>;
  /** where that run is */
  setupState(id: string): Promise<SetupState>;
  /** stop it (6g's Cancel) */
  cancelSetup(id: string): Promise<void>;
  /** add a server that runs the engine, by its access key (sent once, never kept by the window) */
  addEngine(name: string, address: string, key: string): Promise<Place>;
  /** a new access key for a server whose key was refused; its parked link dials again */
  rekey(id: string, key: string): Promise<Place>;
  /** the roster of a server that runs the engine, as its engine and its plugin report it */
  serverRoster(id: string): Promise<{ profiles: readonly unknown[]; bots: readonly unknown[] }>;
  /** the names of the bots working on that server (6h's card), as its roster lists them; none when it cannot be read */
  serverBots(id: string): Promise<string[]>;
  /** put boopis on that server, or update it; rejects while the host cannot */
  installPlugin(id: string): Promise<void>;
  /** trust the server's key the person was shown, by its fingerprint */
  trust(id: string, fingerprint: string): Promise<Place>;
  /** test a server: OK, or one short reason */
  test(id: string): Promise<Place>;
  /** remove a server; while bots work there it is refused unless `moveBots`, the person's yes */
  remove(id: string, moveBots: boolean): Promise<void>;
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
