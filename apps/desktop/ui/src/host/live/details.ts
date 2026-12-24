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
const NO_PLUGIN = 'No ladder, spend or ship history until boopis’s plugin loads.';
const EMPTY_ENV: Environment = { cwd: '', branch: '', sandbox: '', runtime: '', harness: '', gate: '' };
const EMPTY_GOV: GovernanceState = { governed: false, smart: false, model: '', cap: '', spent: '', ladder: [], current: 0 };

export interface DetailsDeps {
  client: GatewayClient;
  gwId(uiId: string): string | null;
  generation?(uiId: string): number;
  now?: () => number;
  onRefreshed?(uiId: string): void;
  hostLadder?(): Promise<LadderTier[]>;
  hostGoverned?(): Promise<HostGoverned>;
  connectors?: { setEnabled(name: string, enabled: boolean): Promise<void>; signin(name: string): Promise<unknown> };
  onModelChanged?(uiId: string, o: { said: string; deferred: boolean; context: number | null }): void;
}
export interface LiveDetails {
  source: DetailsSource;
  run: RunSource;
  files: { complete(word: string, uiId: string | null, cwd?: string | null): Promise<FileCompletions>; slash(text: string, uiId: string | null): Promise<SlashCompletions> };
  unavailable: ProviderInfo['unavailable'];
  model(uiId: string): SessionModel;
  diffFiles(uiId: string): DiffFile[];
  onEvent(uiId: string, ev: GatewayEvent): Part[];
  onBound(uiId: string): void;
  onHandle(uiId: string, res: unknown): void;
  onSent(uiId: string, text: string): void;
  onLinkReady(): void;
  onReplayGap(uiId: string): void;
  prepareSend(uiId: string, text: string, meta?: { attachments: number }): Promise<{ model: string; why: string | null }>;
  prepareMention(uiId: string, text: string, o: { idle: boolean }): Promise<{ model: string; why: string; ungoverned: boolean; override: ModelOverride; abort(): Promise<void> } | null>;
  councilContext(uiId: string): { options: ModelOptionsWire | null; ladder: LadderTier[]; current: string; governed: boolean; running: boolean };
  currentModel(uiId: string): string;
  councilTurn(uiId: string, members: number | null): void;
  chosen(uiId: string): { governed: boolean | null; model: string | null };
  governedAtCreation(uiId: string): boolean;
  start(): Promise<void>; readModels(): Promise<void>; pluginAnswered(): Promise<void>;
  settled(): Promise<void>;
  followedId(): string;
  frontierView(uiId: string): { available: boolean; why: string } | null;
  refreshSession(uiId: string): void;
  noModel(uiId: string): boolean;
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
  const frontierOf = (m: SessionModel): FrontierView | null => frontierFrom(m.describe?.frontier ?? pluginFrontier, hostGoverned);
  const defaultGoverned = (m: SessionModel): boolean => defaultMode === 'governed' && frontierOf(m)?.available !== false;
  const governedOf = (m: SessionModel): boolean => (locked(m) ? m.describe?.session?.mode === 'governed' : (m.wantGoverned ?? m.describe?.session?.mode === 'governed') || (m.describe?.session == null && m.wantGoverned == null && defaultGoverned(m)));
  const endOnce = (m: SessionModel): void => { if (!m.once) return; const s = splitValue(m.once.default); m.info = { ...(m.info ?? {}), model: s.model, ...(s.provider ? { provider: s.provider } : {}) }; m.once = null; };
  const engineModel = (m: SessionModel): string => m.once ? m.once.default : (m.info?.model ? valueOf(m.info.provider ?? '', m.info.model) : m.usage?.model ?? (options?.model ? valueOf(options.provider ?? '', options.model) : ''));
  const modelOf = (m: SessionModel): string => m.wantModel ?? engineModel(m);
  const ladderOf = (m: SessionModel): LadderTier[] => (m.cascade?.ladder?.length ? m.cascade.ladder.map((t) => ({ name: t.name, provider: t.model.provider, id: t.model.id })) : hostTiers);
  const publishChoices = (m: SessionModel): void => { choices.set(choicesFrom(options, ladderOf(m))); };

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
      ...(diffNote(m.diff) ? { changes: diffNote(m.diff) } : {}),
      ...((costNote(m.stats) || planNote(m.stats)) ? { governance: costNote(m.stats) || planNote(m.stats) } : {}),
      ...(!pluginOk ? { governance: NO_PLUGIN } : {}),
    });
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
      if (want('diff')) jobs.push(read<DiffWire>(PLUGIN + 'checkpoint.diff', p).then((r) => { m.diff = r ?? { ...(m.diff ?? {}), unavailable: 'The changes could not be read.' }; }));
    }
    if (pluginOk && gw && want('info')) {
      jobs.push(read<{ events: { type: string; payload: Record<string, unknown> }[] }>(PLUGIN + 'ledger.tail', { ...p, since_seq: -1, limit: 1000 }).then((r) => {
        if (!r) return;
        for (const b of blanksFromLedger(r.events)) {
          const mine = m.blanks.find((x) => x.id === b.id);
          if (!mine) m.blanks.push(b); else { if (mine.answer === null && b.answer !== null) mine.answer = b.answer; if (b.lapsed) mine.lapsed = true; }
        }
      }));
    }
    try {
      await Promise.all(jobs);
      if (want('info') && pluginOk && m.info?.cwd) m.inventory = await read<InventoryWire>(PLUGIN + 'compat.inventory', { cwd: m.info.cwd });
      if (uiId === followed) publishFollowed([...parts, 'info']);
      deps.onRefreshed?.(uiId);
    } finally { api.onChanged?.(); }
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
    if (pluginOk) jobs.push(readDefaults());
    jobs.push(read<McpStatusWire>('mcp.servers.status', {}).then((r) => { mcp = r; }));
    if (deps.hostGoverned) jobs.push(deps.hostGoverned().then((g) => { hostGoverned = g; }).catch((e: unknown) => { log.warn('whether governed mode can run was not read from the host', e); }));
    if (deps.hostLadder) jobs.push(deps.hostLadder().then((t) => { hostTiers = t; }).catch((e: unknown) => { log.warn('the saved ladder could not be read', e); }));
    const probe = async (method: string, key: string, why: string): Promise<void> => {
      try { await client.requestRaw(method, { session_id: '' }); } catch (e) { if (isUnknownMethod(e)) unavailable[key] = why; }
    };
    jobs.push(probe('session.branch', 'sessions.fork', 'This version of boopis\'s engine cannot fork a session.'));
    jobs.push(probe('session.compress', 'sessions.compact', 'This version of boopis\'s engine cannot compact on request; it compacts on its own when the window fills.'));
    await Promise.all(jobs);
    can.set({ compact: !unavailable['sessions.compact'], connectors: !!deps.connectors, signIn: !!deps.connectors });
    publishFollowed(['cascade']);
    publishChoices(model(followed));
  }
  const readDefaults = (): Promise<void> => read<DescribeWire>(PLUGIN + 'describe', {}).then((r) => { defaultMode = r?.config?.mode ?? null; pluginFrontier = r?.frontier ?? null; });
  const pluginAnswered = async (): Promise<void> => { pluginOk = true; await readDefaults(); publishFollowed(['info', 'cascade']); };
  const readModels = async (): Promise<void> => { options = await (client.requestRaw('model.options', {}) as Promise<ModelOptionsWire>).catch((e: unknown) => { log.info('model.options was not read, so only the ladder is offered', e); return options; }); publishFollowed(['info', 'cascade']); };
  async function reloadMcp(): Promise<void> {
    mcp = await read<McpStatusWire>('mcp.servers.status', {});
    publishFollowed([]);
  }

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
      if (patch.smart !== undefined && patch.smart && ladderOf(m).length === 0) return 'Smart needs a model ladder, set up in Settings › Models.';
      if (patch.smart !== undefined && patch.smart && automaticTiers(ladderOf(m), (x) => ({ provider: x.provider, model: x.id })).length === 0) return 'Smart needs a lighter tier than the ladder’s heavy models.';
      if (patch.cap !== undefined) return 'The cost cap can’t be changed here yet.';
      if (patch.governed !== undefined) {
        if (locked(m)) return 'The mode is fixed after the first message.';
        const fr = frontierOf(m);
        if (patch.governed && fr && !fr.available) return 'Governed mode needs a frontier model.';
        m.wantGoverned = patch.governed;
        if (gw && pluginOk) void track(read(PLUGIN + 'mode.set', { session_id: gw, mode: patch.governed ? 'governed' : 'ungoverned' }).then(() => refresh(followed, ['info'])));
      }
      if (patch.smart !== undefined) m.smart = patch.smart;
      if (patch.model !== undefined) {
        if (governedOf(m) && !ladderOf(m).some((t) => modelMark.same(valueOf(t.provider, t.id), patch.model))) return 'In governed mode, choose one of the ladder’s tiers.';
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
    stop() { const id = runFocus(), gw = deps.gwId(id); if (gw) client.requestRaw('session.interrupt', { session_id: gw, execution_generation: deps.generation?.(id) ?? 0 }).catch((e: unknown) => { log.warn('could not stop', e); }); },
    setSetting(key, on) { if (key === 'governed') void source.setGovernance({ governed: on }); else log.warn('the sandbox network switch is not wired yet'); }
  };

  const api: LiveDetails = {
    source, run: runSource, unavailable, model, start, readModels, pluginAnswered, diffFiles: (id) => diffFilesFrom(model(id).diff),
    files: {
      async complete(word, uiId, cwd) {
        const gw = uiId ? deps.gwId(uiId) : null;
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
      m.once = { default: was };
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
        const among = automaticTiers(tiers, (x) => ({ provider: x.provider, model: x.id }));
        const pick = smartPick({ text, attachments: meta?.attachments ?? 0, failures: recentFailures(m.history) }, among.length);
        if (!pick) throw new Error(tiers.length ? 'Smart never picks a heavy model, and every tier is one.' : 'Smart needs a model ladder to choose from.');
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
        if (!target.tier) throw new Error(say + ' is not a tier of the governed ladder.');
        if (gw && pluginOk && m.appliedTier !== target.tier) {
          try { await client.requestRaw(PLUGIN + 'cascade.start_tier', { session_id: gw, start_tier: target.tier }); m.appliedTier = target.tier; }
          catch (e) { throw new Error('The ladder could not start on ' + say + ': ' + (e instanceof Error ? e.message : String(e))); }
        }
      } else if (gw && m.appliedModel !== value && !modelMark.same(engineModel(m), value)) {
        const pick = pickFor(m.pick, value);
        m.pick = pick;
        let outcome;
        try { outcome = await mutateModel(client, gw, m, pick, target); }
        catch (e) {
          if (e instanceof ModelNeedsConfirmation) {
            throw new Error('Switching to ' + say + ' needs your confirmation: ' + e.message + (pick.asked ? ' To switch anyway, choose ' + say + ' in the model menu again and send the message again.' : '') + ' The message was not sent.');
          }
          throw new Error('The model could not switch to ' + say + ': ' + (e instanceof Error ? e.message : String(e)));
        }
        m.pick = null;
        m.appliedModel = value;
        if (!m.smart && outcome !== 'noop') deps.onModelChanged?.(uiId, { said: say, deferred: outcome === 'deferred', context: contextFrom(m.breakdown, m.usage)?.used ?? null });
        if (outcome === 'deferred') {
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
    frontierView(uiId) { const f = frontierOf(model(uiId)); return f ? { available: f.available, why: f.available ? '' : 'Governed mode needs a frontier model.' } : null; },
    noModel(uiId) { const m = model(uiId); return options?.model === '' && !modelOf(m) && !m.smart && !ladderOf(m).length; },
    refreshSession(uiId) { if (deps.gwId(uiId)) void track(refresh(uiId, ['info'])); }
  };
  return api;
}
