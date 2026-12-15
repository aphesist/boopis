/* Where bots work, on the desktop host (ADR-0067): the host's `places_list`, `server_connect`, `place_test`,
   `place_remove` and `bot_set_place`, and its `place-changed-event`, as the data seam's PlacesSource. The host's JSON is read here and
   nothing is invented: a field the host did not send is left empty. */
import type { ProfileRow } from '../../vendor/hermes-shared/gateway-contract.generated';
import { isArchived, type PluginBot } from './map-bots';
import type { BotPlace, LendState, Place, PlacesSource, SetupState } from '../../data/places';
import { store } from '../../data/store';

type Obj = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const KINDS: readonly Place['kind'][] = ['here', 'container', 'server'];

export interface PlacesDeps {
  list(): Promise<unknown>;
  connect(address: string, password: string | null, keyFile: string | null): Promise<unknown>;
  setupState(id: string): Promise<unknown>;
  cancelSetup(id: string): Promise<unknown>;
  installPlugin(id: string): Promise<unknown>;
  serverRoster(id: string): Promise<unknown>;
  test(id: string): Promise<unknown>;
  remove(id: string, moveBots: boolean): Promise<unknown>;
  setBotPlace(name: string, place: string): Promise<unknown>;
  setDefault(id: string): Promise<unknown>;
  botsOn(place: string): Promise<unknown>;
  moveBots(from: string, to: string): Promise<unknown>;
  installRuntime(): Promise<unknown>;
  checkRuntime(): Promise<unknown>;
  botState(name: string): Promise<unknown>;
  useDefault(name: string): Promise<unknown>;
  setProject(name: string, folder: string | null): Promise<unknown>;
  discover(): Promise<unknown>;
  pair(address: string | null, name: string | null): Promise<unknown>;
  pairing(action: string): Promise<unknown>;
  lend(action: string, code: string | null, docker: boolean | null): Promise<unknown>;
  wake(id: string): Promise<unknown>;
  tailnet(): Promise<unknown>;
  /** the host's place-changed event; returns how to stop listening */
  onChanged(cb: () => void): () => void;
}

const why = (e: unknown): Error => new Error(e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e));

/** a place as the host shows it, in the data seam's shape; null for anything that is not one */
export function placeFrom(v: unknown): Place | null {
  const o = (v && typeof v === 'object' ? v : {}) as Obj;
  const id = str(o['id']), label = str(o['label']), kind = o['kind'] as Place['kind'];
  if (!id || !label || !KINDS.includes(kind)) return null;
  const p: Place = {
    id, kind, label, hint: str(o['hint']) ?? '', state: str(o['state']) ?? '', reason: str(o['reason']),
    bots: Array.isArray(o['bots']) ? o['bots'].filter((b): b is string => typeof b === 'string') : [],
    ...(Array.isArray(o['waiting']) ? { waiting: o['waiting'].filter((b): b is string => typeof b === 'string') } : {}),
    ...(Array.isArray(o['move_failed']) ? { moveFailed: o['move_failed'].filter((b): b is string => typeof b === 'string') } : {}),
    ...(o['recommended'] === true ? { recommended: true } : {})
  };
  if (o['default'] === true) p.isDefault = true;
  if (o['hidden'] === true) p.hidden = true;
  for (const [k, f] of [['runtime', 'runtime'], ['installs', 'installs'], ['page', 'page']] as const) { const v = str(o[k]); if (v) p[f] = v; }
  if (o['engine'] === true) p.engine = true;
  if (o['yours'] === true) p.yours = true;
  if (o['unfinished'] === true) p.unfinished = true;
  if (typeof o['awake'] === 'boolean') p.awake = o['awake'];
  if (typeof o['can_wake'] === 'boolean') p.canWake = o['can_wake'];
  if (o['power'] === 'awake' || o['power'] === 'asleep' || o['power'] === 'off') p.power = o['power'];
  const at = str(o['paired_at']);
  if (at) p.pairedAt = at;
  if (o['set_up'] === true) p.setUp = true;
  const needs = str(o['needs']);
  if (needs) p.needs = needs;
  const host = str(o['host']), user = str(o['user']), folder = str(o['folder']);
  if (host) p.host = host;
  if (typeof o['port'] === 'number') p.port = o['port'];
  if (user) p.user = user;
  if (folder) p.folder = folder;
  return p;
}
const listFrom = (v: unknown): Place[] => (Array.isArray(v) ? v.flatMap((x) => { const p = placeFrom(x); return p ? [p] : []; }) : []);

/** where one bot works, as the host says it; null for anything that is not that */
export function botPlaceFrom(v: unknown): BotPlace | null {
  const o = (v && typeof v === 'object' ? v : {}) as Obj, bot = (o['bot'] && typeof o['bot'] === 'object' ? o['bot'] : {}) as Obj;
  const place = str(bot['place']), dflt = str(o['default']);
  const moveFailed = str(bot['move_failed']);
  return place && dflt ? { default: dflt, runtime: str(o['runtime']), place, usesDefault: bot['uses_default'] === true, project: str(bot['project']), ...(moveFailed ? { moveFailed } : {}) } : null;
}

/** the lend screen as the host says it; a field it did not send is empty */
function lendFrom(v: unknown): LendState {
  const o = (v && typeof v === 'object' ? v : {}) as Obj, offers = (o['offers'] && typeof o['offers'] === 'object' ? o['offers'] : {}) as Obj;
  return { on: o['on'] === true, open: o['open'] === true, code: str(o['code']), peer: str(o['peer']), ended: typeof o['ended'] === 'number' ? o['ended'] : 0, paired: str(o['paired']), port: typeof o['port'] === 'number' ? o['port'] : null, ssh: str(o['ssh']) ?? '', offers: { wake: offers['wake'] === true, docker: offers['docker'] === true } };
}

export function placesSource(d: PlacesDeps): PlacesSource {
  const list = store<readonly Place[]>([]);
  const refresh = async (): Promise<void> => { list.set(listFrom(await d.list().catch(() => null))); };
  d.onChanged(() => { void refresh(); });
  void refresh();
  const one = async (run: () => Promise<unknown>): Promise<Place> => {
    let got: unknown;
    try { got = await run(); } catch (e) { throw why(e); }
    void refresh();
    const p = placeFrom(got);
    if (!p) throw new Error('The host did not say where.');
    return p;
  };
  const done = async (run: () => Promise<unknown>): Promise<void> => {
    let got: unknown;
    try { got = await run(); } catch (e) { throw why(e); }
    list.set(listFrom(got));
  };
  const bot = async (run: () => Promise<unknown>, again = false): Promise<BotPlace> => {
    let got: unknown;
    try { got = await run(); } catch (e) { throw why(e); }
    if (again) void refresh();
    const b = botPlaceFrom(got);
    if (!b) throw new Error('The host did not say where.');
    return b;
  };
  const roster: PlacesSource['serverRoster'] = async (id) => {
    let got: unknown;
    try { got = await d.serverRoster(id); } catch (e) { throw why(e); }
    const o = (got && typeof got === 'object' ? got : {}) as Obj;
    return { profiles: Array.isArray(o['profiles']) ? o['profiles'] : [], bots: Array.isArray(o['bots']) ? o['bots'] : [] };
  };
  return {
    list, refresh,
    connect: async (address, opts) => {
      let got: unknown;
      try { got = await d.connect(address, opts?.password ?? null, opts?.keyFile ?? null); } catch (e) { throw why(e); }
      void refresh();
      const o = (got && typeof got === 'object' ? got : {}) as Obj, id = str(o['id']), step = o['step'];
      if (!id || (step !== 'password' && step !== 'working' && step !== 'ready')) throw new Error('The host did not say where.');
      return { id, step };
    },
    setupState: async (id) => {
      let got: unknown;
      try { got = await d.setupState(id); } catch (e) { throw why(e); }
      const o = (got && typeof got === 'object' ? got : {}) as Obj, state = str(o['state']) as SetupState['state'] | null;
      const n = (k: string): number => (typeof o[k] === 'number' ? o[k] : 0);
      return { state: state && ['idle', 'running', 'failed', 'done'].includes(state) ? state : 'idle', stage: str(o['stage']), done: n('done'), total: n('total') || 3, reason: str(o['reason']) };
    },
    cancelSetup: async (id) => { try { await d.cancelSetup(id); } catch (e) { throw why(e); } void refresh(); },
    serverRoster: roster,
    serverBots: async (id) => {
      let r: { profiles: readonly unknown[]; bots: readonly unknown[] };
      try { r = await roster(id); } catch { return []; }
      return botsOf(r).map(({ profile: x }) => (x.display_name ?? '').trim() || x.name);
    },
    installPlugin: async (id) => { try { await d.installPlugin(id); } catch (e) { throw why(e); } void refresh(); },
    test: (id) => one(() => d.test(id)),
    remove: async (id, moveBots) => {
      let got: unknown;
      try { got = await d.remove(id, moveBots); } catch (e) { throw why(e); }
      const o = (got && typeof got === 'object' ? got : {}) as Obj;
      list.set(listFrom(o['places']));
      return o['reached'] !== false;
    },
    setBotPlace: (name, place) => done(() => d.setBotPlace(name, place)),
    setDefault: (id) => done(() => d.setDefault(id)),
    botsOn: async (place) => { try { const got = await d.botsOn(place); return Array.isArray(got) ? got.filter((n): n is string => typeof n === 'string') : []; } catch (e) { throw why(e); } },
    moveBots: async (from, to) => { try { await d.moveBots(from, to); } catch (e) { throw why(e); } void refresh(); },
    installRuntime: () => done(() => d.installRuntime()),
    checkRuntime: () => done(() => d.checkRuntime()),
    botState: (name) => bot(() => d.botState(name)),
    useDefault: (name) => bot(() => d.useDefault(name), true),
    setProject: (name, folder) => bot(() => d.setProject(name, folder), true),
    discover: async () => {
      let got: unknown;
      try { got = await d.discover(); } catch (e) { throw why(e); }
      return (Array.isArray(got) ? got : []).flatMap((x) => { const o = (x && typeof x === 'object' ? x : {}) as Obj, name = str(o['name']), address = str(o['address']); return name && address ? [{ name, address }] : []; });
    },
    pair: (address, name) => one(() => d.pair(address, name)),
    pairing: async (action) => {
      let got: unknown;
      try { got = await d.pairing(action); } catch (e) { throw why(e); }
      const o = (got && typeof got === 'object' ? got : {}) as Obj, step = o['step'];
      return { step: step === 'connecting' || step === 'code' ? step : 'idle', code: str(o['code']) };
    },
    lend: async (action, code, docker) => {
      let got: unknown;
      try { got = await d.lend(action, code ?? null, docker ?? null); } catch (e) { throw why(e); }
      return lendFrom(got);
    },
    wake: (id) => one(() => d.wake(id)),
    tailnet: async () => {
      let got: unknown;
      try { got = await d.tailnet(); } catch (e) { throw why(e); }
      return (Array.isArray(got) ? got : []).flatMap((x) => { const o = (x && typeof x === 'object' ? x : {}) as Obj, name = str(o['name']), address = str(o['address']); return name && address ? [{ name, address }] : []; });
    }
  };
}

/** one server's bots from its roster: the engine's own profiles but the default and the archived, each with the plugin's records */
function botsOf(r: { profiles: readonly unknown[]; bots: readonly unknown[] }): { profile: ProfileRow; own: PluginBot | undefined }[] {
  const own = new Map((r.bots as PluginBot[]).map((b) => [b.name, b]));
  return (r.profiles as ProfileRow[]).filter((x) => !x.is_default && x.name !== 'default' && !isArchived(x.name, own.get(x.name))).map((profile) => ({ profile, own: own.get(profile.name) }));
}

/** the bots of every server you rent that answers, each named `server-<slug>/<profile>` as the roster keeps them; a server that is down adds none */
export async function remoteRoster(src: PlacesSource | null): Promise<{ row: ProfileRow; plugin: PluginBot | undefined }[]> {
  if (!src) return [];
  const got = await Promise.all(src.list.get().filter((p) => p.engine && p.state !== 'failed').map(async (p) => {
    try {
      return botsOf(await src.serverRoster(p.id)).map(({ profile: x, own: o }) => {
        const id = p.id + '/' + x.name;
        return { row: { ...x, name: id, display_name: (x.display_name ?? '').trim() || x.name }, plugin: o ? { ...o, name: id } : undefined };
      });
    } catch { return []; }
  }));
  return got.flat();
}
