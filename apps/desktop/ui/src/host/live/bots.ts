import { unlessEngine } from '../errors';
import { CONFIRM_MODEL } from '../bots-bridge';
import type { BotsBridge } from '../bots-bridge';
import { isFrontier } from '../../data/frontier';
import { logger } from '../../core/log';
import { NeedsConfirmation } from '../../data/confirm';
import { botIdBase, numbered } from '../../data/bot-id';
import { APPROVALS, OWN_SETTINGS, SUGGESTIONS } from '../../data/bot-catalog';
import { TURN_LIMIT_DEFAULT } from '../../data/mock-groups';
import { scheduleWords } from '../../data/cron';
import { lineDiff, valueDiff } from '../../data/diff';
import type { BotPatch, BotSessions, BotsAdmin, BotsEvent, BotsSource, BotsSnapshot, CreatePlan, PlannedWrite, RemovalNote, SchedulesSource } from '../../data/provider';
import { emitter, feed, store } from '../../data/store';
import type { ArchivedBot, Bot, BotCatalog, BotDraft, BotInfo, BotJob, BotSession, Schedule, ThreadMessage } from '../../data/types';
import type { CronManageResult, ModelOptionsResult, ProfileRow, ProfilesDescribeResult, SessionListRow } from '../../vendor/hermes-shared/gateway-contract.generated';
import type { GatewayClient, GatewayEvent } from '../gateway';
import { isUnknownMethod } from './wire';
import { createBotChat } from './bot-chat';
import { botHistory, houseSession, LISTED } from './bot-history';
import { keepDraft } from './rules';
import type { RulesDeps } from './rules';
import { archivedFrom, botFrom, botName, capabilitiesFrom, isArchived, jobFrom, modelLabel, ownSoul, sessionFrom, sortJobs, splitModel } from './map-bots';
import type { Known, PluginBot } from './map-bots';

const log = logger('live-bots');

export interface BotsDeps {
  client: GatewayClient;
  linkTo?: (profile: string) => Promise<GatewayClient>;
  remote?: () => Promise<readonly { row: ProfileRow; plugin: PluginBot | undefined }[]>; now?: () => Date;
  pollMs?: number | null;
  bridge?: BotsBridge | null;
  notify?: (text: string) => void;
  rules?: RulesDeps;
}
export interface LiveBots {
  source: BotsSource;
  schedules: SchedulesSource;
  ready: Promise<void>; readModels(): Promise<void>;
  refresh(): Promise<void>; made(id: string): void;
  settled(): Promise<void>;
  unavailable: Readonly<Record<string, string>>;
}

export const NO_TEAMMATE_LINK = 'This build cannot talk to a teammate: its own link to the engine is not available here.';
export const NO_RUN_NOW = 'A routine cannot be run on demand from here yet.';
export const NO_MODEL_HOST = 'A bot’s model can be set in the desktop app.';
const FEATURED_LIMIT = 40;
const LOAD_AT_ONCE = 3;
const POLL_MS = 15_000;

interface Rec {
  row: ProfileRow;
  plugin: PluginBot | undefined;
  detail: Known['detail'];
  jobs: BotJob[] | null;
  sessions: BotSession[] | null;
  notes: Record<string, string>;
  loaded: boolean;
  live?: { state: string; activity: string; attention: string | null }; unfinished?: boolean;
}
const why = (e: unknown): string => (e instanceof Error ? e.message : String(e)), asJson = <T>(v: unknown): T => v as T;
const NOTICE_TRIES = 8;

export function governedRefusal(name: string, provider: string | null | undefined, model: string | null | undefined): string | null {
  const m = (model ?? '').trim();
  if (m && isFrontier(provider ?? '', m)) return null;
  return 'Governed mode needs a frontier model, and ' + name + (m ? ' runs on ' + m + '.' : ' has none yet.');
}

export function createLiveBots(deps: BotsDeps): LiveBots {
  const { client } = deps;
  const now = deps.now ?? ((): Date => new Date());
  const recs = new Map<string, Rec>();
  const events = emitter<BotsEvent>();
  const schedules = store<readonly Schedule[]>([]);
  let providerModels: { label: string; provider: string; model: string }[] = [];
  let providerSlugs: string[] = [];
  let currentModel: string | null = null;
  let defaultHome: string | null = null;
  let profileNames = new Set<string>();
  let ownRecords: Map<string, PluginBot> = new Map();
  let rosterNote: string | null = null;
  let rosterSeen = false;
  const preparing = new Set<string>();
  const making = new Map<string, Promise<unknown>>();
  const pending = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => { pending.add(p); const done = (): void => { pending.delete(p); }; p.then(done, done); return p; };

  const chat = createBotChat({
    link: (id) => link(id), emit: (ev) => { events.emit(ev); }, now, name: (id) => { const r = recs.get(id); return r ? toBot(r).name : id; },
    live(id, st) { const r = recs.get(id); if (!r) return; if (st) r.live = st; else delete r.live; events.emit({ type: 'bot', bot: toBot(r) }); },
    changed(id) { const r = recs.get(id); if (r?.loaded) void track(loadLinked(id, r)); },
    ...(deps.rules ? { keepDraft: (sid: string, description: string) => keepDraft(deps.rules as RulesDeps, sid, description) } : {})
  });

  const links = new Map<string, Promise<GatewayClient>>();
  function link(id: string): Promise<GatewayClient> {
    let l = links.get(id);
    if (!l) {
      if (!deps.linkTo) return Promise.reject(new Error('this build cannot open a teammate’s own link'));
      l = deps.linkTo(id).then((c) => {
        c.onEvent((ev) => { onTeammateEvent(id, ev); });
        return c;
      });
      links.set(id, l);
      l.catch(() => { if (links.get(id) === l) links.delete(id); });
    }
    return l;
  }
  async function closeLink(id: string): Promise<void> {
    const l = links.get(id);
    links.delete(id);
    if (l) await l.then((c) => c.close(), () => undefined);
  }
  function onTeammateEvent(id: string, ev: GatewayEvent): void {
    if (chat.onEvent(id, ev)) return;
    if (ev.type === 'cron.changed' || ev.type === 'sessions.changed') { const r = recs.get(id); if (r?.loaded) void track(loadLinked(id, r)); }
  }

  const known = (r: Rec): Known => ({ row: r.row, plugin: r.plugin, detail: r.detail, jobs: r.jobs, sessions: r.sessions, notes: r.notes as BotInfo['notes'] });
  const toBot = (r: Rec): Bot => {
    const b = botFrom(known(r), now().getTime() / 1000);
    const c = r.unfinished ? { ...b, unfinished: true as const } : b; return r.live ? { ...c, state: r.live.state, activity: r.live.activity, attention: r.live.attention } : c;
  };
  const snapshotBots = (): Bot[] => [...recs.values()].map(toBot);
  const emptyThreads = (): Record<string, readonly ThreadMessage[]> => Object.fromEntries([...recs.keys()].map((id) => [id, [...chat.thread(id)]]));

  function rebuildSchedules(): void {
    const out: Schedule[] = [];
    for (const [id, r] of recs) for (const j of r.jobs ?? []) out.push({ id: id + '/' + j.id, bot: id, what: j.name || j.prompt, when: scheduleWords(j.schedule), next: j.enabled ? j.next : '', paused: !j.enabled });
    schedules.set(out);
  }

  const archivedNow = store<readonly ArchivedBot[]>([]);
  async function readOwn(): Promise<Map<string, PluginBot>> {
    try {
      const res = asJson<{ bots?: PluginBot[] }>(await client.requestRaw('plugin.boopis.bots.read', {}));
      return new Map((res.bots ?? []).map((b) => [b.name, b]));
    } catch (e) {
      log.warn('the teammates’ own records could not be read', e);
      return new Map();
    }
  }
  const emitFor = (before: Bot | undefined, after: Bot): void => {
    if (!before) events.emit({ type: 'bot-created', bot: after });
    else if (JSON.stringify(before) !== JSON.stringify(after)) events.emit({ type: 'bot', bot: after });
  };
  const discarding = new Set<string>();
  let refreshing: Promise<void> | null = null;
  let again = false;
  function refreshRoster(): Promise<void> {
    if (refreshing) { again = true; return refreshing; }
    refreshing = (async () => {
      try { do { again = false; await readRoster(); } while (again); } finally { refreshing = null; }
      void lookForNotice();
    })();
    return track(refreshing);
  }
  async function readRoster(): Promise<void> {
    let rows: ProfileRow[];
    try {
      const listed = await client.request('profiles.list', { include_sessions: true });
      rows = listed.profiles ?? [];
      rosterNote = null;
    } catch (e) {
      rosterNote = isUnknownMethod(e) ? 'This version of boopis\'s engine cannot list bots.' : 'The bots could not be read: ' + why(e);
      (isUnknownMethod(e) ? log.info : log.warn)('profiles.list failed', e);
      return;
    }
    ownRecords = await readOwn(); const remote = await (deps.remote?.() ?? Promise.resolve([])).catch(() => []); for (const x of remote) if (x.plugin) ownRecords.set(x.row.name, x.plugin);
    profileNames = new Set(rows.map((r) => r.name));
    defaultHome = rows.find((r) => r.is_default)?.path ?? defaultHome;
    const mine = rows.filter((r) => !r.is_default && r.name !== 'default');
    const live = [...mine.filter((r) => !isArchived(r.name, ownRecords.get(r.name)) && !discarding.has(r.name)), ...remote.map((x) => x.row)];
    const gone = new Set([...recs.keys()].filter((id) => !live.some((r) => r.name === id)));
    const hadBefore = new Set(recs.keys());
    for (const row of live) {
      const plugin = ownRecords.get(row.name);
      const had = recs.get(row.name);
      const before = had ? toBot(had) : undefined;
      const r: Rec = had ?? { row, plugin, detail: null, jobs: null, sessions: fromRow(row), notes: {}, loaded: false };
      r.row = row; r.plugin = plugin;
      if (!r.loaded) r.sessions = r.sessions ?? fromRow(row);
      if (plugin?.problem) r.notes['store'] = plugin.problem; else delete r.notes['store'];
      if (plugin?.project_problem) r.notes['project'] = plugin.project_problem; else delete r.notes['project'];
      if (ownRecords.size === 0 && !had) r.notes['store'] = r.notes['store'] ?? 'Its look comes from its name until boopis reads its record.';
      recs.set(row.name, r);
      if (r.loaded) emitFor(before, toBot(r)); else if (!had) { events.emit({ type: 'bot-created', bot: toBot(r) }); void track(loadDetail(row.name)); }
    }
    const appeared = rosterSeen ? live.filter((row) => !row.name.includes('/') && !hadBefore.has(row.name) && !preparing.has(row.name)).map((row) => row.name) : [];
    rosterSeen = true;
    const half = [...recs].filter(([id, r]) => r.unfinished && !appeared.includes(id) && !preparing.has(id)).map(([id]) => id);
    if (appeared.length || half.length) void track((async () => { for (const id of appeared) await prepare(id, true); for (const id of half) await prepare(id, false); })());
    for (const id of gone) { recs.delete(id); chat.forget(id); events.emit({ type: 'bot-archived', id }); void closeLink(id); }
    const t = now();
    archivedNow.set(mine.filter((r) => isArchived(r.name, ownRecords.get(r.name))).map((r) => archivedFrom(r, ownRecords.get(r.name), t)).sort((a, b) => (b.at > a.at ? 1 : b.at < a.at ? -1 : 0)));
    rebuildSchedules();
  }
  function fromRow(row: ProfileRow): BotSession[] {
    const s = row.last_session;
    return s ? [{ id: s.id, title: (s.title ?? '').trim() || (s.preview ?? '').trim(), when: '', messages: typeof s.message_count === 'number' ? s.message_count : null, source: '' }] : [];
  }

  const queue: (() => void)[] = [];
  let running = 0;
  const slot = (): Promise<() => void> => new Promise((resolve) => {
    const go = (): void => { running++; resolve(() => { running--; queue.shift()?.(); }); };
    if (running < LOAD_AT_ONCE) go(); else queue.push(go);
  });
  const loading = new Map<string, Promise<void>>();
  function loadDetail(id: string): Promise<void> {
    const r = recs.get(id);
    if (!r) return Promise.resolve();
    const existing = loading.get(id);
    if (existing) return existing;
    const p = (async () => {
      const release = await slot();
      try {
        const before = toBot(r);
        if (!id.includes('/')) try {
          const d = await client.request('profiles.describe', { name: id }) as ProfilesDescribeResult;
          r.detail = { ...capabilitiesFrom(d), soul: ownSoul(d.soul), model: d.model?.default ?? null, provider: d.model?.provider ?? null, role: d.description ?? null };
          delete r.notes['detail'];
        } catch (e) { r.notes['detail'] = 'boopis could not read this bot\'s details: ' + why(e); log.warn('profiles.describe failed', e); }
        await loadLinked(id, r);
        r.loaded = true;
        emitFor(before, toBot(r));
        rebuildSchedules();
      } finally { release(); loading.delete(id); }
    })();
    loading.set(id, p);
    return track(p);
  }
  async function loadLinked(id: string, r: Rec): Promise<void> {
    try {
      const c = await link(id);
      const [cron, sess] = await Promise.all([
        c.request('cron.manage', { action: 'list', include_disabled: true }) as Promise<CronManageResult>,
        c.request('session.list', LISTED) as Promise<{ sessions: SessionListRow[] }>
      ]);
      const t = now();
      if (cron.error) { r.jobs = null; r.notes['jobs'] = 'The schedule could not be read: ' + unlessEngine('hx.engine.refused', cron.error); } else { r.jobs = sortJobs((cron.jobs ?? []).map((j) => jobFrom(j, t))); delete r.notes['jobs']; }
      r.sessions = (sess.sessions ?? []).filter((s) => !houseSession(s)).map((s) => sessionFrom(s, t)); delete r.notes['sessions'];
    } catch (e) {
      const t = 'Its schedule and sessions could not be read: ' + why(e);
      r.jobs = r.jobs ?? null; r.notes['jobs'] = t; r.notes['sessions'] = t;
      log.warn('a teammate’s link failed', e);
    }
    const bot = toBot(r);
    events.emit({ type: 'bot', bot });
    rebuildSchedules();
  }
  const need = (id: string): Rec => { const r = recs.get(id); if (!r) throw new Error('there is no teammate called ' + id); return r; };
  const governed = (r: Rec): boolean => r.plugin?.record?.settings?.gov === 'governed';

  async function prepare(id: string, fresh: boolean): Promise<void> {
    if (!deps.bridge) return;
    let problems: readonly string[], unfinished = false;
    try { const p = await deps.bridge.prepare(id, fresh); problems = p.problems; unfinished = p.unfinished === true; } catch (e) { problems = [why(e)]; }
    const r = recs.get(id); if (r) r.unfinished = unfinished; noteSetup(id, unfinished ? [] : problems);
  }
  function noteSetup(id: string, problems: readonly string[]): void {
    const r = recs.get(id);
    if (problems.length) {
      log.warn('a bot was not given everything its home needs: ' + id, problems);
      if (r) r.notes['setup'] = 'boopis could not finish setting it up: ' + problems.join('; ');
    } else if (r) delete r.notes['setup'];
    if (r) events.emit({ type: 'bot', bot: toBot(r) });
  }
  async function setModel(id: string, next: { provider: string; model: string }, confirm: boolean): Promise<void> {
    if (!deps.bridge) throw new Error(NO_MODEL_HOST);
    try { noteSetup(id, (await deps.bridge.setModel(id, next.provider, next.model, confirm)).problems); }
    catch (e) { throw (e as { code?: unknown } | null)?.code === CONFIRM_MODEL ? new NeedsConfirmation(why(e)) : e; }
  }
  async function release(id: string): Promise<void> {
    if (!deps.bridge) return;
    try { await deps.bridge.release(id); } catch (e) { log.warn('a bot kept its seat in groups: ' + id, e); }
  }
  let noticeTries = NOTICE_TRIES;
  async function lookForNotice(): Promise<void> {
    if (!deps.bridge || noticeTries <= 0) return;
    noticeTries--;
    try {
      const text = await deps.bridge.notice();
      if (text) { noticeTries = 0; deps.notify?.(text); }
    } catch (e) { log.info('the host had no notice to give', e); }
  }

  async function readModels(): Promise<void> {
    try {
      const o = await client.request('model.options', {}) as ModelOptionsResult;
      const out: typeof providerModels = [];
      for (const p of o.providers ?? []) {
        if (p.authenticated === false) continue;
        const featured = p.featured_models?.length ? p.featured_models : (p.models ?? []).slice(0, FEATURED_LIMIT);
        for (const m of featured) out.push({ label: p.slug + '/' + m, provider: p.slug, model: m });
      }
      providerModels = out;
      providerSlugs = (o.providers ?? []).map((p) => p.slug);
      currentModel = o.model ? modelLabel(o.provider, o.model) : null;
    } catch (e) { (isUnknownMethod(e) ? log.info : log.warn)('model.options failed', e); }
  }
  const modelList = (): string[] => {
    const labels = providerModels.map((m) => m.label);
    return currentModel && !labels.includes(currentModel) ? [currentModel, ...labels] : labels;
  };
  const resolveModel = (label: string): { provider: string; model: string } => {
    const hit = providerModels.find((m) => m.label === label);
    if (hit) return { provider: hit.provider, model: hit.model };
    const split = splitModel(label, providerSlugs);
    if (!split) throw new Error('"' + label + '" is not a model of a configured provider');
    return split;
  };
  const resolveFresh = async (label: string): Promise<{ provider: string; model: string }> => {
    try { return resolveModel(label); } catch { await readModels(); return resolveModel(label); }
  };

  const plug = <T>(method: string, params: Record<string, unknown>): Promise<T> => client.requestRaw('plugin.boopis.' + method, params) as Promise<T>;

  const base = (id: string): string => 'profiles/' + id + '/';
  const rolesOf = (r: Rec): string => (r.detail?.role ?? r.row.description ?? '').trim();

  function planCreate(name: string): CreatePlan {
    const wanted = botIdBase(name).replace(/^archived-+/, '') || 'bot';
    const taken = (n: string): boolean => profileNames.has(n) || recs.has(n);
    const profile = taken(wanted) || wanted === 'default' ? numbered(wanted, taken) : wanted;
    const notes: string[] = [];
    const model = currentModel && modelList().includes(currentModel) ? currentModel : modelList()[0] ?? null;
    if (!model) notes.push('It can’t run until you connect a model provider.');
    return { profile, folder: defaultHome ? defaultHome.replace(/[\\/]+$/, '') + '/profiles/' + profile : null, model, notes: notes.filter(Boolean) };
  }

  const admin: BotsAdmin = {
    models: modelList,
    planCreate,
    async open(id) {
      need(id);
      await loadDetail(id);
      return toBot(need(id)).info as BotInfo;
    },
    create(draft, opts) {
      const plan = planCreate(draft.name);
      const run = makeBot(plan, draft, opts);
      making.set(plan.profile, run);
      return run.finally(() => { making.delete(plan.profile); });
    },
    review(id, patch) {
      const r = need(id);
      const out: PlannedWrite[] = [];
      if (patch.role !== undefined) { const d = valueDiff(rolesOf(r), patch.role.trim()); if (d) out.push({ file: base(id) + 'profile.yaml: role', diff: d }); }
      if (patch.instructions !== undefined) { const d = lineDiff(r.detail?.soul ?? '', patch.instructions); if (d) out.push({ file: base(id) + 'SOUL.md', diff: d }); }
      if (patch.model !== undefined) { const d = valueDiff(modelLabel(r.detail?.provider, r.detail?.model) ?? '', patch.model); if (d) out.push({ file: base(id) + 'config.yaml: model', diff: d }); }
      const lines: string[] = [];
      for (const jobId of patch.removeRoutines ?? []) { const j = r.jobs?.find((x) => x.id === jobId); lines.push('- ' + (j ? scheduleWords(j.schedule) + ': ' + (j.name || j.prompt) : jobId)); }
      for (const j of patch.addRoutines ?? []) lines.push('+ ' + scheduleWords(j.schedule) + ': ' + (j.name || j.prompt));
      if (lines.length) out.push({ file: base(id) + 'cron: routines', diff: lines.join('\n') });
      return out;
    },
    async save(id, patch: BotPatch, opts) {
      const r = need(id);
      const failures: string[] = [];
      const params: Record<string, unknown> = { name: id };
      if (patch.role !== undefined) params['description'] = patch.role.trim();
      if (patch.instructions !== undefined) params['soul'] = patch.instructions;
      let next: { provider: string; model: string } | null = null;
      if (patch.model !== undefined) {
        next = await resolveFresh(patch.model);
        const refused = governed(r) ? governedRefusal(botName(r.row), next.provider, next.model) : null;
        if (refused) throw new Error(refused);
        if (!deps.bridge) throw new Error(NO_MODEL_HOST);
      }
      if (Object.keys(params).length > 1) {
        const res = await client.request('profiles.configure', params) as { ok?: boolean; applied?: Record<string, boolean | null> };
        for (const [key, ok] of Object.entries(res.applied ?? {})) if (ok === false) failures.push(({ soul: 'SOUL.md', description: 'the role' } as Record<string, string>)[key] ?? key);
      }
      if (next) {
        try { await setModel(id, next, opts?.confirmModel === true); }
        catch (e) {
          if (e instanceof NeedsConfirmation) { r.loaded = false; await loadDetail(id); throw e; }
          failures.push('the model (' + why(e) + ')');
        }
      }
      if (patch.addRoutines?.length || patch.removeRoutines?.length) {
        try {
          const c = await link(id);
          for (const jobId of patch.removeRoutines ?? []) {
            const res = await c.request('cron.manage', { action: 'remove', name: jobId }) as CronManageResult;
            if (res.error) failures.push('removing a routine (' + res.error + ')');
          }
          for (const j of patch.addRoutines ?? []) {
            const res = await c.request('cron.manage', { action: 'add', name: j.name, schedule: j.schedule, prompt: j.prompt }) as CronManageResult;
            if (res.error) failures.push('the routine “' + (j.name || j.schedule) + '” (' + res.error + ')');
          }
        } catch (e) { failures.push('the routines (' + why(e) + ')'); }
      }
      r.loaded = false;
      await loadDetail(id);
      await refreshRoster();
      if (failures.length) throw new Error(failures.join(', ') + ' could not be saved, and the rest was.');
    },
    async setRoutinePaused(id, jobId, paused) {
      const r = need(id);
      const c = await link(id);
      const res = await c.request('cron.manage', { action: paused ? 'pause' : 'resume', name: jobId }) as CronManageResult;
      if (res.error) throw new Error(res.error);
      await loadLinked(id, r);
    },
    async setToolsets(id, on, off) {
      const r = need(id);
      await plug('bots.toolsets', { name: id, on: [...on], off: [...off] });
      r.loaded = false;
      await loadDetail(id);
    },
    async setProject(id, folder) {
      const r = need(id);
      const res = await plug<{ project: string | null }>('bots.project', { name: id, project: folder });
      r.plugin = { ...(r.plugin ?? { name: id, path: r.row.path, record: null, problem: null, archived: null }), project: res.project, project_problem: null };
      delete r.notes['project'];
      events.emit({ type: 'bot', bot: toBot(r) });
    },
    async saveOwn(id, patch) {
      const r = need(id);
      const body: Record<string, unknown> = { name: id };
      if (patch.look) body['look'] = patch.look;
      if (patch.cfg) {
        const { approvals, ...settings } = patch.cfg;
        if (settings.gov === 'governed') {
          const refused = governedRefusal(botName(r.row), r.detail?.provider, r.detail?.model);
          if (refused) throw new Error(refused);
        }
        if (Object.keys(settings).length) body['settings'] = settings;
        if (approvals) body['approvals'] = approvals;
        const purposes = [...(approvals ? ['bots.write.approvals' as const] : []), ...('cap' in settings ? ['bots.write.cap' as const] : [])];
        if (purposes.length && deps.bridge?.ownerGrant) {
          const grants: Record<string, string> = {};
          for (const p of purposes) grants[p] = await deps.bridge.ownerGrant(p);
          body['owner_grants'] = grants;
        }
      }
      const res = await plug<{ record: PluginBot['record'] }>('bots.write', body);
      const tiers = r.plugin?.tiers && patch.cfg?.approvals ? { ...r.plugin.tiers, ...patch.cfg.approvals } : r.plugin?.tiers;
      r.plugin = { ...(r.plugin ?? { name: id, path: r.row.path, problem: null, archived: null }), record: res.record, ...(tiers ? { tiers } : {}) };
      events.emit({ type: 'bot', bot: toBot(r) });
      if (patch.cfg?.gov) await prepare(id, false);
    },
    async removal(id): Promise<RemovalNote> {
      const r = recs.get(id) ?? (archivedNow.get().some((a) => a.id === id) ? null : need(id));
      const got = await plug<{ path: string; bytes: number; files: number; truncated: boolean; has_sessions: boolean; memory_files: number; skills: number; boopis_bytes: number }>('bots.inspect', { name: id });
      const mb = got.bytes < 1024 * 1024 ? Math.max(1, Math.round(got.bytes / 1024)) + ' KB' : (got.bytes / 1024 / 1024).toFixed(1) + ' MB';
      const routines = !r || r.jobs === null ? 'Its routines' : r.jobs.length ? 'Its ' + r.jobs.length + ' ' + (r.jobs.length === 1 ? 'routine' : 'routines') : '';
      const lines = [
        'Its folder, ' + mb + ' in ' + got.files + (got.truncated ? '+' : '') + ' files',
        got.has_sessions ? 'All its sessions' : '',
        got.memory_files ? 'Its memory' : '',
        got.skills ? 'Its ' + got.skills + ' ' + (got.skills === 1 ? 'skill' : 'skills') : '',
        routines,
        'Its look and settings'
      ].filter(Boolean);
      return { folder: got.path, lines };
    },
    async archive(id) {
      const r = need(id);
      await loadDetail(id);
      const paused: string[] = [];
      try {
        const c = await link(id);
        for (const j of r.jobs ?? []) if (j.enabled) {
          const res = await c.request('cron.manage', { action: 'pause', name: j.id }) as CronManageResult;
          if (!res.error) paused.push(j.id);
        }
      } catch (e) { log.warn('a routine could not be paused before archiving', e); }
      await closeLink(id);
      let done: { name: string };
      try { done = await plug<{ name: string }>('bots.archive', { name: id, paused_jobs: paused }); }
      catch (e) {
        await resumeJobs(id, paused);
        throw e;
      }
      await release(id);
      await refreshRoster();
      return { undo: () => restoreArchived(done.name) };
    },
    async remove(id, confirm) {
      if (!recs.has(id) && archivedNow.get().some((a) => a.id === id)) { await plug('bots.delete', { name: id, confirm }); await refreshRoster(); return; }
      need(id);
      await closeLink(id);
      await plug('bots.delete', { name: id, confirm });
      await release(id);
      await refreshRoster();
    },
    note: () => rosterNote,
    async interview(id, req) {
      need(id);
      const c = await link(id);
      return c.requestRaw('plugin.boopis.bots.interview', { ...req, answers: req.answers.map((x) => ({ q: x.q, a: x.a })) });
    }
  };
  async function restoreArchived(name: string): Promise<void> {
    const was = archivedNow.get().find((a) => a.id === name)?.was;
    if (was && (profileNames.has(was) || recs.has(was))) throw new Error('there is a teammate called ' + was + ' already; archive or delete it, then restore');
    const coming = was ?? name.replace(/^archived--/, '');
    preparing.add(coming);
    let back: { name: string; paused_jobs: string[] };
    try { back = await plug<{ name: string; paused_jobs: string[] }>('bots.restore', { name }); } finally { preparing.delete(coming); }
    preparing.add(back.name);
    try { await refreshRoster(); await prepare(back.name, false); } finally { preparing.delete(back.name); }
    await resumeJobs(back.name, back.paused_jobs);
  }
  async function resumeJobs(id: string, jobs: readonly string[]): Promise<void> {
    if (!jobs.length) return;
    try {
      const c = await link(id);
      for (const j of jobs) await c.request('cron.manage', { action: 'resume', name: j });
      const r = recs.get(id);
      if (r) await loadLinked(id, r);
    } catch (e) { log.warn('the routines that were paused could not be resumed', e); }
  }

  const catalog = (): BotCatalog => ({
    models: modelList(),
    channels: [{ id: 'app', name: 'This app', hint: 'always on' }],
    approvals: APPROVALS,
    suggestions: SUGGESTIONS,
    reserved: ['default']
  });
  const sessionsOf: BotSessions = { open: (id, sessionId) => { need(id); return chat.open(id, sessionId); }, fresh: (id) => { chat.fresh(id); }, current: (id) => chat.current(id), ...botHistory(chat, { link, name: (id) => { const r = recs.get(id); return r ? toBot(r).name : id; } }) };
  async function makeBot(plan: CreatePlan, draft: BotDraft & { instructions: string }, opts: { model: string | null }): Promise<Bot> {
    const params: Record<string, unknown> = { name: plan.profile, description: draft.role.trim(), no_alias: true };
    if (draft.instructions.trim()) params['soul'] = draft.instructions.trim() + '\n';
    const next = opts.model ? await resolveFresh(opts.model) : null;
    if (next && !deps.bridge) throw new Error(NO_MODEL_HOST);
    preparing.add(plan.profile);
    const made = await client.requestRaw('profiles.create', params).catch((e: unknown) => { preparing.delete(plan.profile); throw e; }) as { path?: string; warnings?: string[]; model_set?: boolean };
    try {
      await plug('bots.write', { name: plan.profile, look: { shape: draft.shape, color: draft.color }, settings: { gov: OWN_SETTINGS.gov, workspace: OWN_SETTINGS.workspace }, ...(draft.name.trim() ? { display: draft.name.trim().slice(0, 64) } : {}) });
    } catch (e) { log.warn('the new teammate’s own record was not saved', e); }
    if (made.warnings?.length) log.warn('Hermes warned while making ' + plan.profile + ': ' + made.warnings.join(' '));
    try {
      await refreshRoster(); await prepare(plan.profile, true);
      if (next && opts.model) {
        const asked = opts.model;
        await setModel(plan.profile, next, false).catch((e: unknown) => {
          log.warn('a new teammate kept the main model', e);
          noteSetup(plan.profile, ['it runs on the main profile’s model, not ' + asked + ': ' + why(e) + (e instanceof NeedsConfirmation ? ' Pick it in its settings to confirm it.' : '')]);
        });
      }
    } finally { preparing.delete(plan.profile); }
    if (discarding.has(plan.profile)) throw new Error('This bot was discarded before it was made.');
    const r = need(plan.profile);
    await loadDetail(plan.profile);
    return toBot(r);
  }
  const source: BotsSource = {
    ...feed<BotsSnapshot, BotsEvent>(() => ({ bots: snapshotBots(), threads: emptyThreads() }), events),
    catalog,
    send(id, text, via) {
      if (!recs.has(id)) { log.warn('there is no teammate called ' + id); return; }
      chat.send(id, text, via);
    },
    stop: (id) => chat.stop(id),
    workspace: (id) => chat.workspace(id),
    decide: (id, messageId, decision) => { chat.decide(id, messageId, decision); },
    update(id, patch) {
      if (patch.role !== undefined) admin.save(id, { role: patch.role }).catch((e: unknown) => { log.error('the role was not saved', e); });
      const { gov, cap, workspace, approvals } = patch.cfg ?? {};
      const own = { ...(gov ? { gov } : {}), ...(cap !== undefined ? { cap } : {}), ...(workspace ? { workspace } : {}) };
      if (Object.keys(own).length || approvals) admin.saveOwn(id, { cfg: { ...own, ...(approvals ? { approvals } : {}) } }).catch((e: unknown) => { log.error('the setting was not saved', e); });
      if (patch.look) admin.saveOwn(id, { look: patch.look }).catch((e: unknown) => { log.error('the look was not saved', e); });
    },
    create() { throw new Error('a bot is a folder of its own and is made with `admin.create`'); },
    archive(id) { admin.archive(id).catch((e: unknown) => { log.error('the bot was not archived', e); }); },
    async discard(id) {
      discarding.add(id);
      const drop = (): void => { if (recs.delete(id)) { chat.forget(id); events.emit({ type: 'bot-archived', id }); } };
      drop();
      try {
        await making.get(id)?.catch(() => undefined);
        drop();
        await closeLink(id);
        await plug('bots.delete', { name: id, confirm: id });
        await release(id);
      } finally {
        discarding.delete(id);
        await refreshRoster();
      }
    },
    archived: archivedNow,
    restore: restoreArchived,
    async runLimit(id) {
      need(id);
      if (!deps.bridge) return { turns: null, fallback: TURN_LIMIT_DEFAULT };
      return deps.bridge.runLimit(id);
    },
    async setRunLimit(id, turns) {
      need(id);
      if (!deps.bridge) throw new Error('The limit can be set in the desktop app.');
      return deps.bridge.setRunLimit(id, turns);
    },
    admin,
    sessions: sessionsOf
  };
  const schedulesSource: SchedulesSource = {
    list: schedules,
    runNow() { log.warn(NO_RUN_NOW); },
    setPaused(id, paused) {
      const at = id.indexOf('/');
      if (at < 0) return;
      admin.setRoutinePaused(id.slice(0, at), id.slice(at + 1), paused).catch((e: unknown) => { log.error('the routine was not ' + (paused ? 'paused' : 'resumed'), e); });
    }
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = (): void => { if (timer) return; timer = setTimeout(() => { timer = null; void refreshRoster(); }, 400); };
  client.onEvent((ev) => { if (ev.type === 'sessions.changed' || ev.type === 'cron.changed' || ev.type === 'profiles.changed') soon(); });
  client.onState((s) => { if (s.phase === 'ready' && s.reconnected) { void refreshRoster(); for (const [id, r] of recs) if (r.loaded) void track(loadLinked(id, r)); } });
  const poll = deps.pollMs === undefined ? POLL_MS : deps.pollMs;
  if (poll && typeof setInterval === 'function') setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') void refreshRoster(); }, poll);

  const ready = refreshRoster().then(() => undefined);
  return {
    source, schedules: schedulesSource, ready, readModels, refresh: refreshRoster, made: (id) => { const r = recs.get(id); if (r?.unfinished) { r.unfinished = false; events.emit({ type: 'bot', bot: toBot(r) }); } },
    settled: async () => { while (pending.size) await Promise.allSettled([...pending]); },
    unavailable: { ...(deps.linkTo ? {} : { 'bots.send': NO_TEAMMATE_LINK }), 'schedules.runNow': NO_RUN_NOW }
  };
}
