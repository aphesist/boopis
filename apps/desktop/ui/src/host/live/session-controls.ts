/* The Session tab's S0 controls over the live link (ADR-0057, ADR-0058): the launch settings a session is created with, the
   capability map every control reads, the permission step (in place or continued), the yolo check and the rewind.

   - Launch: nothing is sent until the first message; then `session.create` carries the folder (`cwd`, `cwd_explicit`),
     the model and provider the person picked, the effort (`reasoning`) and the toolsets (`toolsetsFor`), only the names
     `runtime.describe` lists, and `mode.set` the step and `surface: "session"` (session-launch.md 3.3).
   - The map: `capabilities.ts` from `runtime.describe`, the probes, the plugin's `describe {}`, its `describe {cwd}` for the
     launch folder, and the session's own `describe`. Refreshed on follow, on a launch change and when a read lands.
   - The step: among the three governed steps in place (`careful.set`); across the Full access line the provider continues
     the thread on a new engine session (`continueOn`). Either way the thread gets its line.
   - Yolo: another client can switch a session's yolo on, which approves the plugin's cards with no person; before each
     submit in a governed step it is read and switched back, and if that fails nothing is sent (section 5.6).
   - Rewind: `checkpoint.rewind`, its result mapped for the sheet, its line added by the provider. */
import { logger } from '../../core/log';
import { KEYS, readJSON, writeJSON } from '../../core/settings';
import { store } from '../../data/store';
import { CAREFUL_STEPS, DEFAULT_CAREFUL } from '../../data/session-s0';
import type { CarefulStep, LaunchSettings, NewLine, RewindResult, SessionCapabilities, SessionControls } from '../../data/session-s0';
import type { GatewayClient } from '../gateway';
import { capabilitiesFrom, launchStep, stepName } from './capabilities';
import type { FolderDescribe, PluginDescribe, SessionDescribe } from './capabilities';
import type { LiveDetails } from './details';
import { mutateEffort } from './model-switch';
import { splitValue } from './models';
import { isUnknownMethod } from './wire';

const log = logger('live.session');
const PLUGIN = 'plugin.boopis.';
const CLIENT = { name: 'boopis', version: '0.2.0' };
/** a governed session can leave a blank for the owner (blanks-inline.md 3.1) when the plugin has blanks (its `describe` lists
    `blank.list`: an older one does not know the toolset, which the engine refuses); toolsets are fixed at creation */
const GOVERNED_TOOLSETS = ['boopis', 'boopis_blanks'];
export const toolsetsFor = (step: CarefulStep, caps: SessionCapabilities): string[] => (step === 'full' || !caps.plugin.rpc.has('blank.list') ? ['boopis'] : [...GOVERNED_TOOLSETS]);

export interface ControlsDeps {
  client: GatewayClient;
  details: LiveDetails;
  gwId(uiId: string): string | null;
  started(uiId: string): boolean;
  running(uiId: string): boolean;
  addLine(uiId: string, line: NewLine): void;
  /** continue the thread on a new engine session with this step; resolves with why not, or null */
  continueOn(uiId: string, step: CarefulStep, because: string): Promise<string | null>;
  stepSet?(uiId: string, step: CarefulStep): void;
  head(uiId: string): string | null;
  before(uiId: string, shipId: string): string | null | undefined;
  /** the model the session answers with now ('provider/model' or the engine's id), '' when unknown */
  modelOf(uiId: string): string;
  /** the folder a new session starts in when nothing else says (Settings > Sessions' default) */
  defaultFolder?: string | null;
  pickFolder: (() => Promise<string | null>) | null;
  wholeFolder?: ((path: string) => Promise<string | null>) | null;
}

interface Saved { careful?: unknown; folder?: string | null }
const saved = (): Saved => readJSON<Saved>(KEYS.sessionLaunch) ?? {};
const save = (patch: Saved): void => { writeJSON(KEYS.sessionLaunch, { ...saved(), ...patch } as Record<string, unknown>); };
const isStep = (s: unknown): s is CarefulStep => typeof s === 'string' && (CAREFUL_STEPS as readonly string[]).includes(s);

export interface LiveControls extends SessionControls {
  /** the `session.create` params of a session about to be made, or why it cannot be (fail closed) */
  createParams(uiId: string): { params: Record<string, unknown> } | { refused: string };
  /** the `session.create` params of the engine session a started session continues on: its folder and model */
  continueParams(uiId: string, step: CarefulStep): { params: Record<string, unknown> } | { refused: string };
  /** read what the launch folder offers (its gate) before the session is made, so the step is decided on what is known */
  prepare(uiId: string): Promise<void>;
  /** the `mode.set` params of a session just made */
  modeParams(uiId: string, gw: string): Record<string, unknown>;
  /** the yolo check; rejects when yolo is on and could not be switched off */
  yoloCheck(uiId: string, gw: string): Promise<void>;
  /** the session followed by the panels changed, or something it reads did */
  refresh(): void;
  /** the global reads; part of `ready` */
  start(): Promise<void>;
  /** tests: every read in flight is done */
  settled(): Promise<void>;
}

const ASK_AGAIN_MS = [200, 800, 2000];

export function createControls(deps: ControlsDeps): LiveControls {
  const { client, details } = deps;
  const launches = new Map<string, { folder: string | null; pick: CarefulStep | null; effort: string | null }>();
  const folders = new Map<string, FolderDescribe | null>();
  let plugin: PluginDescribe | null = null;
  const inflight = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => { inflight.add(p); void p.finally(() => { inflight.delete(p); }).catch(() => undefined); return p; };

  const followed = (): string => details.followedId();
  const launchOf = (uiId: string): { folder: string | null; pick: CarefulStep | null; effort: string | null } => {
    let l = launches.get(uiId);
    if (!l) {
      const s = saved();
      const cwd = details.model(followedBefore(uiId)).info?.cwd ?? null;
      l = { folder: s.folder ?? cwd ?? deps.defaultFolder ?? null, pick: null, effort: null };
      launches.set(uiId, l);
    }
    return l;
  };
  const pickOf = (uiId: string): CarefulStep => { const own = launchOf(uiId).pick, set = saved().careful; return own ?? (isStep(set) ? set : DEFAULT_CAREFUL); };
  /* the folder a new session starts in by default is the project the person was looking at (its own folder) */
  let lastFollowed = '';
  const followedBefore = (uiId: string): string => (lastFollowed && lastFollowed !== uiId ? lastFollowed : uiId);

  function inputFor(uiId: string): Parameters<typeof capabilitiesFrom>[0] {
    const m = details.model(uiId), l = launchOf(uiId);
    const started = deps.started(uiId);
    const folder = started ? m.info?.cwd ?? m.describe?.session?.cwd ?? l.folder : l.folder;
    return {
      runtime: client.describe as Parameters<typeof capabilitiesFrom>[0]['runtime'],
      unavailable: details.unavailable,
      plugin,
      folder: folder ? folders.get(folder) ?? null : null,
      session: (m.describe?.session ?? null) as SessionDescribe | null,
      frontier: details.frontierView(uiId),
      launchFolder: l.folder,
      started, running: deps.running(uiId)
    };
  }
  const capsOf = (uiId: string): SessionCapabilities => capabilitiesFrom(inputFor(uiId));
  const capabilities = store<SessionCapabilities>(capsOf(''));
  const launchView = (uiId: string): LaunchSettings => {
    const l = launchOf(uiId);
    /* a started session's step is its own, as the plugin says it */
    const own = (details.model(uiId).describe?.session as SessionDescribe | null | undefined)?.careful;
    if (deps.started(uiId) && isStep(own)) return { folder: details.model(uiId).info?.cwd ?? l.folder, careful: own, effort: l.effort, fellBack: false };
    /* a folder whose gate is not read yet is read now; until then the pick stands (QA B7: the launch said Supervised before it knew) */
    const pending = !!l.folder && plugin && (!folders.has(l.folder) || folders.get(l.folder) === null);
    if (pending && l.folder && !folders.has(l.folder)) void readFolder(l.folder);
    const { step, fellBack } = launchStep(pickOf(uiId), capsOf(uiId), !!pending);
    return { folder: l.folder, careful: step, effort: l.effort, fellBack };
  };
  /** the step a session starts on, at the moment it starts: the folder has been read (`prepare`) or could not be, so a pick that
      still needs a gate falls back to Supervised now, as S02 B says, instead of refusing the first message (the CI smoke's
      "Not sent. Auto-accept edits is not available." when the folder's read had failed) */
  const startView = (uiId: string): LaunchSettings => {
    const v = launchView(uiId);
    if (deps.started(uiId)) return v;
    const { step, fellBack } = launchStep(pickOf(uiId), capsOf(uiId), false);
    return { ...v, careful: step, fellBack: v.fellBack || fellBack };
  };
  const launch = store<LaunchSettings>({ folder: null, careful: DEFAULT_CAREFUL, effort: null, fellBack: false });

  function publish(): void {
    const id = followed();
    capabilities.set(capsOf(id));
    launch.set(launchView(id));
  }
  /** what `describe {cwd}` says of a folder (its gate and the gate's sandbox), read once per folder and again on refresh */
  const reading = new Map<string, Promise<void>>();
  function readFolder(folder: string | null, again = false): Promise<void> {
    if (!folder || !plugin) return Promise.resolve();
    const now = reading.get(folder);
    if (now && !again) return now;
    if (!folders.has(folder)) folders.set(folder, null);
    const p = track((client.requestRaw(PLUGIN + 'describe', { cwd: folder }) as Promise<FolderDescribe>).then(
      (r) => { folders.set(folder, r); publish(); },
      (e: unknown) => { log.warn('what the folder offers could not be read', e); folders.delete(folder); reading.delete(folder); publish(); }
    ));
    reading.set(folder, p);
    return p;
  }

  async function askPlugin(): Promise<boolean> {
    try { plugin = (await client.requestRaw(PLUGIN + 'describe', {})) as PluginDescribe; } catch (e) { log.warn('the plugin\'s describe was not read', e); }
    return plugin !== null;
  }
  let knowing: Promise<void> | null = null;
  function knowPlugin(): Promise<void> {
    if (plugin) return Promise.resolve();
    return (knowing ??= (async () => {
      for (const wait of ASK_AGAIN_MS) {
        await new Promise((done) => { setTimeout(done, wait); });
        if (await askPlugin()) { await details.pluginAnswered(); controls.refresh(); return; }
      }
    })().finally(() => { knowing = null; }));
  }

  async function mendFolder(): Promise<void> {
    const was = saved().folder;
    if (!was?.startsWith('~') || !deps.wholeFolder) return;
    const whole = await deps.wholeFolder(was).catch((e: unknown) => { log.warn('the remembered folder could not be looked up', e); return null; });
    save({ folder: whole });
    for (const l of launches.values()) if (l.folder === was) l.folder = whole;
  }

  const controls: LiveControls = {
    capabilities, launch, pickFolder: deps.pickFolder,
    head: (uiId) => deps.head(uiId),
    before: (uiId, shipId) => deps.before(uiId, shipId),
    setLaunch(patch) {
      const id = followed();
      if (deps.started(id)) return 'The session has started: change it from the composer\'s line instead.';
      const l = launchOf(id);
      if (patch.folder !== undefined) { l.folder = patch.folder; save({ folder: patch.folder }); void readFolder(patch.folder); }
      if (patch.effort !== undefined) l.effort = patch.effort;
      if (patch.careful !== undefined) {
        const a = capsOf(id).launch.careful[patch.careful];
        if (!a.ok) return a.why;
        l.pick = patch.careful;
      }
      /* governed or not follows the step: Full access is the one ungoverned step */
      const why = details.source.setGovernance({ governed: launchView(id).careful !== 'full' });
      publish();
      return why;
    },
    async setCareful(step) {
      const id = followed(), gw = deps.gwId(id);
      if (!deps.started(id) || !gw) return controls.setLaunch({ careful: step });
      const a = capsOf(id).session.changeCareful[step];
      if (!a.ok) return a.why;
      const now = (details.model(id).describe?.session as SessionDescribe | null | undefined)?.careful;
      if (now === step) return null;
      if (a.inPlace) {
        try {
          const r = (await client.requestRaw(PLUGIN + 'careful.set', { session_id: gw, careful: step })) as { applies?: string } | null;
          deps.addLine(id, { kind: 'settings', text: 'Permissions changed to ' + stepName(step) + (r?.applies === 'next_turn' ? ' (applies when this turn ends)' : ''), cost: null });
          deps.stepSet?.(id, step);
          details.refreshSession(id);
          return null;
        } catch (e) { return 'Permissions were not changed: ' + reason(e); }
      }
      return deps.continueOn(id, step, stepName(step));
    },
    async setEffort(effort) {
      const id = followed(), gw = deps.gwId(id);
      if (!deps.started(id) || !gw) return controls.setLaunch({ effort });
      const a = capsOf(id).session.changeEffort;
      if (!a.ok) return a.why;
      const l = launchOf(id);
      if (l.effort === effort) return null;
      try {
        /* in place, on the same engine session (session-launch.md 6.1); whether a provider reads its cache again after it is not known, so the line names no cost */
        const outcome = await mutateEffort(client, gw, details.model(id), effort);
        l.effort = effort;
        publish();
        deps.addLine(id, { kind: 'settings', text: 'Effort changed to ' + effort.charAt(0).toUpperCase() + effort.slice(1) + (outcome === 'deferred' ? ' (applies when this turn ends)' : ''), cost: null });
        return null;
      } catch (e) { return 'The effort was not changed: ' + reason(e); }
    },
    async rewind(uiId, shipId, o = {}) {
      const gw = deps.gwId(uiId);
      if (!gw) return { status: 'refused', isolation: 'refused', why: 'The session has not started yet.', files: [] };
      try {
        const r = (await client.requestRaw(PLUGIN + 'checkpoint.rewind', { session_id: gw, ship_id: shipId, ...(o.dryRun ? { dry_run: true } : {}), ...(o.expectHead ? { expect_head: o.expectHead } : {}) })) as RewindWire;
        return rewindFrom(r);
      } catch (e) { return { status: 'refused', isolation: 'refused', why: 'Nothing was rewound: ' + reason(e), files: [] }; }
    },
    createParams(uiId) {
      const caps = capsOf(uiId), l = startView(uiId);
      if (!caps.launch.create.ok) return { refused: caps.launch.create.why };
      if (!l.folder) return { refused: 'Add a folder to start: a session works in a project folder.' };
      if (details.noModel(uiId)) return { refused: 'Add a model to start.' };
      const a = caps.launch.careful[l.careful];
      if (!a.ok) return { refused: stepName(l.careful) + ' is not available: ' + a.why };
      const p = caps.engine.createParams;
      const chosen = details.chosen(uiId);
      const pick = chosen.model && !details.model(uiId).smart ? splitValue(chosen.model) : null;
      const params: Record<string, unknown> = { source: 'gui', cwd: l.folder, toolsets: toolsetsFor(l.careful, caps) };
      if (p.has('cwd_explicit')) params['cwd_explicit'] = true;
      if (p.has('client')) params['client'] = CLIENT;
      if (pick?.model && p.has('model')) { params['model'] = pick.model; if (pick.provider && pick.provider !== 'auto' && p.has('provider')) params['provider'] = pick.provider; }
      if (l.effort && p.has('reasoning')) params['reasoning'] = l.effort;
      return { params };
    },
    continueParams(uiId, step) {
      const caps = capsOf(uiId), m = details.model(uiId);
      if (!caps.launch.create.ok) return { refused: caps.launch.create.why };
      const cwd = m.info?.cwd ?? m.describe?.session?.cwd ?? null;
      if (!cwd) return { refused: 'the session\'s folder is not known' };
      const p = caps.engine.createParams;
      const now = splitValue(deps.modelOf(uiId));
      const params: Record<string, unknown> = { source: 'gui', cwd, toolsets: toolsetsFor(step, caps) };
      if (p.has('cwd_explicit')) params['cwd_explicit'] = true;
      if (p.has('client')) params['client'] = CLIENT;
      if (now.model && p.has('model')) { params['model'] = now.model; if (now.provider && now.provider !== 'auto' && p.has('provider')) params['provider'] = now.provider; }
      const effort = launchOf(uiId).effort;   /* the thread keeps its effort across a continuation */
      if (effort && p.has('reasoning')) params['reasoning'] = effort;
      return { params };
    },
    async prepare(uiId) { await knowPlugin(); await readFolder(deps.started(uiId) ? details.model(uiId).info?.cwd ?? null : launchOf(uiId).folder, true); },
    modeParams(uiId, gw) {
      const step = startView(uiId).careful;
      return { session_id: gw, mode: step === 'full' ? 'ungoverned' : 'governed', careful: step, surface: 'session' };
    },
    async yoloCheck(uiId, gw) {
      let on: unknown;
      try { on = ((await client.requestRaw('config.get', { session_id: gw, key: 'yolo' })) as { value?: unknown } | null)?.value; }
      catch (e) {
        if (isUnknownMethod(e)) return;   /* an engine with no per-session config cannot have another client switch it either */
        throw new Error('Nothing was sent, as this session’s approval mode could not be read: ' + reason(e), { cause: e });
      }
      if (on !== '1' && on !== 1 && on !== true && on !== 'on') return;
      try { await client.requestRaw('config.set', { session_id: gw, key: 'yolo', value: 'off' }); log.warn('yolo was on for a governed session; switched back', uiId); }
      catch (e) { throw new Error('Nothing was sent, as another app set this session to approve everything: ' + reason(e), { cause: e }); }
    },
    refresh() {
      const id = followed(), moved = id !== lastFollowed;
      if (moved) { if (lastFollowed && !launches.has(id) && !deps.started(id)) launchOf(id); lastFollowed = id; }
      const m = details.model(id);
      void readFolder(deps.started(id) ? m.info?.cwd ?? null : launchOf(id).folder, moved);
      publish();
    },
    async start() {
      await mendFolder();
      if (!(await askPlugin())) void track(knowPlugin());
      controls.refresh();
      window.addEventListener('focus', () => { const id = followed(); void readFolder(deps.started(id) ? details.model(id).info?.cwd ?? null : launchOf(id).folder, true); });
    },
    async settled() { while (inflight.size) await Promise.allSettled([...inflight]); }
  };
  return controls;
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

interface RewindWire {
  status?: string; isolation?: string; why?: string; from_commit?: string; to_commit?: string;
  files?: { path?: string; action?: string }[]; rewind_ship_id?: string; undo?: { ship_id?: string } | null; unsaved?: string[];
}
const ACTIONS = new Set(['restore', 'delete', 'recreate']);
const STATUSES = new Set(['rewound', 'planned', 'nothing_to_do', 'refused']);
/** the plugin's answer as the sheet reads it; anything it did not say stays unsaid (a status it did not give is a refusal) */
export function rewindFrom(r: RewindWire | null): RewindResult {
  const status = r?.status && STATUSES.has(r.status) ? (r.status as RewindResult['status']) : 'refused';
  const iso = r?.isolation === 'own_worktree' || r?.isolation === 'shared_unchanged' ? r.isolation : 'refused';
  return {
    status, isolation: iso,
    ...(r?.why ? { why: r.why } : status === 'refused' ? { why: 'The rewind was refused.' } : {}),
    ...(r?.from_commit ? { fromCommit: r.from_commit } : {}), ...(r?.to_commit ? { toCommit: r.to_commit } : {}),
    files: (r?.files ?? []).filter((f): f is { path: string; action: 'restore' | 'delete' | 'recreate' } => typeof f.path === 'string' && ACTIONS.has(f.action ?? '')),
    ...(r?.rewind_ship_id ? { rewindShipId: r.rewind_ship_id } : {}),
    ...(r?.undo?.ship_id ? { undo: { shipId: r.undo.ship_id } } : {}),
    ...(r?.unsaved?.length ? { unsaved: r.unsaved } : {})
  };
}
