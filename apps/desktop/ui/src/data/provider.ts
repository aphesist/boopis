import type { RulesSource, SpeechSource } from './settings-host';
import type { SessionControls } from './session-s0';
import type { ReadRequest, ReadResult } from './feedforward-types';
import type { AddConnector, ConnectorInstalled, PlacesSource, ScreenSource } from './places';
import type {
  ApprovalTier, ArchivedBot, Turn, Bot, LimitNotice, BotCatalog, BotDraft, BotConfig, BotInfo, Change, ConversationEvent, Conversation, Connector, ContextUsage, DiffFile, Environment, ArchivedGroup,
  Attached, KanbanBoardInfo, KanbanView, DetailsCan, DetailsNotes, FieldSchema, FileCompletions, SlashCompletions, FormCan, FormOutcome, ModSession, ModsEvent, PickerItem, PickerKind, GovernanceState, LedgerStats, ProviderInfo, RunSnapshot, Schedule, SendMeta, SessionSummary, ThreadMessage, Todo, User, Wait, WaitOutcome, ModelChoice, CouncilSource, Group, GroupMessage,
  InstallPlan, InstallReceipt, TeamPlansSource, ParkedSource, InstallRequest, ProjectPolicy, StageResult, StoreBrowse, StoreDetail, StoreFilter, StoreRepair, StoreScope, StoreSource, UninstallResult, UpdateDiff
} from './types';
export type Unsubscribe = () => void;
export type BotDecision = 'approved' | 'denied' | 'turn' | 'always';
export type ApprovalHow = 'once' | 'turn' | 'always' | 'edited';

export interface Watch<T> { get(): T; subscribe(fn: (value: T) => void): Unsubscribe }
export interface Feed<S, E> { snapshot(): S; subscribe(fn: (event: E) => void): Unsubscribe }

export interface SessionsSource {
  list: Watch<readonly SessionSummary[]>;
  archived: Watch<readonly SessionSummary[]>;
  draft(): string;
  conversation(sessionId: string): Feed<Conversation, ConversationEvent>;
  diff(sessionId: string, answers: { blank: string | null }): readonly DiffFile[];
  create(project: string | null): SessionSummary;
  rename(id: string, title: string): void;
  fork(id: string): SessionSummary | null;
  archive(id: string): void;
  restore(id: string): void;
  send(sessionId: string, text: string, meta: SendMeta): void;
  resend?(sessionId: string, turnId: string): boolean;
  stop(sessionId: string): void;
  answerBlank(sessionId: string, answer: string, blankId?: string): void; blankToAnswer?(sessionId: string): string | null;
  stopChild?(sessionId: string, childId: string): void;
  childTranscript?(sessionId: string, childId: string): Promise<readonly Turn[]>;
  openPullRequest(sessionId: string): void;
}

export interface DetailsSource {
  context: Watch<ContextUsage & { used: number }>;
  todos: Watch<readonly Todo[]>;
  changes: Watch<readonly Change[]>;
  output: Watch<readonly string[]>;
  connectors: Watch<readonly Connector[]>;
  environment: Watch<Environment>;
  governance: Watch<GovernanceState>;
  ledger: Watch<LedgerStats>;
  models: Watch<readonly string[]>;
  choices: Watch<readonly ModelChoice[]>;
  follow(sessionId: string): void;
  notes: Watch<DetailsNotes>;
  can: Watch<DetailsCan>;
  compactContext(): Promise<number>;
  setGovernance(patch: Partial<Pick<GovernanceState, 'governed' | 'smart' | 'model' | 'cap'>>): string | null;
  setConnector(name: string, on: boolean): void;
  signIn(name: string): Promise<void>;
}

export type BotsEvent =
  | { type: 'bot'; bot: Bot }
  | { type: 'bot-created'; bot: Bot }
  | { type: 'bot-archived'; id: string }
  | { type: 'message'; botId: string; message: ThreadMessage; streaming: boolean }
  | { type: 'message-text'; botId: string; messageId: string; text: string }
  | { type: 'message-end'; botId: string; messageId: string; text: string }
  | { type: 'message-replaced'; botId: string; message: ThreadMessage }
  | { type: 'message-resolved'; botId: string; messageId: string; resolved: 'approved' | 'denied'; resolvedAt: string; how?: ApprovalHow | undefined; drafted?: boolean | undefined }
  | { type: 'run'; botId: string; running: boolean }
  | { type: 'thread'; botId: string; messages: readonly ThreadMessage[] }
  | { type: 'spend'; botId: string; spent: string | null; cap: string | null };
export interface BotsSnapshot { bots: readonly Bot[]; threads: Readonly<Record<string, readonly ThreadMessage[]>> }
export interface RoutineDraft { name: string; prompt: string; schedule: string }
export interface BotPatch {
  role?: string;
  instructions?: string;
  model?: string;
  addRoutines?: readonly RoutineDraft[];
  removeRoutines?: readonly string[];
}
export interface PlannedWrite { file: string; diff: string }
export interface CreatePlan {
  profile: string;
  folder: string | null;
  model: string | null;
  notes: readonly string[];
}
export interface RemovalNote { folder: string; lines: readonly string[] }
export interface BotsAdmin {
  open(id: string): Promise<BotInfo>;
  planCreate(name: string): CreatePlan;
  create(draft: BotDraft & { instructions: string }, opts: { model: string | null }): Promise<Bot>;
  review(id: string, patch: BotPatch): readonly PlannedWrite[];
  save(id: string, patch: BotPatch, opts?: { confirmModel?: boolean }): Promise<void>;
  setRoutinePaused(id: string, jobId: string, paused: boolean): Promise<void>;
  setToolsets(id: string, on: readonly string[], off: readonly string[]): Promise<void>;
  setProject(id: string, folder: string | null): Promise<void>;
  saveOwn(id: string, patch: { cfg?: Partial<Pick<BotConfig, 'gov' | 'cap' | 'workspace'>> & { approvals?: Readonly<Record<string, ApprovalTier>> }; look?: { shape?: string; color?: string } }): Promise<void>;
  removal(id: string): Promise<RemovalNote>;
  archive(id: string): Promise<{ undo(): Promise<void> }>;
  remove(id: string, confirm: string): Promise<void>;
  models(): readonly string[];
  interview?(id: string, req: { step: 'next'; name: string; answers: ReadonlyArray<{ q: string; a: string }>; want: 'narrow' | 'style' } | { step: 'write'; name: string; answers: ReadonlyArray<{ q: string; a: string }> }): Promise<unknown>;
  note(): string | null;
}
export interface BotSessions {
  open(botId: string, sessionId: string): Promise<void>;
  fresh(botId: string): void;
  current(botId: string): string | null; latest?(botId: string): Promise<void>; older?(botId: string): Promise<boolean>;
}
export interface TurnLimit {
  turns: number | null;
  fallback: number;
}
export interface BotsSource extends Feed<BotsSnapshot, BotsEvent> {
  catalog(): BotCatalog;
  send(botId: string, text: string, via: 'bots' | 'dock'): void;
  stop(botId: string): boolean;
  workspace?(botId: string): string | null;
  decide(botId: string, messageId: string, decision: BotDecision): void;
  decideEdited?(botId: string, messageId: string, text: string): void;
  update(id: string, patch: { role?: string; cfg?: Partial<BotConfig>; look?: { shape?: string; color?: string } }): void;
  create(draft: BotDraft & { instructions: string }): Bot;
  archive(id: string): void;
  discard?(id: string): Promise<void>;
  archived: Watch<readonly ArchivedBot[]>;
  restore(id: string): Promise<void>;
  runLimit(id: string): Promise<TurnLimit>;
  setRunLimit(id: string, turns: number | null): Promise<TurnLimit>;
  admin?: BotsAdmin;
  sessions?: BotSessions;
}

export type GroupsEvent =
  | { type: 'group'; group: Group }
  | { type: 'group-created'; group: Group }
  | { type: 'group-archived'; id: string }
  | { type: 'message'; groupId: string; message: GroupMessage }
  | { type: 'thread'; groupId: string; messages: readonly GroupMessage[] };
export interface GroupsSnapshot { groups: readonly Group[]; threads: Readonly<Record<string, readonly GroupMessage[]>> }
export interface RoundLimit {
  rounds: number | null;
  fallback: number;
}

export interface GroupsSource extends Feed<GroupsSnapshot, GroupsEvent> {
  nature: string;
  limits: { min: number; max: number };
  note(): string | null;
  open(groupId: string): Promise<void>;
  send(groupId: string, text: string, how?: 'when-done' | 'now'): Promise<'sent' | 'queued'>;
  unqueue(groupId: string, queuedId: string): string | null;
  sendNow(groupId: string, queuedId: string): Promise<void>;
  stop(groupId: string): boolean;
  continueTalk(groupId: string, more: string): Promise<void>;
  create(draft: { name: string; bots: readonly string[] }): Promise<Group>;
  rename(id: string, name: string): Promise<void>;
  roundLimit(id: string): Promise<RoundLimit>;
  setRoundLimit(id: string, rounds: number | null): Promise<RoundLimit>;
  setMembers(id: string, bots: readonly string[]): Promise<Group>;
  archive(id: string): Promise<{ undo(): Promise<void> }>;
  archived: Watch<readonly ArchivedGroup[]>;
  restore(id: string): Promise<void>;
}

export type WaitsEvent = { type: 'added'; wait: Wait } | { type: 'resolved'; id: string; outcome: WaitOutcome };
export interface WaitsSource extends Feed<readonly Wait[], WaitsEvent> {
  resolve(id: string, outcome: WaitOutcome): void;
}

export interface FormsSource {
  submit(formId: string, outcome: FormOutcome): Promise<void>;
  cancel(formId: string, note?: string): Promise<void>;
  signin(formId: string, field: string): Promise<void>;
  login?: (s: NonNullable<FieldSchema['x-signin']>) => { known: boolean; line?: string };
  cancelSignin?: (formId: string, field: string) => Promise<void>;
  can: FormCan;
  pickerItems(kind: PickerKind): readonly PickerItem[];
  pickFolder(): Promise<string | null>;
}

export interface ModsSource {
  session(sessionId: string): Watch<ModSession>;
  events: { subscribe(fn: (e: ModsEvent) => void): Unsubscribe };
  press(sessionId: string, handler: string): void;
  input(sessionId: string, handler: string, value: string): void;
  select(sessionId: string, handler: string, value: string): void;
  props(sessionId: string, component: string, id: string | null, props: Readonly<Record<string, unknown>>): void;
}

export interface StoreProvider {
  can: { install: boolean; reason?: string };
  sources: Watch<readonly StoreSource[]>;
  installed: Watch<readonly InstallReceipt[]>;
  installedUnreadable: Watch<boolean>;
  repairInstalled(): Promise<StoreRepair>;
  updates: Watch<readonly UpdateDiff[]>;
  browse(filter?: StoreFilter, cursor?: string | null): Promise<StoreBrowse>;
  search(query: string, filter?: StoreFilter, cursor?: string | null): Promise<StoreBrowse>;
  detail(id: string): Promise<StoreDetail>;
  review(id: string, scope?: StoreScope): Promise<{ stage: StageResult; plan: InstallPlan }>;
  install(request: InstallRequest): Promise<InstallReceipt>;
  checkUpdates(id?: string): Promise<readonly UpdateDiff[]>;
  reviewUpdate(id: string): Promise<{ stage: StageResult; plan: InstallPlan }>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  rollback(id: string): Promise<InstallReceipt>;
  uninstall(id: string, opts?: { deleteSecrets?: boolean }): Promise<UninstallResult>;
  refresh(source?: string): Promise<readonly StoreSource[]>;
  reloadSources?(): Promise<void>;
  setSourceEnabled(id: string, enabled: boolean): Promise<void>;
  addSource(input: { url?: string; path?: string; label?: string }): Promise<StoreSource>;
  removeSource(id: string): Promise<void>;
  projectPolicy(project: string): Promise<ProjectPolicy>;
  setProjectPolicy(project: string, blockEnginePluginsAndHooks: boolean): Promise<ProjectPolicy>;
}

export interface RunSource {
  current: Watch<RunSnapshot>;
  stop(): void;
  setSetting(key: 'governed' | 'network', on: boolean): void;
}
export interface SchedulesSource {
  list: Watch<readonly Schedule[]>;
  runNow(id: string): void;
  setPaused(id: string, paused: boolean): void;
}

export interface EngineState { stopped: boolean; restarting: boolean; why: string | null }
export interface EngineSource { state: Watch<EngineState>; restart?: () => Promise<void> }

export interface FeedforwardSource { read(req: ReadRequest): Promise<ReadResult> }
export type DictationEvent =
  | { kind: 'preparing'; done: number; total: number }
  | { kind: 'listening' }
  | { kind: 'level'; level: number }
  | { kind: 'partial'; text: string }
  | { kind: 'final'; text: string }
  | { kind: 'error'; reason: string; retry?: boolean };
export interface DictationSource {
  start(opts: { botId: string | null }, onEvent: (e: DictationEvent) => void): Unsubscribe;
}
export interface VoiceSource {
  start(opts: { botId: string | null }): Unsubscribe;
}
export interface FileDrag { phase: 'enter' | 'over' | 'leave' | 'drop'; x: number; y: number; attachments: readonly Attached[] }
export interface FilesSource {
  pick(kind: 'file' | 'folder'): Promise<Attached[]>;
  drops?: { subscribe(fn: (e: FileDrag) => void): Unsubscribe };
  complete(word: string, sessionId: string | null, cwd?: string | null): Promise<FileCompletions>;
  slash?(text: string, sessionId: string | null): Promise<SlashCompletions>;
  paths?: PathsSource;
}
export interface ResolvedPath { path: string; abs: string; kind: 'file' | 'folder'; rel: string | null }
export interface PathEditor { id: string; name: string }
export interface PathsSource {
  resolve(paths: readonly string[], roots: readonly string[]): Promise<ReadonlyArray<ResolvedPath | null>>;
  open(abs: string, editor?: string | null): Promise<void>;
  reveal(abs: string): Promise<void>;
  editors(): Promise<readonly PathEditor[]>;
}

export interface KanbanSource {
  boards(): Promise<readonly KanbanBoardInfo[]>;
  view(slug: string): Promise<KanbanView>;
}

export interface DataProvider {
  info: ProviderInfo;
  ready: Promise<void>;
  user: Watch<User>;
  sessions: SessionsSource;
  details: DetailsSource;
  bots: BotsSource;
  groups: GroupsSource;
  waits: WaitsSource;
  forms: FormsSource;
  run: RunSource;
  schedules: SchedulesSource;
  feedforward: FeedforwardSource;
  engine?: EngineSource;
  dictation?: DictationSource;
  voice?: VoiceSource;
  rules?: RulesSource;
  speech?: SpeechSource;
  files: FilesSource;
  mods: ModsSource;
  council: CouncilSource;
  store: StoreProvider;
  kanban?: KanbanSource;
  sessionControls?: SessionControls;
  limits?: Watch<LimitNotice | null>;
  teamPlans?: TeamPlansSource;
  parked?: ParkedSource;
  onboarding?: OnboardingSource;
  places?: PlacesSource;
  screen?: ScreenSource;
}

export interface ProposeProgress { state: 'asked' | 'thinking' | 'tool' | 'ready' | 'failed'; tool?: string; detail?: string; hash?: string; reason?: string; attempt: number }

export interface OnboardingSource {
  names(): Promise<{ full: string | null; login: string | null }>;
  places(): Promise<ReadonlyArray<{ id: string; label: string; hint: string; recommended?: boolean; state?: string }>>;
  answer(step: 'goals' | 'place' | 'name' | 'bots', value: string | readonly string[]): Promise<void>;
  part?: Watch<'todo' | 'later' | 'done' | null>;
  setup: Watch<{ label: string; done: number; total: number } | null>;
  propose(goals: readonly string[]): Promise<string>;
  proposing?(fn: (e: ProposeProgress) => void): () => void;
  connector(): Promise<{ id: string; name: string; why: string; bots?: string[] } | null>; addConnector?: AddConnector; installed?: ConnectorInstalled;
}
