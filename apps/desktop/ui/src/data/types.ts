import type { Unsaved } from './ship-words';
import type { ThreadLine } from './session-s0';
import type { AskMessage } from './ask';
import type { FeedforwardCommit } from './feedforward-types';
export interface User { name: string; initials: string }
export const BOOPIS_ID = 'boopis';

export type BotState = 'idle' | 'listening' | 'thinking' | 'working' | 'compute' | 'speaking' | 'needs' | 'done' | 'happy' | 'sleeping' | 'error';
export type Governance = 'governed' | 'ungoverned';
export interface BotConfig {
  instructions: string;
  gov: Governance;
  model: string;
  cap: string;
  cron: string;
  channels: Readonly<Record<string, boolean>>;
  approvals: Readonly<Record<string, ApprovalTier>>;
  workspace: 'worktree' | 'sandbox';
}
export type ApprovalTier = 'allow' | 'ask' | 'block';
export const APPROVAL_TIERS: readonly ApprovalTier[] = ['allow', 'ask', 'block'];
export interface Bot {
  id: string; name: string; role: string;
  shape: string; color: string;
  state: BotState | string;
  attention: string | null;
  paused: boolean;
  activity: string;
  spent: string;
  last: { t: string; text: string } | null;
  ideas: readonly string[];
  cfg: BotConfig;
  info?: BotInfo;
  madeOutside?: true; unfinished?: true;
}
export interface BotJob {
  id: string; name: string;
  schedule: string;
  prompt: string;
  enabled: boolean;
  next: string;
  last: string | null;
  deliver: string;
}
export interface BotSession { id: string; title: string; when: string; messages: number | null; source: string }
export interface BotCapability { name: string; label: string; enabled: boolean }
export interface BotWorker { title: string }
export interface BotInfo {
  profile: string; path: string;
  model: string | null; provider: string | null;
  skills: readonly BotCapability[] | null;
  toolsets: readonly BotCapability[] | null;
  mcpServers: readonly BotCapability[] | null;
  jobs: readonly BotJob[] | null;
  sessions: readonly BotSession[] | null;
  soul: string | null;
  running: boolean | null;
  worker?: BotWorker | null;
  project?: string | null;
  notes: Readonly<Partial<Record<'detail' | 'jobs' | 'sessions' | 'store' | 'setup' | 'project', string>>>;
}
export interface ArchivedBot { id: string; name: string; was: string; at: string; when: string; look?: { shape: string; color: string } | undefined }
export interface BotDraft { name: string; role: string; shape: string; color: string }
export interface BotSuggestion { name: string; desc: string; shape: string; color: string }
export interface Choice { id: string; name: string; hint?: string; tiers?: readonly ApprovalTier[] }
export interface BotCatalog {
  models: readonly string[];
  channels: readonly Choice[];
  approvals: readonly Choice[];
  suggestions: readonly BotSuggestion[];
  reserved?: readonly string[];
}

export interface ApprovalData {
  id?: string; title: string; quote?: string; item?: readonly string[]; meta?: string; from?: string;
  actions?: readonly string[];
  rule?: string;
  scope?: string;
}
export interface TextMessage { kind: 'text'; id: string; who: string; t: string; text: string; via?: 'bots' | 'dock' }
export interface ApprovalMessage {
  kind: 'approval'; id: string; who: string; t: string; data: ApprovalData; resolved?: 'approved' | 'denied'; resolvedAt?: string;
  how?: 'once' | 'turn' | 'always' | 'edited';
  drafted?: boolean;
}
export interface NoteMessage { kind: 'note'; id: string; who: 'app'; t: string; text: string; again?: string }
export interface ToolMessage {
  kind: 'tool'; id: string; who: string; t: string; tool: string; target: string;
  shell?: boolean;
  steps?: readonly { text: string; state: 'done' | 'now' | 'todo' | 'failed'; time?: string }[];
  state?: 'running' | 'done' | 'failed' | 'refused';
  why?: string;
  call?: string;
}
export interface FileMessage { kind: 'file'; id: string; who: string; t: string; name: string; meta: string }
export type ThreadMessage = TextMessage | ApprovalMessage | NoteMessage | ToolMessage | FileMessage | AskMessage;

export interface GroupMember { id: string; profile: string; handle: string; name: string }
export interface Group {
  id: string; name: string;
  members: readonly GroupMember[];
  working: readonly string[];
  lead?: string;

  activity?: readonly MemberActivity[];

  busy: boolean;
  queued: readonly GroupQueued[];
  spent?: string | null;
}
export interface GroupQueued { id: string; text: string; t: string }
export interface MemberActivity { member: string; status: 'queued' | 'running' | 'stopping'; round: number | null; startedAt: number | null; tool: string | null }
export interface ArchivedGroup { id: string; name: string; members: readonly GroupMember[] }
export interface GroupText { kind: 'text'; id: string; who: string; t: string; text: string; round?: number | null; to?: readonly string[] }
export interface GroupNote { kind: 'note'; id: string; t: string; text: string; more?: string; about?: 'routine';
  handoff?: { from: string; to: readonly string[] } }
export type GroupMessage = GroupText | GroupNote;

export interface BlankData {
  question: string; short: string; options: readonly string[]; answer?: string | undefined; model?: string;
  rewrites?: Readonly<Record<string, { lead: string; tail: string }>>;
  id?: string;
  free?: readonly [lead: string, tail: string]; deadline?: string; at?: number; before?: readonly BlankData[];
  guess?: string;
}
export interface ApprovalWait { id: string; kind: 'approval'; bot: string; who: string; title: string; data: ApprovalData }
export interface BlankWait { id: string; kind: 'blank'; bot?: undefined; who: string; title: string; data: BlankData }
export interface FormWait { id: string; kind: 'form'; bot?: undefined; who: string; title: string; data: FormSpec }
export type Wait = ApprovalWait | BlankWait | FormWait;
export type WaitOutcome = 'approved' | 'denied' | string;

export type FormKind = 'credential' | 'question' | 'approval' | 'permission' | 'signin' | 'setup' | 'connector' | 'choice' | 'plan' | 'feedback' | 'theme' | 'endpoint';
export type PickerKind = 'folder' | 'file' | 'model' | 'repo' | 'host' | 'teammate' | 'branch';
export type Origin =
  | { kind: 'teammate'; ids?: readonly string[]; id?: string; via?: string | null }
  | { kind: 'agent'; model: string }
  | { kind: 'plugin' | 'hermes' | 'host' }
  | { kind: 'mcp'; server?: string; trust?: string }
  | { kind: 'mod'; plugin: string };
export interface FieldSchema {
  type?: 'string' | 'number' | 'integer' | 'boolean';
  title?: string; description?: string; default?: unknown; format?: string; placeholder?: string;
  enum?: readonly unknown[]; enumNames?: readonly string[];
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number; pattern?: string;
  'x-secret'?: boolean; 'x-secret-ref'?: string; 'x-multi'?: boolean; 'x-other'?: boolean; 'x-multiline'?: boolean; 'x-mono'?: boolean; 'x-error'?: string; 'x-order'?: number;
  'x-preview'?: ReadonlyArray<{ code?: string; text?: string; note?: string } | null>;
  'x-picker'?: PickerKind; 'x-upload'?: boolean;
  'x-signin'?: { provider?: string; flow?: 'browser' | 'device' | 'cli'; host?: string; server?: string; command?: string; args?: readonly string[] };
}
export interface FormSchema { type?: 'object'; properties?: Readonly<Record<string, FieldSchema>>; required?: readonly string[] }
export interface FormSpec {
  id: string; kind: FormKind; title: string; schema: FormSchema;
  why?: string; effect?: string;
  origin?: Origin;
  submit?: { label?: string; hold?: boolean };
  cancel?: { label?: string } | false;
  defer?: boolean;
  resolved?: FormStatus;
  expiresAt?: number; expires?: string;
  diff?: string; file?: string; code?: string; about?: import('./worker').FormAbout; ended?: import('./worker').AskEnded; plan?: readonly string[]; contents?: ReadonlyArray<readonly [string, string?]>; pinned?: string; review?: import('./form-review').FormReview;
  provider?: string; name?: string; scope?: string; receipt?: string;
  swatches?: ReadonlyArray<readonly [label: string, hex: string]>; preview?: boolean;
  cancelledText?: string; deferredText?: string;
  busyText?: string;
}
export interface FormOutcome { values: Readonly<Record<string, unknown>>; secrets: Readonly<Record<string, string>> }
export type FormStatus = 'submitted' | 'cancelled' | 'expired';
export interface FormCan { signin: boolean; upload: boolean; folder: boolean }
export interface PickerItem { value: string; label: string; desc?: string }

export interface ModTree { type: string; props: Readonly<Record<string, unknown>>; children: readonly unknown[] }
export type ModDrawing = { kind: 'tree'; tree: ModTree } | { kind: 'default' } | { kind: 'skipped'; reason: string };
export interface ModPane {
  id: string; plugin: string; title: string; focus: boolean; closeOnEscape: boolean;
  opens: number;
  drawing: ModDrawing | null;
}
export interface ModBand { plugin: string | null; drawing: ModDrawing }
export interface ModStatus { plugin: string; text: string }
export interface ModLogLine { id: number; plugin: string; level: 'info' | 'warn'; text: string; at: number }
export interface ModPlaced { id: string; plugin: string | null; tree: ModTree; at: number }
export interface ModTheme { plugin: string; colors: Readonly<Record<string, string>>; label: string | null }
export interface ModSession {
  active: boolean;
  plugins: readonly string[];
  stopped: string;
  panes: readonly ModPane[];
  band: ModBand | null;
  status: readonly ModStatus[];
  log: readonly ModLogLine[];
  placed: readonly ModPlaced[];
  theme: ModTheme | null;
}
export type ModsEvent =
  | { type: 'notice'; sessionId: string; plugin: string; text: string; timeoutMs: number }
  | { type: 'notify'; sessionId: string; plugin: string; title: string; text: string };

export interface SessionSummary {
  id: string; project: string; title: string; when: string; running?: boolean;
  branch?: string;
  model?: string;
  needs?: 'approval' | 'question';
  pinned?: boolean;
  pullRequest?: string;
  draft?: boolean;
}
export interface LimitNotice { id: string; title: string; detail: string }
export interface Step { title: string; mono?: boolean; meta?: readonly string[]; time: string; kind?: 'step' | 'fail' | 'escalate' | 'refused'; why?: string; word?: string }
export interface GateFail { checks: readonly string[]; output: readonly string[]; files: readonly string[]; note: string }
export interface Ship { title: string; quote: string; passed: number; rolledBack: number; files: number; add: number; del: number; branch: string }
export interface Attached { name: string; kind: 'file' | 'image' | 'folder'; path?: string; bytes?: number }
export type ChildStatus = 'queued' | 'running' | 'done' | 'failed' | 'stopped';
export interface ChildTask {
  id: string;
  subagentId: string;
  childSession: string;
  index: number;
  goal: string;
  model: string;
  status: ChildStatus;
  startedAt: number | null;
  seconds: number | null;
  tools: number; outcome?: import('./worker').WorkerOutcome; stop?: import('./worker').StopState;
  now: string;
  summary: string;
  cut?: boolean | undefined;
}
export interface UserTurn { id: string; role: 'user'; at: string; text: string; attachments?: readonly Attached[] }
export interface AgentTurn {
  id: string; role: 'assistant';
  model: string;
  ungoverned?: boolean | undefined;
  time: string; cost: string;
  stepCount: number; steps: readonly Step[];
  paragraphs: readonly string[]; bullets: readonly string[];
  blank?: BlankData | undefined; ship?: Ship | undefined;
  forms?: readonly FormSpec[] | undefined;
  children?: readonly ChildTask[] | undefined;
  why?: string | undefined;
  status: 'done' | 'running' | 'stopped'; failed?: boolean | undefined; refused?: string | undefined;
  council?: CouncilTurn | undefined;
  startedAt?: number | undefined;
  kept?: readonly string[] | undefined;
  unsaved?: Unsaved | undefined;
  gate?: GateFail | undefined;
  engineTurn?: string | undefined;
  retrying?: boolean | undefined;
}
export type Turn = UserTurn | AgentTurn;
export interface Conversation {
  turns: readonly Turn[];
  lines?: readonly ThreadLine[] | undefined;
}
export type ConversationEvent =
  | { type: 'turn-added'; turn: Turn }
  | { type: 'step-added'; turnId: string; step: Step }
  | { type: 'step-settled'; turnId: string; at: number; step: Step }
  | { type: 'turn-finished'; turnId: string; time: string; cost: string; stepCount: number; paragraphs: readonly string[]; stopped: boolean; failed?: boolean | undefined; refused?: string | undefined;
      model?: string | undefined; why?: string | undefined }
  | { type: 'turn-model'; turnId: string; model: string }
  | { type: 'blank-answered'; turnId: string; answer: string }
  | { type: 'council'; turnId: string; council: CouncilTurn }
  | { type: 'blank-opened'; turnId: string; blank: BlankData }
  | { type: 'form-opened'; turnId: string; form: FormSpec }
  | { type: 'form-resolved'; turnId: string; formId: string; status: FormStatus; receipt?: string; stopped?: boolean }
  | { type: 'child-updated'; turnId: string; child: ChildTask }
  | { type: 'turn-retrying'; turnId: string; on: boolean }
  | { type: 'turn-text'; turnId: string; paragraphs: readonly string[] }
  | { type: 'line'; line: ThreadLine }
  | { type: 'turn-kept'; turnId: string; kept: readonly string[] }
  | { type: 'turn-unsaved'; turnId: string; unsaved: Unsaved }
  | { type: 'turn-gate'; turnId: string; gate: GateFail | null }
  | { type: 'reset' };

export interface DiffFile { path: string; add: number; del: number; hunks: ReadonlyArray<readonly [header: string, lines: readonly string[]]> }
export interface SendMeta { governed: boolean; smart: boolean; model: string; assume: readonly string[]; attachments?: readonly Attached[]; feedforward?: FeedforwardCommit }
export interface CouncilSlot { provider: string; model: string }
export interface CouncilChoice { members: readonly CouncilSlot[]; combiner: CouncilSlot }
export const MIN_COUNCIL = 2;
export interface CouncilMember {
  slot: CouncilSlot; state: 'waiting' | 'answered' | 'failed'; text: string;
  cut?: boolean | undefined;
  reason?: string | undefined;
}
export interface CouncilTurn {
  members: readonly CouncilMember[]; combiner: CouncilSlot | null;
  phase: 'members' | 'combining' | 'done';
  done: number; total: number;
}
export interface CouncilForm { options: readonly ModelChoice[]; choice: CouncilChoice; remembered: boolean }
export type CouncilSay = { ok: true } | { ok: false; reason: string };
export interface CouncilSource {
  can(uiId: string): CouncilSay;
  prepare(uiId: string): Promise<CouncilForm>;
  arm(uiId: string, choice: CouncilChoice): Promise<void>;
  armed(uiId: string): CouncilChoice | null;
  disarm(uiId: string): void;
  subscribe(fn: () => void): () => void;
}

export interface ModelChoice {
  value: string; provider: string; model: string;
  providerName: string;
  tier?: number; tierName?: string;
}

export interface ContextUsage { total: number; parts: ReadonlyArray<readonly [label: string, tokens: number]> }
export type TodoState = 'done' | 'doing' | 'todo';
export type Todo = readonly [text: string, state: TodoState];
export type Change = readonly [path: string, add: number, del: number];
export interface Connector {
  name: string; tools: number; state: 'on' | 'off' | 'sign in';
  hint?: string;
}
export interface Environment { cwd: string; branch: string; sandbox: string; runtime: string; harness: string; gate: string }
export interface FrontierView {
  available: boolean;
  why: string;
  sentence: string;
  allowed: readonly string[];
}
export interface GovernanceState {
  frontier?: FrontierView;
  governed: boolean; smart: boolean; model: string; cap: string; spent: string;
  council?: number | undefined;
  ladder: ReadonlyArray<readonly [model: string, rule: string]>;
  current: number;
  locked?: boolean;
}
export interface LedgerStats { tokens: string; cost: string; trips: number; escalations: number }

export interface RunSnapshot {
  title: string; model: string; step: number; escalated: number;
  elapsed: number;
  cost: number | null; cap: number | null;
  ladder: ReadonlyArray<readonly [model: string, rule: string]>; current: number;
  tokens: string; trips: number; governed: boolean; network: boolean; stopped: boolean;
}
export type DetailsNotes = Partial<Record<'context' | 'tasks' | 'changes' | 'output' | 'governance' | 'connectors' | 'environment' | 'run', string>>;
export interface DetailsCan { compact: boolean; connectors: boolean; signIn: boolean }
export interface FileCompletion { text: string; display: string; meta: string }
export interface SlashCompletion { text: string; display: string; meta: string; kind: 'command' | 'skill' }
export interface SlashCompletions { items: readonly SlashCompletion[]; unavailable?: string }
export interface FileCompletions { items: readonly FileCompletion[]; unavailable?: string }
export type PreviewSource = 'bots' | 'schedules';
export interface ProviderInfo {
  live: boolean; known?: Promise<void>;
  preview: ReadonlySet<PreviewSource>;
  unavailable: Readonly<Record<string, string>>;
  later?: ReadonlySet<LaterFeature>;
}
export type LaterFeature = 'approval-rules' | 'approval-edit' | 'rules-settings' | 'usage' | 'worktree' | 'turn-edit' | 'turn-fork' | 'queue' | 'pull-request' | 'pin' | 'drafts';
export interface Schedule { id: string; bot: string; what: string; when: string; next: string; paused: boolean }

export interface DecisionOption { value: string; label: string; desc: string; mono?: boolean; assume?: string; start?: string }
export interface DecisionKind {
  id: string;
  pattern: string;
  title: string;
  options: readonly DecisionOption[] | null;
  guess: ReadonlyArray<readonly [pattern: string, value: string]>;
  fallback: string;
  single: boolean;
}

export type StoreKind = 'skill' | 'connector' | 'plugin' | 'mod' | 'engine-plugin';
export type StoreTier = 'recommended' | 'verified' | 'not-reviewed';
export type StoreSourceId = string;
export interface StorePin { type: 'commit' | 'archive-sha256' | 'tree-sha256' | 'oci-digest' | 'version'; value: string; repo?: string }
export interface StoreHosts { basis: 'declared' | 'verified' | 'loopback' | 'unknown'; hosts: readonly string[] }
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
  source_tier?: string;
}
export interface StoreItem {
  id: string; kind: StoreKind; title: string; publisher: string; summary: string;
  license: string; homepage: string | null; version: string | null; pinned: StorePin | null;
  components: StoreComponentCounts; hosts: StoreHosts; secrets: readonly StoreSecret[];
  tier: StoreTier; source: StoreSourceId;
  verified: string | null;
  removed: StoreRemoved | null;
  tags?: readonly string[];
  provenance: Provenance;
}
export type StoreSourceFetch = 'compiled-in' | 'engine-gateway' | 'git-marketplace' | 'git-repo' | 'http-json' | 'registry-api' | 'github-api' | 'local';
export interface StoreSource {
  id: StoreSourceId; label: string; description?: string; kinds: readonly StoreKind[]; fetch: StoreSourceFetch;
  default_tier: StoreTier; default_on: boolean; user_added: boolean;
  engine_origin: boolean;
  url?: string; path?: string; terms?: 'own' | 'checked' | 'unverified' | 'not-applicable'; note?: string;
  enabled?: boolean; refreshed_at?: string | null; items?: number | null; error?: string | null;
  refreshable?: boolean;
  stale?: boolean;
}
export type StoreLayer = 'connector' | 'plugin' | 'engine';
export type StoreComponentKind = 'skill' | 'command' | 'agent' | 'hook' | 'mcp-server' | 'module' | 'script' | 'python-plugin' | 'theme' | 'other';
export interface StoreComponent { type: StoreComponentKind; name: string; detail?: string }
export interface StoreCodeRun {
  what: 'hook' | 'mcp-command' | 'package-start' | 'script' | 'module' | 'python'; command: string;
  where: 'sandbox' | 'outside-sandbox' | 'engine-process'; sha256?: string; detail?: string;
}
export interface StoreFileWrite { path: string; purpose: string; bytes?: number }
export interface StoreScope { level: 'bot' | 'bot-project'; bot: string; project?: string }
export interface StoreConsent { id: string; text: string; runs_code: boolean }
export interface StoreWarning { code: string; level: 'info' | 'caution' | 'strong'; text: string }
export interface StoreGoverned { allowed: boolean; switch_blocks: boolean; text: string }
export interface StoreCost { tools: number | null; context_tokens: number | null }
export interface InstallPlan {
  item_id: string; kind: StoreKind; title: string; source: StoreSourceId; publisher: string;
  version: string | null; pinned: StorePin; tree_sha256: string | null; stage_id?: string; layer: StoreLayer;
  components: readonly StoreComponent[]; code_runs: readonly StoreCodeRun[]; hosts: StoreHosts; secrets: readonly StoreSecret[];
  files_written: readonly StoreFileWrite[]; scope: StoreScope; consent: readonly StoreConsent[]; warnings: readonly StoreWarning[];
  governed: StoreGoverned; cost: StoreCost; tier: StoreTier; scan: StoreScan;
  sessions_open: number | null;
  plan_hash: string;
}
export interface PluginPlan {
  kind: 'skill' | 'plugin' | 'mod' | 'engine-plugin'; slug: string; tree_sha256: string | null;
  components: readonly StoreComponent[]; code_runs: readonly StoreCodeRun[]; hosts: StoreHosts; secrets: readonly StoreSecret[];
  files_written: readonly StoreFileWrite[]; consent: readonly StoreConsent[]; warnings: readonly StoreWarning[];
  governed: StoreGoverned; cost: StoreCost; scan: StoreScan; plugin_hash: string;
}
export interface StoreInstallStep { name: string; ok: boolean; note?: string }
export interface StorePrevious { version: string | null; pinned: StorePin; tree_sha256?: string | null }
export interface InstallReceipt {
  item_id: string; kind: StoreKind; title?: string; source: StoreSourceId; layer: StoreLayer;
  version: string | null; pinned: StorePin; plan_hash: string; tree_sha256: string | null; installed_at: string;
  scope: StoreScope; files: readonly string[]; enabled: boolean;
  effective: 'next-session';
  trusted_projects?: readonly string[]; previous: StorePrevious | null; kill_listed?: StoreRemoved;
  restart_needed?: boolean; steps: readonly StoreInstallStep[]; notes: readonly string[];
}
export interface StoreChange {
  change: 'added' | 'removed' | 'changed';
  type: StoreComponentKind | 'host' | 'secret' | 'license'; name: string; detail?: string;
}
export interface UpdateDiff {
  item_id: string; status: 'available' | 'up-to-date' | 'removed' | 'unpinned' | 'source-unreachable';
  from: StorePrevious; to: StorePrevious | null; changes: readonly StoreChange[];
  new_hosts: readonly string[]; new_secrets: readonly StoreSecret[]; new_code: readonly StoreCodeRun[]; widened: boolean;
  tier_changed: { from: StoreTier; to: StoreTier } | null; removed: StoreRemoved | null; to_plan_hash: string | null;
}
export interface StoreFilter { kind?: StoreKind; tier?: StoreTier; source?: StoreSourceId; installed?: boolean; hide_unpinned?: boolean }
export interface StoreBrowse {
  items: readonly StoreItem[]; total: number; next_cursor: string | null; recommended?: readonly StoreItem[];
  refreshed_at: string | null; stale: boolean; offline: boolean;
}
export interface StoreDetail { item: StoreItem; installed: InstallReceipt | null; update: UpdateDiff | null; governed: StoreGoverned; cost: StoreCost }
export interface StageResult { stage_id: string; item_id: string; pinned: StorePin; tree_sha256: string | null; files: number; bytes: number; scan: StoreScan; expires_at: string }
export interface InstallRequest { stage_id: string; plan_hash: string; secrets?: Readonly<Record<string, string>>; restart?: 'now' | 'when-idle' }
export interface UninstallResult { item_id: string; removed: readonly string[]; kept_secrets: readonly string[]; notes: readonly string[] }
export interface ProjectPolicy { project: string; governed: boolean; explicit: boolean | null; effective: boolean; unreadable?: boolean }
export interface StoreRepair { restored: readonly string[]; unknown: readonly string[] }
export interface StoreError { code: string; message: string }

export interface KanbanBoardInfo { slug: string; name: string; archived: boolean; counts: Readonly<Record<string, number>> }
export interface KanbanTask {
  id: string; title: string; status: string;
  assignee: string | null;
  priority: number;
  createdAt: number | null; startedAt: number | null; completedAt: number | null;
  problem: string | null;
}
export interface KanbanView { board: KanbanBoardInfo; tasks: readonly KanbanTask[] }

export interface PlanAction {
  mark: string; target: string; what: string;
  id?: string;
  kind?: string;
  name?: string;
  look?: PlanLook;
  state?: ActionState;
  reason?: string; code?: string;
}
export interface PlanLook { shape: string; color: string }
export type ActionState = 'pending' | 'making' | 'made' | 'failed' | 'skipped';
export type PlanState = 'proposed' | 'applying' | 'applied' | 'rejected' | 'expired' | 'failed';
export interface PlanResult {
  summary: string; made: number; failed: number; skipped: number; warnings: readonly string[];
  done: ReadonlyArray<{ id: string; name?: string; kind: string; state: 'made' | 'failed' | 'skipped'; target: string; reason?: string; code?: string; tookMs: number }>;
}
export interface PlanProgress { hash: string; id: string; index: number; target: string; name?: string; state: ActionState; reason?: string; code?: string }
export interface PlanSuccessor { hash: string; retryOf: string }
export interface TeamPlan {
  hash: string; title: string; reason: string; actions: readonly PlanAction[]; problems: readonly string[]; notes: readonly string[]; state: PlanState;
  permanent: boolean;
  undoes: string | null;
  words: string | null;
  report: string | null;
  bot: string;
  createdAt: string; expiresAt: string | null;
  result?: PlanResult;
  retryOf?: string | null;
  successor?: string | null;
  nothingLeft?: boolean;
  kept?: ReadonlyArray<{ name: string; look?: PlanLook }>;
}
export interface TeamPlansSource {
  list(): Promise<readonly TeamPlan[]>;
  apply(hash: string): Promise<TeamPlan>;
  reject(hash: string, words: string): Promise<TeamPlan>;
  undo(hash: string): Promise<TeamPlan>;
  subscribe(fn: () => void): () => void;
  retry?(hash: string): Promise<TeamPlan>;
  progress?(fn: (e: PlanProgress) => void): () => void;
  successors?(fn: (e: PlanSuccessor) => void): () => void;
}
export interface ParkedStep {
  id: string; bot: string; rule: string; tool: string;
  at: string; expiresAt: string | null; choices: readonly string[];
}
export type ParkedChoice = 'once' | 'always' | 'deny';
export interface ParkedSource {
  list(): Promise<readonly ParkedStep[]>;
  answer(id: string, choice: ParkedChoice): Promise<{ state: 'denied' | 'rerun'; draftId: string | null }>;
  subscribe(fn: () => void): () => void;
}
