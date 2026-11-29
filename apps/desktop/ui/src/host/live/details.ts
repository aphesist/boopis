/* The details panels and the dock's run, from the gateway and the boopis plugin. One `SessionModel` per session
   (events fill it, reads complete it); the panels follow the session the user is looking at. Nothing is computed here
   that the plugin or Hermes can say: dollars are `ledger.stats` (from tokens), the ladder is `cascade.state`.
   Every read is allowed to fail on its own: a panel then says what it does not know, in `notes`, and the rest stands.
   Reconnects and lost events refetch what the events would have carried (`onLinkReady`, `onReplayGap`). */
import { logger } from '../../core/log';
import type { DetailsSource, RunSource, Watch } from '../../data/provider';
import { store } from '../../data/store';
import type { ModelChoice, FrontierView, DetailsCan, DetailsNotes, DiffFile, Environment, FileCompletions, SlashCompletions, GovernanceState, ProviderInfo, RunSnapshot } from '../../data/types';
import type { GatewayClient, GatewayEvent } from '../gateway';
import type { HostGoverned } from './map-details';
import { changesFrom, connectorsFrom, contextFrom, contextNote, costNote, diffFilesFrom, diffNote, environmentFrom, frontierFrom, governanceFrom, ledgerFrom, planNote, runFrom, unpricedFact } from './map-details';
import { keepForDiagnostics } from '../../core/kept';
import { blanksFromLedger } from './blanks';
import { automaticTiers, recentFailures, smartPick } from '../../data/smart';
import { choicesFrom, splitValue, valueOf } from './models';
import { fencesFrom, ModelNeedsConfirmation, mutateModel, pickFor } from './model-switch';
import type { ModelOverride } from './model-switch';
import { routeMentions } from '../../data/mentions';
import { prepareOnce } from './attribution';
import type { LadderTier } from './models';
import { modelMark } from '@boopis/ui';
import { applyEvent, infoReport, newModel, usageReport } from './session-model';
import type { Part, SessionModel } from './session-model';
import { isUnknownMethod } from './wire';
import type { BreakdownWire, CascadeWire, ModelOptionsWire, CompletionWire, DescribeWire, DiffWire, InfoWire, InventoryWire, McpStatusWire, StatsWire } from './wire';

const log = logger('live.details');
const PLUGIN = 'plugin.boopis.';
const REFRESH_MS = 150;
const NO_PLUGIN = 'boopis\'s own part is not loaded in its engine, so there is no ladder, spend or ship history.';
const EMPTY_ENV: Environment = { cwd: '', branch: '', sandbox: '', runtime: '', harness: '', gate: '' };
const EMPTY_GOV: GovernanceState = { governed: false, smart: false, model: '', cap: '', spent: '', ladder: [], current: 0 };

export interface DetailsDeps {
  client: GatewayClient;
  /** the gateway's id of a UI session, null while it is only a placeholder here */
  gwId(uiId: string): string | null;
  /** the session's last execution generation (what the engine's Stop names); 0 when unknown */
  generation?(uiId: string): number;
  now?: () => number;
  /** a read of a session finished (its blanks may have changed): the provider syncs its conversation and waits */
  onRefreshed?(uiId: string): void;
  /** the ladder the host has saved (Settings > Models), for a session that is not on the gateway yet and so has no `cascade.state`; empty when none is saved */
  hostLadder?(): Promise<LadderTier[]>;
  /** whether governed mode can run on what the host has saved (Settings > Models' own read); rejects when the host cannot say */
  hostGoverned?(): Promise<HostGoverned>;
  /** what the Connectors section's switch and Sign in button do: the host switches a server through Hermes and runs Hermes's own OAuth
      flow for it. Without it (no desktop host) both controls are disabled and say nothing is wired */
  connectors?: { setEnabled(name: string, enabled: boolean): Promise<void>; signin(name: string): Promise<unknown> };
  /** the person's own model pick reached the engine session in place (`session.mutate` operation `model`): the thread says so. `said` is
      the model's readable name, `deferred` a pick the engine applies when the running turn ends, `context` the session's measured
      context in tokens (the next reply reads it without the cache), null when it is not known */
  onModelChanged?(uiId: string, o: { said: string; deferred: boolean; context: number | null }): void;
}
export interface LiveDetails {
  source: DetailsSource;
  run: RunSource;
  files: { complete(word: string, uiId: string | null, cwd?: string | null): Promise<FileCompletions>; slash(text: string, uiId: string | null): Promise<SlashCompletions> };
  unavailable: ProviderInfo['unavailable'];
  model(uiId: string): SessionModel;
  /** the files of the session's kept ships, for the diff view (read from what the last `checkpoint.diff` said) */
  diffFiles(uiId: string): DiffFile[];
  /** the events of a session the UI knows: updates its record and publishes what changed */
  onEvent(uiId: string, ev: GatewayEvent): Part[];
  /** a session became live on the gateway (created or resumed) */
  onBound(uiId: string): void;
  /** the session's handle as the engine gave it (`session.create`/`session.resume`'s snapshot): its fences for `session.mutate` */
  onHandle(uiId: string, res: unknown): void;
  onSent(uiId: string, text: string): void;
  /** the link came back after a loss, or events were lost for a session: read again what they would have said */
  onLinkReady(): void;
  onReplayGap(uiId: string): void;
  /** before a message goes out: choose the model that answers it (Smart's rule, or the user's pick), apply it through the engine's
   *  per-session model switch (ungoverned) or the plugin's start tier (governed), and say who will answer and why. Rejects when the
   *  switch fails: the message must not be answered by a model nobody chose. */
  prepareSend(uiId: string, text: string, meta?: { attachments: number }): Promise<{ model: string; why: string | null }>;
  /** a message whose only mention is one model ("@Claude Haiku ...") goes to that model for this turn only: the engine's one-turn
   *  switch (and, in a governed session, the plugin's one-turn exception). Null when the message mentions no model, or two or more
   *  (the task-splitting tool reads those). Rejects when it cannot be set up: the message must not go to a model nobody chose. */
  prepareMention(uiId: string, text: string, o: { idle: boolean }): Promise<{ model: string; why: string; ungoverned: boolean; override: ModelOverride; abort(): Promise<void> } | null>;
  /** what a council needs of a session: the models on offer, the tiers, the session's model and mode, whether a turn runs */
  councilContext(uiId: string): { options: ModelOptionsWire | null; ladder: LadderTier[]; current: string; governed: boolean; running: boolean };
  /** the model the session answers with now (the engine's, or the user's pick), 'provider/model', for a turn that has not heard from the engine */
  currentModel(uiId: string): string;
  /** a council answers this session's turn (of `members`), or none does any more (null): the chip says "Council of N" meanwhile */
  councilTurn(uiId: string, members: number | null): void;
  /** the mode and model the user chose before the first message, to apply at creation */
  chosen(uiId: string): { governed: boolean | null; model: string | null };
  /** whether a session about to be created is governed: the user's choice, else the plugin's default mode. An unknown
   *  default counts as governed (the plugin's own default), so a failure to read it never creates a session without the
   *  governed toolset. False when the plugin is not loaded (there is nothing to govern with). */
  governedAtCreation(uiId: string): boolean;
  /** the read of the global things (default mode, MCP servers, what this Hermes can do); part of `ready` */
  start(): Promise<void>;
  /** tests: every read in flight and every scheduled refresh done */
  settled(): Promise<void>;
  /** the session the panels follow */
  followedId(): string;
  /** whether governed mode can run for this session (ADR-0037): null when nothing is known to stop it */
  frontierView(uiId: string): { available: boolean; why: string } | null;
  /** read the session's own state again (its describe: the step, whether it can rewind) */
  refreshSession(uiId: string): void;
  /** something the capability map reads changed (a read landed, the followed session changed) */
  onChanged?: (() => void) | undefined;
}

export function createDetails(deps: DetailsDeps): LiveDetails {
  const { client } = deps;
  const now = deps.now ?? ((): number => Date.now());
  const models = new Map<string, SessionModel>();
  const model = (id: string): SessionModel => { let m = models.get(id); if (!m) { m = newModel(); models.set(id, m); } return m; };
  let followed = '';
  let defaultMode: 'governed' | 'ungoverned' | null = null;
  let pluginFrontier: DescribeWire['frontier'] | null = null;
  let hostGoverned: HostGoverned | null = null;
  let mcp: McpStatusWire | null = null;
  let pluginOk = true;
  const unavailable: Record<string, string> = {};
  const inflight = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => { inflight.add(p); void p.finally(() => { inflight.delete(p); }).catch(() => undefined); return p; };

  const context = store<ReturnType<DetailsSource['context']['get']>>({ total: 0, parts: [], used: 0 });
  const todos = store<ReturnType<DetailsSource['todos']['get']>>([]);
  const changes = store<ReturnType<DetailsSource['changes']['get']>>([]);
  const output = store<readonly string[]>([]);
  const connectors = store<ReturnType<DetailsSource['connectors']['get']>>([]);
  const environment = store<Environment>(EMPTY_ENV);
  const governance = store<GovernanceState>(EMPTY_GOV);
  const ledger = store(ledgerFrom(null));
  const modelList = store<readonly string[]>([]);
  const choices = store<readonly ModelChoice[]>([]);
  let options: ModelOptionsWire | null = null;
  let hostTiers: LadderTier[] = [];
  const notes = store<DetailsNotes>({});
  const can = store<DetailsCan>({ compact: false, connectors: false, signIn: false });
  const run = store<RunSnapshot>(runFrom({ title: '', model: '', steps: 0, elapsedSeconds: 0, stopped: false, governed: false, stats: null, cascade: null, cap: null }));

  const locked = (m: SessionModel): boolean => m.started || m.describe?.session?.locked === true;
  /** whether governed mode can run for this session: the plugin's and the host's words together (null: nothing known to stop it) */
  const frontierOf = (m: SessionModel): FrontierView | null => frontierFrom(m.describe?.frontier ?? pluginFrontier, hostGoverned);
  /** a session nobody has chosen a mode for starts in the plugin's default mode, unless governed mode cannot run (it never starts governed then) */
  const defaultGoverned = (m: SessionModel): boolean => defaultMode === 'governed' && frontierOf(m)?.available !== false;
  const governedOf = (m: SessionModel): boolean => (locked(m) ? m.describe?.session?.mode === 'governed' : (m.wantGoverned ?? m.describe?.session?.mode === 'governed') || (m.describe?.session == null && m.wantGoverned == null && defaultGoverned(m)));
  /** the "@" message is over: the engine has put the session's model back, so what the info says is the default again */
  const endOnce = (m: SessionModel): void => { if (!m.once) return; const s = splitValue(m.once.default); m.info = { ...(m.info ?? {}), model: s.model, ...(s.provider ? { provider: s.provider } : {}) }; m.once = null; };
  const engineModel = (m: SessionModel): string => m.once ? m.once.default : (m.info?.model ? valueOf(m.info.provider ?? '', m.info.model) : m.usage?.model ?? (options?.model ? valueOf(options.provider ?? '', options.model) : ''));
  const modelOf = (m: SessionModel): string => m.wantModel ?? engineModel(m);
  /** the ladder this session runs: the plugin's, once the session is on the gateway; else the one the host has saved */
  const ladderOf = (m: SessionModel): LadderTier[] => (m.cascade?.ladder?.length ? m.cascade.ladder.map((t) => ({ name: t.name, provider: t.model.provider, id: t.model.id })) : hostTiers);
  const publishChoices = (m: SessionModel): void => { choices.set(choicesFrom(options, ladderOf(m))); };

  /* ───────── publish: the followed session's record into the panels ───────── */
  function publishFollowed(parts: readonly Part[]): void {
    const m = model(followed);
    const has = (...p: Part[]): boolean => p.some((x) => parts.includes(x));
    const known = contextFrom(m.breakdown, m.usage);
    if (has('usage', 'info')) {
      context.set(known ?? { total: 0, parts: [], used: 0 });
      environment.set(environmentFrom(m.info, m.describe));
      modelList.set([...new Set([modelOf(m)].filter(Boolean))]);
    }
    if (has('todos')) todos.set(m.todos);
    if (has('diff')) changes.set(changesFrom(m.diff));
    if (has('output')) output.set(m.output);
    if (has('stats')) ledger.set(ledgerFrom(m.stats));
    if (has('usage', 'info', 'stats', 'cascade')) governance.set(governanceFrom({ describe: m.describe, cascade: m.cascade, stats: m.stats, model: modelOf(m), governed: governedOf(m), locked: locked(m), smart: m.smart, frontier: frontierOf(m), council: m.council }));
    if (has('info', 'cascade')) publishChoices(m);
    connectors.set(connectorsFrom(mcp, m.inventory));
    notes.set({
      ...(known ? (contextNote(m.breakdown, true) ? { context: contextNote(m.breakdown, true) } : {}) : { context: contextNote(null, false) }),
      ...(m.diff?.unavailable || m.diff?.truncated ? { changes: diffNote(m.diff) } : {}),
      ...((costNote(m.stats) || planNote(m.stats)) ? { governance: costNote(m.stats) || planNote(m.stats) } : {}),
      ...(!pluginOk ? { governance: NO_PLUGIN } : {}),
    });
    /* the engine's own names and gaps are Diagnostics' alone (QA B8); what they change is drawn (Fork hidden, Compact off) */
    keepForDiagnostics('engine capabilities missing', Object.keys(unavailable).join(', '));
    keepForDiagnostics('unpriced models', unpricedFact(m.stats));
    keepForDiagnostics('engine', m.info ? environmentFrom(m.info, m.describe).runtime : '');
    keepForDiagnostics('plugin', m.describe?.version ? 'boopis plugin ' + m.describe.version : '');
    publishRun();
  }
  function runFocus(): string {
    let best = '', at = -1;
    for (const [id, m] of models) if (m.running && (m.turnStartedAt ?? 0) > at) { best = id; at = m.turnStartedAt ?? 0; }
    return best || followed;
  }
  function publishRun(): void {
    const id = runFocus(), m = model(id);
    const end = m.running ? now() : (m.turnEndedAt ?? now());
    const elapsed = m.turnStartedAt == null ? 0 : Math.max(0, Math.floor((end - m.turnStartedAt) / 1000));
    const cap = m.describe?.config?.cost_cap_usd ?? null;
    run.set(runFrom({ title: m.title, model: modelOf(m), steps: m.steps, elapsedSeconds: elapsed, stopped: m.stopped && !m.running, governed: governedOf(m), stats: m.stats, cascade: m.cascade, cap }));
    ticking();
  }
  let timer: ReturnType<typeof setInterval> | null = null;
  function ticking(): void {
    const any = [...models.values()].some((m) => m.running);
    if (any && !timer) timer = setInterval(publishRun, 1000);
    else if (!any && timer) { clearInterval(timer); timer = null; }
  }

  /* ───────── reads ───────── */
  async function read<T>(method: string, params: unknown): Promise<T | null> {
    try { return (await client.requestRaw(method, params)) as T; } catch (e) {
      if (method.startsWith(PLUGIN) && isUnknownMethod(e)) pluginOk = false;
      else log.warn(method + ' failed', e);
      return null;
    }
  }
  async function refresh(uiId: string, parts: readonly Part[]): Promise<void> {
    const gw = deps.gwId(uiId);
    const m = model(uiId);
    const p = { session_id: gw };
    const want = (...x: Part[]): boolean => x.some((y) => parts.includes(y));
    const jobs: Promise<void>[] = [];
    if (gw && want('info', 'usage')) {
      jobs.push(read<InfoWire>('session.info', p).then((r) => { if (r) { m.info = { ...(m.info ?? {}), ...infoReport(r) }; if (r.usage) m.usage = usageReport(r.usage); } }));
      jobs.push(read<BreakdownWire>('session.context_breakdown', p).then((r) => { if (r) m.breakdown = r; }));
    }
    if (pluginOk && gw) {
      if (want('stats')) jobs.push(read<StatsWire>(PLUGIN + 'ledger.stats', p).then((r) => { if (r) m.stats = r; }));
      if (want('cascade')) jobs.push(read<CascadeWire>(PLUGIN + 'cascade.state', p).then((r) => { if (r) m.cascade = r; }));
      if (want('info')) jobs.push(read<DescribeWire>(PLUGIN + 'describe', p).then((r) => { if (r) m.describe = r; }));
      if (want('diff')) jobs.push(read<DiffWire>(PLUGIN + 'checkpoint.diff', p).then((r) => { if (r) m.diff = r; }));
    }
    if (pluginOk && gw && want('info')) {
      jobs.push(read<{ events: { type: string; payload: Record<string, unknown> }[] }>(PLUGIN + 'ledger.tail', { ...p, since_seq: -1, limit: 1000 }).then((r) => {
        if (!r) return;
        for (const b of blanksFromLedger(r.events)) {
          const mine = m.blanks.find((x) => x.id === b.id);
          if (!mine) m.blanks.push(b); else if (mine.answer === null && b.answer !== null) mine.answer = b.answer;
        }
      }));
    }
    try {
      await Promise.all(jobs);
      if (want('info') && pluginOk && m.info?.cwd) m.inventory = await read<InventoryWire>(PLUGIN + 'compat.inventory', { cwd: m.info.cwd });
      if (uiId === followed) publishFollowed([...parts, 'info']);
      deps.onRefreshed?.(uiId);
    } finally { api.onChanged?.(); }   /* the capability map reads what landed, also when another read failed */
  }
  const pending = new Map<string, Set<Part>>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  function schedule(uiId: string, parts: readonly Part[]): void {
    const set = pending.get(uiId) ?? new Set<Part>();
    for (const p of parts) set.add(p);
    pending.set(uiId, set);
    flushTimer ??= setTimeout(flush, REFRESH_MS);
  }
  function flush(): void {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    for (const [id, set] of [...pending]) { pending.delete(id); void track(refresh(id, [...set])); }
  }
  const ALL: readonly Part[] = ['info', 'usage', 'stats', 'cascade', 'diff', 'todos', 'output'];

  async function start(): Promise<void> {
    const caps = ((client.describe as { capabilities?: string[] } | null)?.capabilities) ?? [];
    pluginOk = caps.length === 0 || caps.includes('plugin-rpc-v1');
    const jobs: Promise<void>[] = [];
    if (pluginOk) jobs.push(read<DescribeWire>(PLUGIN + 'describe', {}).then((r) => { defaultMode = r?.config?.mode ?? null; pluginFrontier = r?.frontier ?? null; }));
    jobs.push(read<McpStatusWire>('mcp.servers.status', {}).then((r) => { mcp = r; }));
    jobs.push((client.requestRaw('model.options', {}) as Promise<ModelOptionsWire>).then((r) => { options = r; }, (e: unknown) => { log.info('model.options was not read, so only the ladder is offered', e); }));
    if (deps.hostGoverned) jobs.push(deps.hostGoverned().then((g) => { hostGoverned = g; }).catch((e: unknown) => { log.warn('whether governed mode can run was not read from the host', e); }));
    if (deps.hostLadder) jobs.push(deps.hostLadder().then((t) => { hostTiers = t; }).catch((e: unknown) => { log.warn('the saved ladder could not be read', e); }));
    /* what this Hermes cannot do is learned by asking with a session id that matches nothing: only "no such method" counts */
    const probe = async (method: string, key: string, why: string): Promise<void> => {
      try { await client.requestRaw(method, { session_id: '' }); } catch (e) { if (isUnknownMethod(e)) unavailable[key] = why; }
    };
    jobs.push(probe('session.branch', 'sessions.fork', 'This version of boopis\'s engine cannot fork a session.'));
    jobs.push(probe('session.compress', 'sessions.compact', 'This version of boopis\'s engine cannot compact on request; it compacts on its own when the window fills.'));
    await Promise.all(jobs);
    can.set({ compact: !unavailable['sessions.compact'], connectors: !!deps.connectors, signIn: !!deps.connectors });
    publishFollowed([]);
    publishChoices(model(followed));
  }
  /** the servers' state again, after the host changed one */
  async function reloadMcp(): Promise<void> {
    mcp = await read<McpStatusWire>('mcp.servers.status', {});
    publishFollowed([]);
  }

  /* ───────── the source ───────── */
  const watch = <T>(s: Watch<T>): Watch<T> => s;
  const source: DetailsSource = {
    context: watch(context), todos: watch(todos), changes: watch(changes), output: watch(output), connectors: watch(connectors), environment: watch(environment),
    governance: watch(governance), ledger: watch(ledger), models: watch(modelList), choices: watch(choices), notes: watch(notes), can: watch(can),
    follow(id) {
      if (id === followed) return;
      followed = id;
      const m = model(id);
      api.onChanged?.();
      publishFollowed(['todos', 'diff', 'output', 'stats', 'usage', 'info', 'cascade']);
      if (deps.gwId(id)) void track(refresh(id, ALL)); else m.describe ??= null;
    },
    async compactContext() {
      const gw = deps.gwId(followed), m = model(followed);
      if (!gw || unavailable['sessions.compact']) return 0;
      const before = contextFrom(m.breakdown, m.usage)?.used ?? 0;
      await read('session.compress', { session_id: gw });
      await refresh(followed, ['usage', 'info']);
      return Math.max(0, before - (contextFrom(m.breakdown, m.usage)?.used ?? before));
    },
    setGovernance(patch) {
      const m = model(followed), gw = deps.gwId(followed);
      if (patch.smart !== undefined && patch.smart && ladderOf(m).length === 0) return 'Smart chooses among the tiers of the model ladder, and none is known yet. Choose a model yourself, or set up a ladder in Settings > Models.';
      if (patch.smart !== undefined && patch.smart && automaticTiers(ladderOf(m), (x) => ({ provider: x.provider, model: x.id })).length === 0) return 'Smart chooses among the tiers of the model ladder, and every tier of it is a heavy model, which Smart never picks on its own. Choose a model yourself, or add a lighter tier in Settings > Models.';
      if (patch.cap !== undefined) return 'The cost cap is the plugin’s cost_cap_usd setting; it cannot be changed from here yet.';
      if (patch.governed !== undefined) {
        if (locked(m)) return 'The mode is fixed once the first message is sent (prompt caching). Start a new session to change it.';
        const fr = frontierOf(m);
        if (patch.governed && fr && !fr.available) return 'Governed mode runs only on frontier models (' + fr.sentence + '). ' + fr.why;
        m.wantGoverned = patch.governed;
        if (gw && pluginOk) void track(read(PLUGIN + 'mode.set', { session_id: gw, mode: patch.governed ? 'governed' : 'ungoverned' }).then(() => refresh(followed, ['info'])));
      }
      if (patch.smart !== undefined) m.smart = patch.smart;
      if (patch.model !== undefined) {
        /* a person's pick answers the next messages of this session; it is applied when the message goes out (`prepareSend`) */
        if (governedOf(m) && !ladderOf(m).some((t) => modelMark.same(valueOf(t.provider, t.id), patch.model))) return 'In governed mode the ladder runs the work. Choose one of its tiers to say where it starts.';
        /* the engine asked to confirm this very model and the person chose it again: that is their yes, sent with the next message */
        if (m.pick?.asked && modelMark.same(m.pick.value, patch.model)) m.pick.confirmed = m.pick.asked;
        m.wantModel = patch.model;
        m.smart = false;
        endOnce(m);
      }
      publishFollowed(['info', 'usage', 'cascade']);
      return null;
    },
    setConnector(name, on) {
      const c = deps.connectors;
      if (!c) { log.warn('turning a connector on or off needs the desktop host'); return; }
      void track(c.setEnabled(name, on).then(reloadMcp)).catch((e: unknown) => { log.warn('could not switch a connector', e); void reloadMcp().catch(() => undefined); });
    },
    async signIn(name) {
      const c = deps.connectors;
      if (!c) { log.warn('signing in to a connector needs the desktop host'); return; }
      try { await c.signin(name); } finally { await reloadMcp().catch(() => undefined); }
    }
  };
  const runSource: RunSource = {
    current: watch(run),
    stop() { const id = runFocus(), gw = deps.gwId(id); if (gw) client.requestRaw('session.interrupt', { session_id: gw, execution_generation: deps.generation?.(id) ?? 0 }).catch((e: unknown) => { log.warn('could not stop', e); }); },   /* the engine stops only the generation it is told (QA B2) */
    setSetting(key, on) { if (key === 'governed') void source.setGovernance({ governed: on }); else log.warn('the sandbox network switch is not wired yet'); }
  };

  const api: LiveDetails = {
    source, run: runSource, unavailable, model, start, diffFiles: (id) => diffFilesFrom(model(id).diff),
    files: {
      async complete(word, uiId, cwd) {
        const gw = uiId ? deps.gwId(uiId) : null;
        /* before the session exists (the new session's composer), the folder it will work in (QA B4: "@" opened nothing) */
        const at = gw ? model(uiId ?? '').info?.cwd ?? null : cwd ?? null;
        if (!gw && !at) return { items: [], unavailable: 'Choose a folder first.' };
        try {
          const r = (await client.requestRaw('complete.path', { ...(gw ? { session_id: gw } : {}), cwd: at, word })) as CompletionWire;
          return { items: (r.items ?? []).map((i) => ({ text: i.text, display: i.display ?? i.text, meta: i.meta ?? '' })) };
        } catch (e) { return { items: [], unavailable: isUnknownMethod(e) ? 'This version of boopis\'s engine cannot complete file names.' : 'File names could not be listed: ' + (e instanceof Error ? e.message : String(e)) }; }
      },
      async slash(text, uiId) {
        const gw = uiId ? deps.gwId(uiId) : null;
        try {
          const r = (await client.requestRaw('complete.slash', { text, ...(gw ? { session_id: gw } : {}) })) as { items?: { text: string; display?: string; meta?: string; kind?: string | null }[] };
          return { items: (r.items ?? []).map((i) => ({ text: i.text, display: i.display ?? i.text, meta: i.meta ?? '', kind: i.kind === 'skill' ? 'skill' as const : 'command' as const })) };
        } catch (e) { return { items: [], unavailable: isUnknownMethod(e) ? 'This engine cannot list commands.' : 'Commands could not be listed.' }; }
      }
    },
    onEvent(uiId, ev) {
      const parts = applyEvent(model(uiId), ev, now());
      if (!parts.length) return parts;
      const later: Part[] = parts.filter((p) => p === 'stats' || p === 'cascade' || p === 'diff');
      const here = parts.filter((p) => !later.includes(p));
      if (ev.type === 'message.complete') { schedule(uiId, ['info', 'usage', 'stats', 'cascade', 'diff']); flush(); } else if (later.length) schedule(uiId, later);
      if (uiId === followed) publishFollowed(here);
      else publishRun();
      return parts;
    },
    councilTurn(uiId, members) {
      const m = model(uiId);
      if (m.council === members) return;
      m.council = members;
      if (uiId === followed) publishFollowed(['info']); else publishRun();
    },
    onBound(uiId) { void track(refresh(uiId, ALL)); },
    onHandle(uiId, res) { fencesFrom(res, model(uiId)); },
    onSent(uiId, text) { const m = model(uiId); m.started = true; m.title = text.split('\n')[0]?.trim().slice(0, 80) ?? ''; publishRun(); },
    onLinkReady() { void track(read<McpStatusWire>('mcp.servers.status', {}).then((r) => { mcp = r; })); for (const [id] of models) if (deps.gwId(id)) void track(refresh(id, ALL)); },
    onReplayGap(uiId) { models.set(uiId, Object.assign(newModel(), { title: model(uiId).title, started: true })); void track(refresh(uiId, ALL)); },
    async prepareMention(uiId, text, o) {
      const m = model(uiId), gw = deps.gwId(uiId);
      endOnce(m);
      const route = routeMentions(text, choices.get(), (x) => modelMark.called(x));
      if (route.kind !== 'one' || !gw) return null;
      const c = route.choice, say = modelMark.called(c.model) || c.model, was = engineModel(m);
      m.once = { default: was };   /* the turn's reports name the mentioned model: they must not become the chip */
      let run;
      try { run = await prepareOnce({ client, gw, governed: governedOf(m), pluginOk, idle: o.idle, target: { provider: c.provider, model: c.model }, say }); }
      catch (e) { m.once = null; throw e; }
      return { model: c.value, why: 'You asked for ' + say, ungoverned: run.ungoverned, override: run.override, abort: run.abort };
    },
    async prepareSend(uiId, text, meta) {
      const m = model(uiId), gw = deps.gwId(uiId);
      endOnce(m);
      if (!m.smart && !m.wantModel) return { model: '', why: null };
      let tiers = ladderOf(m);
      if (m.smart && !m.cascade && gw && pluginOk) { const c = await read<CascadeWire>(PLUGIN + 'cascade.state', { session_id: gw }); if (c) m.cascade = c; tiers = ladderOf(m); }
      let target: { provider: string; model: string; tier?: string } | null = null;
      let why: string | null = null;
      if (m.smart) {
        /* a heavy tier is the user's own, as the one a failed gate climbs to: Smart never starts a task on it */
        const among = automaticTiers(tiers, (x) => ({ provider: x.provider, model: x.id }));
        const pick = smartPick({ text, attachments: meta?.attachments ?? 0, failures: recentFailures(m.history) }, among.length);
        if (!pick) throw new Error(tiers.length ? 'Every tier of the ladder is a heavy model, and Smart never picks one on its own, so the message was not sent. Choose a model yourself.' : 'Smart has no ladder to choose from, so the message was not sent. Choose a model yourself.');
        const t = among[pick.index] as LadderTier;
        target = { provider: t.provider, model: t.id, tier: t.name };
        why = 'Smart: ' + pick.reason;
      } else if (m.wantModel) {
        const s = splitValue(m.wantModel);
        const t = tiers.find((x) => modelMark.same(valueOf(x.provider, x.id), m.wantModel));
        target = { provider: s.provider, model: s.model, ...(t ? { tier: t.name } : {}) };
      }
      if (!target) return { model: '', why: null };
      const value = valueOf(target.provider, target.model);
      const say = modelMark.called(target.model) || target.model;
      if (governedOf(m)) {
        if (!target.tier) throw new Error('In governed mode the ladder runs the work, and ' + say + ' is not one of its tiers, so the message was not sent.');
        if (gw && pluginOk && m.appliedTier !== target.tier) {
          try { await client.requestRaw(PLUGIN + 'cascade.start_tier', { session_id: gw, start_tier: target.tier }); m.appliedTier = target.tier; }
          catch (e) { throw new Error('The ladder could not be told to start on ' + say + ' (' + (e instanceof Error ? e.message : String(e)) + '), so the message was not sent.'); }
        }
      } else if (gw && m.appliedModel !== value && !modelMark.same(engineModel(m), value)) {
        /* the engine's own model pick (`session.mutate` operation `model`, see model-switch.ts): one request id per pick, kept across its retries */
        const pick = pickFor(m.pick, value);
        m.pick = pick;
        let outcome;
        try { outcome = await mutateModel(client, gw, m, pick, target); }
        catch (e) {
          if (e instanceof ModelNeedsConfirmation) {
            throw new Error('Switching to ' + say + ' needs your confirmation: ' + e.message + (pick.asked ? ' To switch anyway, choose ' + say + ' in the model menu again and send the message again.' : '') + ' The message was not sent.');
          }
          throw new Error('The model could not be switched to ' + say + ' (' + (e instanceof Error ? e.message : String(e)) + '), so the message was not sent.');
        }
        m.pick = null;
        m.appliedModel = value;
        /* the person's own pick (not Smart's, which chooses for each message) is a setting of the session that changed: one line in its thread */
        if (!m.smart && outcome !== 'noop') deps.onModelChanged?.(uiId, { said: say, deferred: outcome === 'deferred', context: contextFrom(m.breakdown, m.usage)?.used ?? null });
        if (outcome === 'deferred') {
          /* a turn is running: the engine keeps its model and applies the pick before the next turn starts, so the chip waits for its report */
          why ??= say + ' answers from the next turn: the turn that is running keeps its model';
        } else m.info = { ...(m.info ?? {}), model: target.model, provider: target.provider };
      } else m.appliedModel = value;
      publishFollowed(['info', 'usage']);
      return { model: value, why };
    },
    currentModel(uiId) { return modelOf(model(uiId)); },
    councilContext(uiId) { const m = model(uiId); return { options, ladder: ladderOf(m), current: modelOf(m), governed: governedOf(m), running: m.running }; },
    chosen(uiId) { const m = model(uiId); return { governed: m.wantGoverned, model: m.wantModel }; },
    governedAtCreation(uiId) { const m = model(uiId); return pluginOk && (m.wantGoverned ?? ((defaultMode ?? 'governed') === 'governed' && frontierOf(m)?.available !== false)); },
    async settled() { flush(); while (inflight.size) await Promise.allSettled([...inflight]); },
    followedId: () => followed,
    frontierView(uiId) { const f = frontierOf(model(uiId)); return f ? { available: f.available, why: f.available ? '' : 'Governed steps run only on frontier models (' + f.sentence + '). ' + f.why } : null; },
    refreshSession(uiId) { if (deps.gwId(uiId)) void track(refresh(uiId, ['info'])); }
  };
  return api;
}
