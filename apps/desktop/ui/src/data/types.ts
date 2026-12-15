/* The entities the UI reads. They are plain data (no functions, no DOM): the mock provider fills them from
   mock-data.ts today and the live provider (Hermes gateway and the boopis plugin's streams) fills the same
   shapes later. A field that is `null` is unknown and the UI shows it as unknown (AGENTS.md invariant 5). */
import type { ThreadLine } from './session-s0';
import type { AskMessage } from './ask';
export interface User { name: string; initials: string }
/** the boopis bot is the engine's own (the default profile): drawn in the theme's ink, and never one of the person's own bots */
export const BOOPIS_ID = 'boopis';

/* ───────── bots ───────── */
export type BotState = 'idle' | 'listening' | 'thinking' | 'working' | 'compute' | 'speaking' | 'needs' | 'done' | 'happy' | 'sleeping' | 'error';
export type Governance = 'governed' | 'ungoverned';
export interface BotConfig {
  instructions: string;
  gov: Governance;
  model: string;
  /** dollars per run, as typed ("2.50"); '' when the bot has no cap (the default: no limit unless the owner sets one) */
  cap: string;
  /** a five-field cron expression, or '' for "only when asked" */
  cron: string;
  channels: Readonly<Record<string, boolean>>;
  /** what it may do, per kind of action (`APPROVALS`): Allow, Ask or Block, as the plugin enforces it (ADR-0050) */
  approvals: Readonly<Record<string, ApprovalTier>>;
  workspace: 'worktree' | 'sandbox';
}
/** a bot's tier for one kind of action: it does it, it asks first, or it may not */
export type ApprovalTier = 'allow' | 'ask' | 'block';
export const APPROVAL_TIERS: readonly ApprovalTier[] = ['allow', 'ask', 'block'];
export interface Bot {
  id: string; name: string; role: string;
  /** the orb2 look: bot data, not interface colour */
  shape: string; color: string;
  state: BotState | string;
  /** what the bot waits on the user for ('approval'), else null */
  attention: string | null;
  paused: boolean;
  /** what a busy bot is doing, in words ('' when unknown) */
  activity: string;
  /** dollars spent today, as shown ("0.11") */
  spent: string;
  /** its last message, for a bot with no thread yet; null when unknown */
  last: { t: string; text: string } | null;
  /** a few things to ask it, shown on an empty thread */
  ideas: readonly string[];
  cfg: BotConfig;
  /** what Hermes reports about the profile this bot is (the live provider's; the mock's bots have none) */
  info?: BotInfo;
  /** true when Hermes has this profile and boopis has never kept anything for it (no `boopis/bot.json`): made with the
   *  `hermes` command, say. Absent when boopis made it, and when the plugin did not say (unknown is never marked). The
   *  mark goes away once any boopis setting is saved for it. */
  madeOutside?: true;
}
/** one scheduled job of a bot's profile, as Hermes's cron store reports it */
export interface BotJob {
  id: string; name: string;
  /** Hermes's own schedule string: a cron expression, "every 2h", "30m", a timestamp */
  schedule: string;
  /** the start of the job's prompt, as Hermes shows it */
  prompt: string;
  enabled: boolean;
  /** "in 3 h", "monday 09:00": when it runs next, '' when Hermes gives no time */
  next: string;
  /** how the last run ended, as Hermes says ('ok', 'error'), null when it has not run */
  last: string | null;
  /** where its result goes, as Hermes keeps it (`local`, `origin`, `room:<room id>[@<profile>]`, a platform); '' when it names none */
  deliver: string;
}
/** a session of a bot's profile (a thread: a chat, a routine's run, a delegated job) */
export interface BotSession { id: string; title: string; when: string; messages: number | null; source: string }
export interface BotCapability { name: string; label: string; enabled: boolean }
/** What Hermes reports about a teammate. A field Hermes has not answered (yet) is `null` and the UI shows it as unknown;
 *  `notes` says why, in words. Never filled with a guess. */
/** the kanban card a bot's worker is on, as the worker's session names it ('' when it has no title) */
export interface BotWorker { title: string }
export interface BotInfo {
  /** the Hermes profile's name and folder */
  profile: string; path: string;
  /** `provider/model` as Hermes has it pinned, null when the profile has none or Hermes has not said */
  model: string | null; provider: string | null;
  skills: readonly BotCapability[] | null;
  toolsets: readonly BotCapability[] | null;
  mcpServers: readonly BotCapability[] | null;
  jobs: readonly BotJob[] | null;
  sessions: readonly BotSession[] | null;
  /** SOUL.md as saved; null until read */
  soul: string | null;
  /** Hermes's own "active now" rule: it wrote within the last 90 seconds, or a worker of it did. null: unknown */
  running: boolean | null;
  /** a kanban worker of this bot wrote within the last 90 seconds: the bot is doing a card as well as whatever it does in rooms
   *  and chats (the engine runs that worker as a second session of the same profile and does not tie the two together) */
  worker?: BotWorker | null;
  /** its project folder (the engine's `terminal.cwd`): its sessions start there and read the folder's AGENTS.md or CLAUDE.md.
   *  null: it has none, or boopis's record was not read. What is wrong with it is `notes.project`. */
  project?: string | null;
  notes: Readonly<Partial<Record<'detail' | 'jobs' | 'sessions' | 'store' | 'setup' | 'project', string>>>;
}
/** an archived teammate: a profile renamed out of the way (nothing was deleted). `id` is the profile's name now, `was` the name it
 *  returns to, `at` when it was archived (ISO, '' when unknown) and `when` the same as the list says it ("5m", "yesterday", "mon") */
export interface ArchivedBot { id: string; name: string; was: string; at: string; when: string }
export interface BotDraft { name: string; role: string; shape: string; color: string }
export interface BotSuggestion { name: string; desc: string; shape: string; color: string }
export interface Choice { id: string; name: string; hint?: string; /** the tiers a kind of action offers, when not all three */ tiers?: readonly ApprovalTier[] }
export interface BotCatalog {
  models: readonly string[];
  /** where a bot can be reached; 'app' is always on */
  channels: readonly Choice[];
  /** what it asks before doing */
  approvals: readonly Choice[];
  suggestions: readonly BotSuggestion[];
  /** names a bot cannot take (Hermes's own `default`, and the prefix an archived profile carries); the live provider's */
  reserved?: readonly string[];
}

/** an approval request: the data of an `approval` card */
export interface ApprovalData {
  id?: string; title: string; quote?: string; item?: readonly string[]; meta?: string; from?: string;
  actions?: readonly string[];
  /** the approval rule that made the bot ask, by its name ("Pushes to a shared branch"); absent when no rule is known */
  rule?: string;
  /** what a standing answer would cover, as the rules engine names it ("staging"): the dock's second answer then reads "Always for
      staging" (K03, K04), and "Always allow" without it. Nothing supplies it until the rules engine exists (`approval-rules`) */
  scope?: string;
}
export interface TextMessage { kind: 'text'; id: string; who: string; t: string; text: string; via?: 'bots' | 'dock' }
export interface ApprovalMessage {
  kind: 'approval'; id: string; who: string; t: string; data: ApprovalData; resolved?: 'approved' | 'denied'; resolvedAt?: string;
  /** how it was allowed: once, for the turn, always (the rules engine's standing answer), or edited first */ how?: 'once' | 'turn' | 'always' | 'edited';
  /** "Always allow" kept a draft exception for Settings (the host said so) */ drafted?: boolean;
}
/** a line the app says in a thread and nobody in it does: a message that was not sent, a reply that failed */
export interface NoteMessage { kind: 'note'; id: string; who: 'app'; t: string; text: string }
/** a tool call the bot made, one row of its thread: the tool's name ("Read") and what it was called on ("14 merged pull requests") */
export interface ToolMessage {
  kind: 'tool'; id: string; who: string; t: string; tool: string; target: string;
  /** a shell (its row leads with the terminal glyph); else a task */ shell?: boolean;
  /** a task's steps, in order: done, the one running now, those to do; each with what it says at its end ("0:12", "3 of 5 suites") */
  steps?: readonly { text: string; state: 'done' | 'now' | 'todo' | 'failed'; time?: string }[];
  /** what became of the call: running, done, failed (it ran and erred) or refused (it never ran); absent is done */
  state?: 'running' | 'done' | 'failed' | 'refused';
  /** why it failed or was refused, one line */ why?: string;
  /** the engine's id for the call (a later frame of the same call finds its row) */ call?: string;
}
/** a file the bot wrote or handed over: its name and one line about it ("41 lines, 2.1 KB") */
export interface FileMessage { kind: 'file'; id: string; who: string; t: string; name: string; meta: string }
export type ThreadMessage = TextMessage | ApprovalMessage | NoteMessage | ToolMessage | FileMessage | AskMessage;

/* ───────── bot groups (team chat) ───────── */
/** one member of a group: a bot, by the profile it is. `handle` is what `@` names in a message */
export interface GroupMember { id: string; profile: string; handle: string; name: string }
export interface Group {
  id: string; name: string;
  members: readonly GroupMember[];
  /** the ids of the members working on a reply now */
  working: readonly string[];
  /** the member who answers a new conversation first when the room routes through a lead; an @name brings a member in at once */
  lead?: string;

  /** what each member at work is doing, in the order the room took them (absent when the room does not say) */
  activity?: readonly MemberActivity[];

  /** a conversation is running in the room: members are replying, or the next round is about to start. A message written now
   *  would stop that work (the engine drops a running member's answer when a newer message arrives), so it waits in `queued` */
  busy: boolean;
  /** the messages held back until the members have finished, oldest first; the user can take each back or send it at once */
  queued: readonly GroupQueued[];
  /** what the room's conversation has cost so far, as shown ("0.21"); absent when the room does not say (never summed up here) */
  spent?: string | null;
}
/** a message written while the room was busy: kept in boopis, not yet in the room */
export interface GroupQueued { id: string; text: string; t: string }
/** one member at work in a room: queued (next), running, or stopping; the round it answers in (0 answers the user), when it
    started (ms since the epoch) and the tool it is in now, when the room says */
export interface MemberActivity { member: string; status: 'queued' | 'running' | 'stopping'; round: number | null; startedAt: number | null; tool: string | null }
/** a group put away: kept, with its messages, until it is restored */
export interface ArchivedGroup { id: string; name: string; members: readonly GroupMember[] }
/** a message in a group's thread: `who` is 'you' or a member's id. `round` 0 is a member's answer to the user, a later round the
    members among themselves (absent for the user's own and where the room does not say); `to` the members it was sent to, when
    the room names them */
export interface GroupText { kind: 'text'; id: string; who: string; t: string; text: string; round?: number | null; to?: readonly string[] }
/** a line the app says in the thread: a member that could not reply, a conversation paused at its limit (`more` then names what Continue lets run) */
export interface GroupNote { kind: 'note'; id: string; t: string; text: string; more?: string; /** what the line is about, when the room says: a routine a member made (its line leads with the clock) */ about?: 'routine';
  /** a hand-off: the room's lead passed the user's message on to other members (the engine's `room.assignment`); member ids. The
      thread draws it as the kit's hand-off line (board K02-12: the lead's orb, a chevron, whom it went to) */
  handoff?: { from: string; to: readonly string[] } }
export type GroupMessage = GroupText | GroupNote;

/* ───────── what waits on the user ───────── */
export interface BlankData {
  question: string; short: string; options: readonly string[]; answer?: string | undefined; model?: string;
  /** what answering rewrites the sentence it sits in into: the words before the answer and after it */
  rewrites?: Readonly<Record<string, { lead: string; tail: string }>>;
  /** the live provider's: the blank's id on the plugin, and the words around an answer that matches no option */
  id?: string;
  free?: readonly [lead: string, tail: string];
  /** the blank lapsed and the agent went on with this guess (board S23: "(my guess)" in the reply, the question as a card under it;
      0.2.0 D: no provider sends it yet). Answering still changes it */
  guess?: string;
}
export interface ApprovalWait { id: string; kind: 'approval'; bot: string; who: string; title: string; data: ApprovalData }
export interface BlankWait { id: string; kind: 'blank'; bot?: undefined; who: string; title: string; data: BlankData }
export interface FormWait { id: string; kind: 'form'; bot?: undefined; who: string; title: string; data: FormSpec }
export type Wait = ApprovalWait | BlankWait | FormWait;
export type WaitOutcome = 'approved' | 'denied' | string;

/* ───────── forms (docs/FORMS.md): one schema-driven card for everything that needs the user ───────── */
export type FormKind = 'credential' | 'question' | 'approval' | 'permission' | 'signin' | 'setup' | 'connector' | 'choice' | 'plan' | 'feedback' | 'theme' | 'endpoint';
export type PickerKind = 'folder' | 'file' | 'model' | 'repo' | 'host' | 'teammate' | 'branch';
/** who is asking (FORMS.md section 4a); the same slot draws every card, in every place a card can appear */
export type Origin =
  | { kind: 'teammate'; ids?: readonly string[]; id?: string; via?: string | null }
  | { kind: 'agent'; model: string }
  | { kind: 'plugin' | 'hermes' | 'host' }
  | { kind: 'mcp'; server?: string; trust?: string }
  /** a Claude Code mod asks (`$.ui.ask`); drawn as its glyph and "name mod" (DESIGN-SYSTEM.md 14.29) */
  | { kind: 'mod'; plugin: string };
/** a field of MCP elicitation's `requestedSchema` plus the boopis extensions */
export interface FieldSchema {
  type?: 'string' | 'number' | 'integer' | 'boolean';
  title?: string; description?: string; default?: unknown; format?: string; placeholder?: string;
  enum?: readonly unknown[]; enumNames?: readonly string[];
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number; pattern?: string;
  'x-secret'?: boolean; 'x-secret-ref'?: string; 'x-multi'?: boolean; 'x-other'?: boolean; 'x-multiline'?: boolean; 'x-mono'?: boolean; 'x-error'?: string;
  /** one preview per option, in the order of `enum` (code, text or a note) */
  'x-preview'?: ReadonlyArray<{ code?: string; text?: string; note?: string } | null>;
  'x-picker'?: PickerKind; 'x-upload'?: boolean;
  /** `server`: an installed connector (an MCP server in Hermes) signed in with OAuth through Hermes's own flow. Otherwise `provider` is an id in
      the host's own table of sign-in commands (apps/shared/data/logins.json); the host runs that entry and nothing a form says. `command` and `args`
      are never run: a field that carries them is a sign-in boopis does not know */
  'x-signin'?: { provider?: string; flow?: 'browser' | 'device' | 'cli'; host?: string; server?: string; command?: string; args?: readonly string[] };
}
export interface FormSchema { type?: 'object'; properties?: Readonly<Record<string, FieldSchema>>; required?: readonly string[] }
/** a form as the card draws it */
export interface FormSpec {
  id: string; kind: FormKind; title: string; schema: FormSchema;
  /** why it is needed, and what happens on submit */
  why?: string; effect?: string;
  origin?: Origin;
  submit?: { label?: string; hold?: boolean };
  cancel?: { label?: string } | false;
  /** false: no "Later" (a form with nowhere to wait: first-run setup) */
  defer?: boolean;
  /** set when the form was answered elsewhere or lapsed: the card shows its receipt */
  resolved?: FormStatus;
  /** the form lapses at this time (ms since the epoch); `expires` is its words ("expires in 9 min") */
  expiresAt?: number; expires?: string;
  /** what shows before the fields: a config diff, a plan, a connector's contents */
  diff?: string; file?: string; plan?: readonly string[]; contents?: ReadonlyArray<readonly [string, string?]>; pinned?: string;
  provider?: string; name?: string; scope?: string; receipt?: string;
  /** a theme card (`kind: 'theme'`): the colours on offer as [label, hex] swatches, and whether the app shows them live while the card is open */
  swatches?: ReadonlyArray<readonly [label: string, hex: string]>; preview?: boolean;
  /** the words of a card the UI answers itself (a theme card's Reject and Later) */
  cancelledText?: string; deferredText?: string;
  /** what the card says while the answer is being sent (the kind's own words when absent) */
  busyText?: string;
}
/** what a submitted form carries: the non-secret values, and the secret fields' values for the host's keychain alone */
export interface FormOutcome { values: Readonly<Record<string, unknown>>; secrets: Readonly<Record<string, string>> }
export type FormStatus = 'submitted' | 'cancelled' | 'expired';
/** what this build can do for the fields that reach outside the page */
export interface FormCan { signin: boolean; upload: boolean; folder: boolean }
export interface PickerItem { value: string; label: string; desc?: string }

/* ───────── mods (docs/MODS.md, docs/PROTOCOL.md section 3: `mod.*`) ───────── */
/** an element tree as the plugin sends it: `{type, props, children}`, handlers as `{"$handler": id}`. The renderer checks it. */
export interface ModTree { type: string; props: Readonly<Record<string, unknown>>; children: readonly unknown[] }
/** what a site shows: a mod's tree, the app's own drawing (no mod drew it), or a tree the plugin refused (the reason is the mod's log) */
export type ModDrawing = { kind: 'tree'; tree: ModTree } | { kind: 'default' } | { kind: 'skipped'; reason: string };
export interface ModPane {
  id: string; plugin: string; title: string; focus: boolean; closeOnEscape: boolean;
  /** how many times the mod opened it (an open of a pane the user closed brings it back) */
  opens: number;
  /** null until the first draw */
  drawing: ModDrawing | null;
}
/** the band above the composer: one drawing (the chain answers a site once, so there is one row); `plugin` is the mod that drew it when the plugin said, else null */
export interface ModBand { plugin: string | null; drawing: ModDrawing }
export interface ModStatus { plugin: string; text: string }
/** `$.ui.log`: a quiet line in the conversation that the model does not read; `plugin` is '' when boopis speaks about the mods */
export interface ModLogLine { id: number; plugin: string; level: 'info' | 'warn'; text: string; at: number }
/** a row a mod placed in the conversation (`Placed` site) */
export interface ModPlaced { id: string; plugin: string | null; tree: ModTree; at: number }
/** a theme a mod offers (`$.theme.set`): colours by token (`--brass`) or Claude Code name (`claude`); the UI maps and previews them */
export interface ModTheme { plugin: string; colors: Readonly<Record<string, string>>; label: string | null }
/** everything one session's mods draw, as of now. Replaced, never mutated. */
export interface ModSession {
  /** mods are loaded in this session */
  active: boolean;
  /** the loaded mods' names (from `mod.list`) */
  plugins: readonly string[];
  /** why the session's mods stopped (the worker exited), else '' */
  stopped: string;
  panes: readonly ModPane[];
  band: ModBand | null;
  status: readonly ModStatus[];
  log: readonly ModLogLine[];
  placed: readonly ModPlaced[];
  theme: ModTheme | null;
}
/** what a mod said that is not state */
export type ModsEvent =
  | { type: 'notice'; sessionId: string; plugin: string; text: string; timeoutMs: number }
  | { type: 'notify'; sessionId: string; plugin: string; title: string; text: string };

/* ───────── sessions ───────── */
export interface SessionSummary {
  id: string; project: string; title: string; when: string; running?: boolean;
  /** the branch or worktree it works on ("w32/dock-paint"); absent when unknown */
  branch?: string;
  /** the model that answers in it (an id or a readable name: its provider's mark leads the row); absent when unknown */
  model?: string;
  /** what it waits on you for: an approval stops it (the inbox's "Needs you"), a question does not (it works on with its guess) */
  needs?: 'approval' | 'question';
  pinned?: boolean;
  /** its pull request as the details name it ("#412"); no provider knows one yet (`LaterFeature` `pull-request`) */
  pullRequest?: string;
  /** made here and not started: nothing was sent yet (the provider that made it says so). Its place is the new session's canvas,
      not a row of the list; it is a session like any other once it has a turn */
  draft?: boolean;
}
/** a usage limit that is close: said above the composer ("Approaching the weekly limit, 81% used, resets Wed 09:00") */
export interface LimitNotice { id: string; title: string; detail: string }
/** one step of a turn. `refused`: a call that never ran (the plugin or the engine blocked it, QA B1); `why` says why in one line */
export interface Step { title: string; mono?: boolean; meta?: readonly string[]; time: string; kind?: 'step' | 'fail' | 'escalate' | 'refused'; why?: string }
/** how the gate went on a change the turn tried to ship, when it did not pass (board S38): the checks that ran, what the failing one
    printed (empty when the engine did not say), the files the change touched, and what became of the change, in one sentence */
export interface GateFail { checks: readonly string[]; output: readonly string[]; files: readonly string[]; note: string }
export interface Ship { title: string; quote: string; passed: number; rolledBack: number; files: number; add: number; del: number; branch: string }
/** something attached to a message: a file, a picture or a folder. `path` is absolute on the machine the engine runs on; the page build has only a name. */
export interface Attached { name: string; kind: 'file' | 'image' | 'folder'; path?: string; bytes?: number }
/** a task the session handed to another model (the engine's child agent): who runs it, what it was told, how it is going */
export type ChildStatus = 'queued' | 'running' | 'done' | 'failed' | 'stopped';
export interface ChildTask {
  /** the card's identity: the engine's subagent id once it has one, else the delegation and task index */
  id: string;
  /** the engine's subagent id (what stopping a child names); '' until the child starts */
  subagentId: string;
  /** the child's own session: what "open" reads; '' until it exists */
  childSession: string;
  index: number;
  goal: string;
  /** the model the child runs on, as the engine reports it; '' until it says */
  model: string;
  status: ChildStatus;
  /** when it started (ms), for the running clock; null before */
  startedAt: number | null;
  /** how long it ran, once it ended (seconds); null while it runs or when the engine did not say */
  seconds: number | null;
  tools: number;
  /** what it is doing now: the last tool it called, or a line of its thinking */
  now: string;
  /** what it reported, or why it failed ('' until it ends) */
  summary: string;
  /** a resumed turn: the report was longer than the turn book keeps (ADR-0036), so the summary ends early. The card says so */
  cut?: boolean | undefined;
}
export interface UserTurn { id: string; role: 'user'; at: string; text: string; attachments?: readonly Attached[] }
export interface AgentTurn {
  id: string; role: 'assistant';
  /** "qwen3-coder → sonnet 5.5": the models the turn ran on (the agent has no name). Empty when nothing recorded who answered
   *  (a turn from before it was recorded): shown as unknown, never as the model the session has now */
  model: string;
  /** the turn ran outside governed mode: the person asked for it with an "@" mention (the plugin's one-turn exception, ADR-0036) */
  ungoverned?: boolean | undefined;
  /** elapsed and cost as shown ("3m 42s", "$0.37") */
  time: string; cost: string;
  stepCount: number; steps: readonly Step[];
  paragraphs: readonly string[]; bullets: readonly string[];
  blank?: BlankData | undefined; ship?: Ship | undefined;
  /** the forms the agent (or the plugin) opened in this turn, open or answered */
  forms?: readonly FormSpec[] | undefined;
  /** the tasks the session handed to other models in this turn (live, or read back from the turn book after a resume: the engine's transcript does not carry them) */
  children?: readonly ChildTask[] | undefined;
  /** why Smart picked this model, in a few words ("debugging"); absent when a person picked it or the engine's default answered */
  why?: string | undefined;
  status: 'done' | 'running' | 'stopped';
  /** a council turn: the members' answers and the combiner (`host/live/council.ts`); absent on every other turn */
  council?: CouncilTurn | undefined;
  /** when a running turn started (ms since the epoch): a redraw continues its clock from here (session-launch.md 2.2) */
  startedAt?: number | undefined;
  /** the ships this turn kept, oldest first (`checkpoint.list`): what "Rewind files to here" goes back to */
  kept?: readonly string[] | undefined;
  /** the turn's last ship did not pass its gate and was not kept (cleared by a later ship of the turn that passes) */
  gate?: GateFail | undefined;
  /** the engine's id of the turn, when the plugin recorded it (a resumed turn): how its kept ships are found */
  engineTurn?: string | undefined;
  /** the engine waits to try the model again (QA B2): the status line says "Retrying" */
  retrying?: boolean | undefined;
}
export type Turn = UserTurn | AgentTurn;
export interface Conversation {
  turns: readonly Turn[];
  /** the lines about the thread itself (a setting changed, a rewind), each after the turn it follows (ADR-0057, ADR-0058) */
  lines?: readonly ThreadLine[] | undefined;
}
export type ConversationEvent =
  | { type: 'turn-added'; turn: Turn }
  | { type: 'step-added'; turnId: string; step: Step }
  | { type: 'turn-finished'; turnId: string; time: string; cost: string; stepCount: number; paragraphs: readonly string[]; stopped: boolean;
      /** the model (or the route of tiers) that actually answered, as the engine reported it; absent when it said nothing new */ model?: string | undefined; why?: string | undefined }
  /** the model (route) of a running turn changed: the ladder escalated, or the engine named the model that took over */
  | { type: 'turn-model'; turnId: string; model: string }
  | { type: 'blank-answered'; turnId: string; answer: string }
  /** a council turn's members answered (one more of them, or the combiner started); the whole state of the council, replacing the last */
  | { type: 'council'; turnId: string; council: CouncilTurn }
  /** a blank was opened while the turn runs (the live provider's, additive) */
  | { type: 'blank-opened'; turnId: string; blank: BlankData }
  /** a form was opened where this turn raised it, and later answered, cancelled or lapsed (here or in another place) */
  | { type: 'form-opened'; turnId: string; form: FormSpec }
  | { type: 'form-resolved'; turnId: string; formId: string; status: FormStatus; receipt?: string }
  /** a task handed to another model started, progressed or ended (the whole card, again) */
  | { type: 'child-updated'; turnId: string; child: ChildTask }
  /** the running turn waits to try its model again (the engine's retry after a provider error, QA B2); false once it goes on */
  | { type: 'turn-retrying'; turnId: string; on: boolean }
  /** the running turn's answer so far (the live provider streams it; the mock sends the whole answer with `turn-finished`) */
  | { type: 'turn-text'; turnId: string; paragraphs: readonly string[] }
  /** a line about the thread itself arrived, or one changed (a rewind's undo is spent): replaced by id */
  | { type: 'line'; line: ThreadLine }
  /** a running turn kept a ship: it can now be rewound to */
  | { type: 'turn-kept'; turnId: string; kept: readonly string[] }
  /** a turn's ship did not pass its gate (or a later one passed: null) */
  | { type: 'turn-gate'; turnId: string; gate: GateFail | null }
  /** the whole conversation changed under the reader (a transcript loaded, or events were lost): read the snapshot again */
  | { type: 'reset' };

export interface DiffFile { path: string; add: number; del: number; hunks: ReadonlyArray<readonly [header: string, lines: readonly string[]]> }
export interface SendMeta { governed: boolean; smart: boolean; model: string; assume: readonly string[]; /** files and folders attached to the message (Smart counts them) */ attachments?: readonly Attached[];
  /** the draft's readings (feedforward), committed to the session before the message is submitted; never waited on */ feedforward?: FeedforwardCommit }
/* ───────── the council: several models answer one message and one combines them ───────── */
/** a model of the council as the engine names it: its provider's slug and the model id (`model.options`) */
export interface CouncilSlot { provider: string; model: string }
/** who sits on a council: at least `MIN_COUNCIL` members (each answers once, without tools) and the combiner (the session's model by default; it keeps the tools) */
export interface CouncilChoice { members: readonly CouncilSlot[]; combiner: CouncilSlot }
export const MIN_COUNCIL = 2;
/** one member's answer: waiting until it comes, then its text, or the reason it failed */
export interface CouncilMember {
  slot: CouncilSlot; state: 'waiting' | 'answered' | 'failed'; text: string;
  /** a resumed turn: the answer was longer than the turn book keeps (ADR-0036), so the text ends early. The card says so */
  cut?: boolean | undefined;
  /** a member that failed: why, in the engine's words, when it said */
  reason?: string | undefined;
}
/** what a council turn shows: every member, the combiner, and how far it has got */
export interface CouncilTurn {
  members: readonly CouncilMember[]; combiner: CouncilSlot | null;
  /** the members answer first, then the combiner writes the answer */
  phase: 'members' | 'combining' | 'done';
  /** how many members have answered, of how many */
  done: number; total: number;
}
/** what the form needs before it opens: what is on offer, and where it starts */
export interface CouncilForm { options: readonly ModelChoice[]; choice: CouncilChoice; remembered: boolean }
export type CouncilSay = { ok: true } | { ok: false; reason: string };
export interface CouncilSource {
  /** whether a council may be asked of this session now, or why not (a governed session, a turn running) */
  can(uiId: string): CouncilSay;
  /** what the form starts from: the last council (read from the profile's configuration), else the best model of each provider */
  prepare(uiId: string): Promise<CouncilForm>;
  /** write the council's preset through the engine's own configuration command, then make the next message of this session a council's. Rejects with a sentence when the engine refuses */
  arm(uiId: string, choice: CouncilChoice): Promise<void>;
  /** the council the next message of this session goes to, if one is armed */
  armed(uiId: string): CouncilChoice | null;
  disarm(uiId: string): void;
  subscribe(fn: () => void): () => void;
}

/** a model the user can have answer the next messages: a tier of the ladder, or a model of another configured provider */
export interface ModelChoice {
  /** 'provider/model': what a pick is called to the engine's per-session switch */
  value: string; provider: string; model: string;
  /** the provider's plan or service, secondary text */
  providerName: string;
  /** the tier of the ladder (0 is the cheapest) and its tier name, when this model is one */
  tier?: number; tierName?: string;
}

/* ───────── the details panel ───────── */
export interface ContextUsage { total: number; parts: ReadonlyArray<readonly [label: string, tokens: number]> }
export type TodoState = 'done' | 'doing' | 'todo';
export type Todo = readonly [text: string, state: TodoState];
/** [path, added lines, removed lines] */
export type Change = readonly [path: string, add: number, del: number];
export interface Connector {
  name: string; tools: number; state: 'on' | 'off' | 'sign in';
  /** what to say instead of "N tools" when the count is unknown (a server only found in a project's Claude settings) */
  hint?: string;
}
export interface Environment { cwd: string; branch: string; sandbox: string; runtime: string; harness: string; gate: string }
/** whether governed mode can run, and the models it allows (ADR-0037): the plugin's list, read from `describe`, and the host's read of
 *  the saved ladder. Absent means nothing is known to stop it. */
export interface FrontierView {
  available: boolean;
  /** one plain sentence when it is not available: which model, and why */
  why: string;
  /** the allowed models as one sentence: "Claude Opus 5.5 or later, ..." */
  sentence: string;
  /** one per family, for a list: "Claude Opus 5.5" */
  allowed: readonly string[];
}
export interface GovernanceState {
  /** governed mode can only run on frontier models; set when it cannot run at all (no frontier model is set up) */
  frontier?: FrontierView;
  governed: boolean; smart: boolean; model: string; cap: string; spent: string;
  /** a council is answering this turn, of this many members: the model chip reads "Council of N" until the turn ends (the engine's own
   *  name for the turn, its preset, is not a model and is never shown) */
  council?: number | undefined;
  /** the model ladder: [model, when it is used] */
  ladder: ReadonlyArray<readonly [model: string, rule: string]>;
  /** the station the session is on */
  current: number;
  /** the mode can no longer change: the first message was sent (prompt caching) */
  locked?: boolean;
}
export interface LedgerStats { tokens: string; cost: string; trips: number; escalations: number }

/** the run the dock shows */
export interface RunSnapshot {
  title: string; model: string; step: number; escalated: number;
  /** seconds */
  elapsed: number;
  /** dollars */
  cost: number | null; cap: number | null;
  ladder: ReadonlyArray<readonly [model: string, rule: string]>; current: number;
  tokens: string; trips: number; governed: boolean; network: boolean; stopped: boolean;
}
/** the honest "unknown" or "not available" sentence of a details panel, by panel (the live provider's; additive) */
export type DetailsNotes = Partial<Record<'context' | 'tasks' | 'changes' | 'output' | 'governance' | 'connectors' | 'environment' | 'run', string>>;
/** what the followed session's panels can do, so a control that would pretend is disabled (the live provider's) */
export interface DetailsCan { compact: boolean; connectors: boolean; signIn: boolean }
/** one completion of a `@` mention */
export interface FileCompletion { text: string; display: string; meta: string }
export interface SlashCompletion { text: string; display: string; meta: string; kind: 'command' | 'skill' }
export interface SlashCompletions { items: readonly SlashCompletion[]; unavailable?: string }
export interface FileCompletions { items: readonly FileCompletion[]; /** why there are none, when the gateway cannot say */ unavailable?: string }
/** what the provider is, so the UI marks what is a preview and hides what this Hermes cannot do */
export type PreviewSource = 'bots' | 'schedules';
export interface ProviderInfo {
  /** true for the live provider; a mock provider never claims it */
  live: boolean;
  /** sources that are the mock's own data in a live build: the UI marks them as preview and keeps them out of live counts */
  preview: ReadonlySet<PreviewSource>;
  /** features this Hermes does not have, with the reason (`sessions.fork`, ...) */
  unavailable: Readonly<Record<string, string>>;
  /** what the approved boards draw and no build does yet, switched on. A control is built against this map and is not shown while
      its feature is absent (the calm rule: a thing shows only when it exists); a lab fixture switches one on so the board's own
      control is drawn and compared. No provider of the app sets it until the feature is real. Voice is not one of them (owner,
      26 November): its circle always shows, and works once a voice model is set up (`DataProvider.voice`) */
  later?: ReadonlySet<LaterFeature>;
}
/** `approval-rules`: "Allow all this turn", "Always allow". `usage`: buying more usage from a
    limit notice. `worktree`: a new worktree for a session. `turn-edit`, `turn-fork`: Edit from here and Fork on a finished turn.
    `queue`: a message queued or steered while a turn runs. `pull-request`: a session's pull request in its details (board S40).
    `pin`: pinning a session (the details pane's overflow). `approval-edit`: editing a request before approving it (the engine cannot
    take an edited request: docs/specs/approval-surfaces.md 7). `rules-settings`: Settings › Approvals, where a drafted exception is finished
    (step 7) */
/** `drafts`: boopis reading a draft as it is written (feedforward live, 0.2.0 D): the first run's Try it (boards O-P04*) and "Try reading
    drafts". (The boopis bot's part of the first run is a Source, `DataProvider.onboarding`.) */
export type LaterFeature = 'approval-rules' | 'approval-edit' | 'rules-settings' | 'usage' | 'worktree' | 'turn-edit' | 'turn-fork' | 'queue' | 'pull-request' | 'pin' | 'drafts';
export interface Schedule { id: string; bot: string; what: string; when: string; next: string; paused: boolean }

/* ───────── the composer's feedforward reading (docs/specs/feedforward.md, ADR-0064) ───────── */
/** one way to read a marked word: `value` is what travels, `label` what the menu and the row say */
export interface ReadingOption { value: string; label: string; desc: string; mono?: boolean }
/** a word of the draft the reader marked: where it starts in the text read (UTF-16 units, as a string counts), its exact words, the
    reader's kind (`ambiguous`, `missing`, `scope`; a mock's catalogue has its own), what the reading decides (`reading`, "Read as",
    "When done"), the question, the options best first, the guess (an option's value, or a typed one when `free`) */
export interface ReadMark {
  id: string; at: number; text: string; kind: string; reading: string; question: string;
  options: readonly ReadingOption[]; guess: string; free: boolean; confidence?: number;
}
/** something the reader would assume that has no word to sit on: it goes to the row only */
export interface ReadAssumption { id: string; text: string }
/** a reading the person already decided or dropped, sent back so the reader keeps its id and never asks again */
export interface PriorReading { id: string; text: string; kind: string; value?: string; source?: 'user'; dropped?: true }
export interface ReadRequest {
  /** the session the draft is typed in (the provider names it to the engine), none before its first message */ sessionId: string | null;
  draftId: string; rev: number; draft: string; cursor: number; prior: readonly PriorReading[];
  /** the model that will answer this message: its provider is the reader's (never another) */ answering: { provider: string; model: string };
  governed: boolean;
}
/** `skipped` says why nothing was read (no reader, a failure, a timeout, busy, too long, the budget): the composer shows nothing for it */
export interface ReadResult {
  rev: number; stale: boolean; marks: readonly ReadMark[]; assumptions: readonly ReadAssumption[];
  level: { value: number; why: string } | null; skipped?: string;
}
/** a reading that travels with the message: the person's pick (`user`) or the guess they left (`model`) */
export interface TravellingReading { id: string; text: string; kind: string; reading: string; value: string; label: string; source: 'user' | 'model' }
/** what the composer hands the send: the draft's readings, which the provider commits to the session before it submits */
export interface FeedforwardCommit { draftId: string; readings: readonly TravellingReading[]; assumptions: readonly ReadAssumption[] }
/** the mock's catalogue (the lab and the UI tests): its regular expressions stand in for a reader model */
export interface DecisionOption { value: string; label: string; desc: string; mono?: boolean; assume?: string; start?: string }
export interface DecisionKind {
  id: string;
  /** a regular expression source, matched case-insensitively and globally */
  pattern: string;
  title: string;
  /** null: the options come from the matched text (a path) */
  options: readonly DecisionOption[] | null;
  /** the first rule that matches the text picks the value; else `fallback` ('self' is the matched text) */
  guess: ReadonlyArray<readonly [pattern: string, value: string]>;
  fallback: string;
  /** stop after the first match in a text */
  single: boolean;
}

/* ───────── the store (ADR-0038, docs/STORE.md) ─────────
   Field for field the shapes of apps/shared/data/store.schema.json, which is the contract: the host's Rust types
   (src-tauri/src/store/types.rs) match it too, and a test (store-schema.test.ts) validates the fixture items against it.
   Keys are snake_case because they are the wire's. Every type is data a provider sends: nothing here is fabricated, and a
   member that is `null` is unknown or absent, never a default. */
/** what an item is; a plugin is a Claude Code plugin, a mod is a plugin with modules, an engine plugin is Python that runs in the engine */
export type StoreKind = 'skill' | 'connector' | 'plugin' | 'mod' | 'engine-plugin';
/** "Recommended by boopis", "Verified by its source", "Not reviewed" */
export type StoreTier = 'recommended' | 'verified' | 'not-reviewed';
/** a source's id: `boopis`, `engine-plugins`, `skills-hub`, `anthropic`, `mcp-registry`, `github`, `marketplace-url`, `local`, or `added-…` */
export type StoreSourceId = string;
/** pinned or refused: a branch, a tag and `latest` are not pins */
export interface StorePin { type: 'commit' | 'archive-sha256' | 'tree-sha256' | 'oci-digest' | 'version'; value: string; repo?: string }
/** `declared` is the publisher's word and enforced by nothing; `verified` was checked by boopis; `unknown` is shown as not known, never as none */
export interface StoreHosts { basis: 'declared' | 'verified' | 'loopback' | 'unknown'; hosts: readonly string[] }
/** a key an item needs; the value is never in a store shape (it goes to the keychain) */
export interface StoreSecret { id: string; title: string; env?: string; host?: string; optional: boolean }
export interface StoreComponentCounts { known: boolean; skills: number; commands: number; agents: number; hooks: number; mcp_servers: number; modules: number; scripts: number; python: number }
export interface StoreRemoved { reason: string; by: 'boopis' | 'source' | 'registry' | 'engine'; date?: string }
export type StoreScanVerdict = 'safe' | 'caution' | 'dangerous' | 'not-scanned';
export interface StoreScanFinding { level: 'info' | 'caution' | 'dangerous'; text: string; path?: string }
export interface StoreScan { verdict: StoreScanVerdict; scanner: string; findings: readonly StoreScanFinding[] }
export interface Provenance {
  source: StoreSourceId; publisher: string;
  namespace_proof: 'github' | 'dns' | 'http' | 'curated' | 'registry' | 'none';
  pinned: StorePin | null; tree_sha256: string | null; scan: StoreScan;
  source_url: string; fetched_at: string; last_updated?: string;
  /** the source's own word for the item ("official", "verified", "community", "trusted") */
  source_tier?: string;
}
/** one catalogue entry; an item whose `pinned` is null is listed and cannot be installed */
export interface StoreItem {
  /** `source:name` */
  id: string; kind: StoreKind; title: string; publisher: string; summary: string;
  license: string; homepage: string | null; version: string | null; pinned: StorePin | null;
  components: StoreComponentCounts; hosts: StoreHosts; secrets: readonly StoreSecret[];
  tier: StoreTier; source: StoreSourceId;
  /** the date it was checked against its publisher's own sources; null: nobody did */
  verified: string | null;
  removed: StoreRemoved | null;
  tags?: readonly string[];
  provenance: Provenance;
}
export type StoreSourceFetch = 'compiled-in' | 'engine-gateway' | 'git-marketplace' | 'git-repo' | 'http-json' | 'registry-api' | 'github-api' | 'local';
/** a place items come from; the last seven members are the host's state and are absent in the data file */
export interface StoreSource {
  id: StoreSourceId; label: string; description?: string; kinds: readonly StoreKind[]; fetch: StoreSourceFetch;
  default_tier: StoreTier; default_on: boolean; user_added: boolean;
  /** items come from the engine's own store: their own text may name the engine and is marked `data-store-item`; the label never does */
  engine_origin: boolean;
  url?: string; path?: string; terms?: 'own' | 'checked' | 'unverified' | 'not-applicable'; note?: string;
  enabled?: boolean; refreshed_at?: string | null; items?: number | null; error?: string | null;
  /** reading the sources again reads this one (false: boopis's own built-in list, GitHub, and the places that hold nothing until you add one) */
  refreshable?: boolean;
  /** due a read: on, refreshable, and never read, failed last time, or older than its period; the store reads these when it opens */
  stale?: boolean;
}
/** which layer installs it: the host's connector engine, boopis's plugin (Claude plugins and mods) or the engine's own manager */
export type StoreLayer = 'connector' | 'plugin' | 'engine';
export type StoreComponentKind = 'skill' | 'command' | 'agent' | 'hook' | 'mcp-server' | 'module' | 'script' | 'python-plugin' | 'theme' | 'other';
export interface StoreComponent { type: StoreComponentKind; name: string; detail?: string }
/** code that runs on the user's machine once installed and active, and where */
export interface StoreCodeRun {
  what: 'hook' | 'mcp-command' | 'package-start' | 'script' | 'module' | 'python'; command: string;
  where: 'sandbox' | 'outside-sandbox' | 'engine-process'; sha256?: string; detail?: string;
}
export interface StoreFileWrite { path: string; purpose: string; bytes?: number }
/** `bot` is the install scope; `bot-project` adds the user's trust for one project. "Bot", never "profile", in words. */
export interface StoreScope { level: 'bot' | 'bot-project'; bot: string; project?: string }
/** `runs_code` items need the hold to approve */
export interface StoreConsent { id: string; text: string; runs_code: boolean }
export interface StoreWarning { code: string; level: 'info' | 'caution' | 'strong'; text: string }
export interface StoreGoverned { allowed: boolean; switch_blocks: boolean; text: string }
export interface StoreCost { tools: number | null; context_tokens: number | null }
/** what an install would do, exactly: the review card's data; `plan_hash` is what the install names */
export interface InstallPlan {
  item_id: string; kind: StoreKind; title: string; source: StoreSourceId; publisher: string;
  version: string | null; pinned: StorePin; tree_sha256: string | null; stage_id?: string; layer: StoreLayer;
  components: readonly StoreComponent[]; code_runs: readonly StoreCodeRun[]; hosts: StoreHosts; secrets: readonly StoreSecret[];
  files_written: readonly StoreFileWrite[]; scope: StoreScope; consent: readonly StoreConsent[]; warnings: readonly StoreWarning[];
  governed: StoreGoverned; cost: StoreCost; tier: StoreTier; scan: StoreScan;
  /** sessions with a turn running now, which keep what they started with; null: not known. Not part of the hash. */
  sessions_open: number | null;
  plan_hash: string;
}
/** what boopis's plugin returns from `plugin.boopis.store.prepare`: its half of a plan (the host merges it and hashes the merge) */
export interface PluginPlan {
  kind: 'skill' | 'plugin' | 'mod' | 'engine-plugin'; slug: string; tree_sha256: string | null;
  components: readonly StoreComponent[]; code_runs: readonly StoreCodeRun[]; hosts: StoreHosts; secrets: readonly StoreSecret[];
  files_written: readonly StoreFileWrite[]; consent: readonly StoreConsent[]; warnings: readonly StoreWarning[];
  governed: StoreGoverned; cost: StoreCost; scan: StoreScan; plugin_hash: string;
}
export interface StoreInstallStep { name: string; ok: boolean; note?: string }
/** the version kept one step back, and a version in an update's diff */
export interface StorePrevious { version: string | null; pinned: StorePin; tree_sha256?: string | null }
/** what an install, update or rollback did; also a row of the installed list */
export interface InstallReceipt {
  item_id: string; kind: StoreKind; title?: string; source: StoreSourceId; layer: StoreLayer;
  version: string | null; pinned: StorePin; plan_hash: string; tree_sha256: string | null; installed_at: string;
  scope: StoreScope; files: readonly string[]; enabled: boolean;
  /** an install never changes a running session */
  effective: 'next-session';
  trusted_projects?: readonly string[]; previous: StorePrevious | null; kill_listed?: StoreRemoved;
  restart_needed?: boolean; steps: readonly StoreInstallStep[]; notes: readonly string[];
}
export interface StoreChange {
  change: 'added' | 'removed' | 'changed';
  type: StoreComponentKind | 'host' | 'secret' | 'license'; name: string; detail?: string;
}
/** what changes if an installed item moves to the catalogue's pin; `widened` (new code, hosts or secrets) needs the whole review again */
export interface UpdateDiff {
  item_id: string; status: 'available' | 'up-to-date' | 'removed' | 'unpinned' | 'source-unreachable';
  from: StorePrevious; to: StorePrevious | null; changes: readonly StoreChange[];
  new_hosts: readonly string[]; new_secrets: readonly StoreSecret[]; new_code: readonly StoreCodeRun[]; widened: boolean;
  tier_changed: { from: StoreTier; to: StoreTier } | null; removed: StoreRemoved | null; to_plan_hash: string | null;
}
/** what browse and search narrow by; sources the user switched off are never searched */
export interface StoreFilter { kind?: StoreKind; tier?: StoreTier; source?: StoreSourceId; installed?: boolean; hide_unpinned?: boolean }
/** a page of the catalogue from the local cache; `recommended` is the front page, on the first page of an unfiltered browse */
export interface StoreBrowse {
  items: readonly StoreItem[]; total: number; next_cursor: string | null; recommended?: readonly StoreItem[];
  /** the oldest refresh among the searched sources; null: never */
  refreshed_at: string | null; stale: boolean; offline: boolean;
}
export interface StoreDetail { item: StoreItem; installed: InstallReceipt | null; update: UpdateDiff | null; governed: StoreGoverned; cost: StoreCost }
/** what staging left: fetched, verified against the pin, unpacked within the caps, hashed; nothing has run */
export interface StageResult { stage_id: string; item_id: string; pinned: StorePin; tree_sha256: string | null; files: number; bytes: number; scan: StoreScan; expires_at: string }
export interface InstallRequest { stage_id: string; plan_hash: string; secrets?: Readonly<Record<string, string>>; restart?: 'now' | 'when-idle' }
export interface UninstallResult { item_id: string; removed: readonly string[]; kept_secrets: readonly string[]; notes: readonly string[] }
/** a project's switch "no engine plugins and no plugin hooks"; on by default for a governed project */
export interface ProjectPolicy { project: string; governed: boolean; explicit: boolean | null; effective: boolean }
/** a rejection of a store call: the stable code (`hx.store.*`, `hx.connectors.*`) and a sentence the UI shows */
export interface StoreError { code: string; message: string }

/* ───────── the engine's kanban boards, read only (a group's board view) ───────── */
export interface KanbanBoardInfo { slug: string; name: string; archived: boolean; counts: Readonly<Record<string, number>> }
/** one task of a board: `status` is its column (`triage`, `todo`, `scheduled`, `ready`, `running`, `blocked`, `review`, `done`, or one the engine adds); times are Unix seconds, null when the engine has none */
export interface KanbanTask {
  id: string; title: string; status: string;
  /** the profile it is assigned to, null when nobody is */
  assignee: string | null;
  priority: number;
  createdAt: number | null; startedAt: number | null; completedAt: number | null;
  /** why it stopped, in the engine's words, when it says */
  problem: string | null;
}
export interface KanbanView { board: KanbanBoardInfo; tasks: readonly KanbanTask[] }

/* ───────── what the host holds for the owner (6e): a team change a bot proposed, a step a rule paused ───────── */
/** one action of a team plan as the host shows it (`team_plan_get`): its mark (+ added, ~ changed, - removed), what it is about, what changes */
export interface PlanAction {
  mark: string; target: string; what: string;
  /** its place in the plan (`a0`, `a1`, ...): what the progress events name it by */ id?: string;
  /** what kind of change: `create_bot`, `update_bot`, `add_connector`, ... */ kind?: string;
  /** the bot it is about, when it is about one (a planned bot's name, never "new" while it is there) */ name?: string;
  /** the bot's look as it will be made: the plan's own, or the one the host rolled for it (never absent for a bot made new) */ look?: PlanLook;
  /** where the apply is: `pending` (waiting), `making`, `made`, `failed` or `skipped` (what it needed failed); none before an apply */ state?: ActionState;
  /** why it failed or was skipped, in plain words */ reason?: string;
}
/** a bot's look: a shape of the picker's fifteen and a colour of its twelve (`#rrggbb`) */
export interface PlanLook { shape: string; color: string }
export type ActionState = 'pending' | 'making' | 'made' | 'failed' | 'skipped';
/** `applying` is the moment between the owner's hold and the report: the actions are being done (the host's `plan-progress-event` says each) */
export type PlanState = 'proposed' | 'applying' | 'applied' | 'rejected' | 'expired' | 'failed';
/** what an apply did, action by action, and one plain line of it */
export interface PlanResult {
  summary: string; made: number; failed: number; skipped: number; warnings: readonly string[];
  done: ReadonlyArray<{ id: string; name?: string; kind: string; state: 'made' | 'failed' | 'skipped'; target: string; reason?: string; tookMs: number }>;
}
/** one action of an apply changed state (the host's `plan-progress-event`) */
export interface PlanProgress { hash: string; id: string; index: number; target: string; name?: string; state: ActionState; reason?: string }
/** a failed plan was tried again as another plan, which is the one to follow now (the host's `plan-successor-event`) */
export interface PlanSuccessor { hash: string; retryOf: string }
/** a change to the team a bot proposed (docs/specs/team-ops.md), held until the owner's hold applies it; never its fragment */
export interface TeamPlan {
  hash: string; title: string; reason: string; actions: readonly PlanAction[]; problems: readonly string[]; notes: readonly string[]; state: PlanState;
  /** an action of it cannot be undone (disbanding a room) */ permanent: boolean;
  /** the plan this one undoes, when it is a way back */ undoes: string | null;
  /** the owner's words when they asked for changes */ words: string | null;
  /** what applying it did, or why it failed, in the host's words */ report: string | null;
  /** who proposed it: the bot whose thread it stands in (the house bot, boopis, when the host does not say) */ bot: string;
  createdAt: string; expiresAt: string | null;
  /** what an apply did, action by action, once it has (applied or failed) */ result?: PlanResult;
  /** the failed plan this one tries again */ retryOf?: string | null;
  /** the plan that tried this failed one again: follow it */ successor?: string | null;
  /** a retry found nothing left to do: everything the failed plan was after is there now (the plan stays failed; say so) */ nothingLeft?: boolean;
  /** bots the plan names that are there already and keeps (or only updates): said as "already there", never drawn as new */ kept?: ReadonlyArray<{ name: string; look?: PlanLook }>;
}
export interface TeamPlansSource {
  /** every plan kept (newest first): the ones that wait, and the ones answered, for their receipts */
  list(): Promise<readonly TeamPlan[]>;
  /** the owner's hold: the checks run, then the actions; resolves with the plan as it is now (applied or failed), rejects with a sentence */
  apply(hash: string): Promise<TeamPlan>;
  /** no, with the words the bot reads ('' says nothing) */
  reject(hash: string, words: string): Promise<TeamPlan>;
  /** plan the way back from an applied plan: a new proposal, applied by the same hold */
  undo(hash: string): Promise<TeamPlan>;
  /** a plan was proposed or changed state (the host's `plans-changed-event`) */
  subscribe(fn: () => void): () => void;
  /** try a failed plan again for what is left: resolves with the plan that does it as it is when the work is over (applied or failed); `successor` of the
      old plan names it, and `progress` tells each action as it goes. Rejects with a plain sentence (only a failed plan can be tried again) */
  retry?(hash: string): Promise<TeamPlan>;
  /** each action of an apply as it goes (`plan-progress-event`); the plan itself is read again from `list` */
  progress?(fn: (e: PlanProgress) => void): () => void;
  /** a failed plan's retry became another plan (`plan-successor-event`) */
  successors?(fn: (e: PlanSuccessor) => void): () => void;
}
/** a step of a scheduled run a rule refused while the owner was away (docs/specs/rules-engine.md 8.3): never its arguments */
export interface ParkedStep {
  id: string; /** the bot whose run it was */ bot: string; /** the rule that paused it, by its words */ rule: string; /** the tool, in the host's safe words ("Run a command · git push") */ tool: string;
  at: string; expiresAt: string | null; /** what the host can do with it: once, always, deny */ choices: readonly string[];
}
export type ParkedChoice = 'once' | 'always' | 'deny';
export interface ParkedSource {
  list(): Promise<readonly ParkedStep[]>;
  /** deny drops it; once runs it again with a grant for exactly that step; always does the same and keeps a draft exception for Settings */
  answer(id: string, choice: ParkedChoice): Promise<{ state: 'denied' | 'rerun'; draftId: string | null }>;
  /** a step was parked or answered (the host's notification of `rule.refused`) */
  subscribe(fn: () => void): () => void;
}
