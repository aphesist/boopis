/* Where bots work, on the desktop host (ADR-0067): the host's `places_list`, `place_add_server`, `place_trust_hostkey`, `place_test`,
   `place_remove` and `bot_set_place`, and its `place-changed-event`, as the data seam's PlacesSource. The host's JSON is read here and
   nothing is invented: a field the host did not send is left empty. */
import type { Place, PlacesSource } from '../../data/provider';
import { store } from '../../data/store';

type Obj = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const KINDS: readonly Place['kind'][] = ['here', 'container', 'server'];

export interface PlacesDeps {
  list(): Promise<unknown>;
  addServer(name: string, host: string, port: number | null, user: string, keyPath: string | null, folder: string | null): Promise<unknown>;
  trust(id: string, fingerprint: string): Promise<unknown>;
  test(id: string): Promise<unknown>;
  remove(id: string, moveBots: boolean): Promise<unknown>;
  setBotPlace(name: string, place: string): Promise<unknown>;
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
    fingerprint: str(o['fingerprint']), publicKey: str(o['public_key']),
    ...(o['recommended'] === true ? { recommended: true } : {})
  };
  const host = str(o['host']), user = str(o['user']), folder = str(o['folder']);
  if (host) p.host = host;
  if (typeof o['port'] === 'number') p.port = o['port'];
  if (user) p.user = user;
  if (folder) p.folder = folder;
  return p;
}
const listFrom = (v: unknown): Place[] => (Array.isArray(v) ? v.flatMap((x) => { const p = placeFrom(x); return p ? [p] : []; }) : []);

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
  return {
    list, refresh,
    addServer: (f) => one(() => d.addServer(f.name, f.host, f.port ?? null, f.user, f.keyPath ?? null, f.folder ?? null)),
    trust: (id, fp) => one(() => d.trust(id, fp)),
    test: (id) => one(() => d.test(id)),
    remove: (id, moveBots) => done(() => d.remove(id, moveBots)),
    setBotPlace: (name, place) => done(() => d.setBotPlace(name, place))
  };
}
